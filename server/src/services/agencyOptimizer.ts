/**
 * 0.18.39 · Agência Autônoma — executor do Otimizador (job agency.optimizer, a cada hora).
 *
 * Regra da empresa (Skill optimizer): ir desativando os criativos de MAIOR custo, um a um, até sobrar o mínimo
 * (minCreativesLeft, padrão 1); a campanha é encerrada quando o ROI médio continua abaixo do ROI mínimo do site,
 * inclusive com o último criativo.
 *
 * Para cada campanha Meta ativa do site (conta de anúncio do site, domínio do site):
 *  - janela de avaliação = desde o início da campanha ou desde a última ação nela (cada passo tem amostra nova);
 *  - só decide com amostra mínima: minHoursBeforeAction horas de janela e minSpendBrl de gasto dos anúncios ativos;
 *  - ROI da janela = o mesmo ROI das telas do Pluto (receita líquida do revShare × cotação do ROI − Meta − IVA) ÷ gasto,
 *    somando as linhas dos anúncios ativos e as linhas da campanha sem anúncio identificado;
 *  - ROI ≥ mínimo: não mexe. Abaixo: pausa o anúncio ativo de maior gasto na janela; se já está no mínimo de
 *    criativos, pausa a campanha (encerrada, sem apagar nada).
 *  - mode "suggest" só registra a recomendação; "auto" (padrão) executa na Meta com o token do System User do site.
 *
 * Não age com dados velhos: a conta de anúncio precisa ter sincronizado nas últimas 3 horas.
 * Não chama a IA. Cada decisão fica em arb_optimizer_actions e na Atividade dos agentes.
 */
import { config } from '../config.js';
import { one, q } from '../db.js';
import { decrypt } from '../lib/crypto.js';
import { today } from '../lib/dates.js';
import { aggregate } from './metrics.js';
import { graphPost, toHttpError } from './metaGraph.js';
import { activeSites, agentEvent, brl, pct, skillParams, syncedMetaAccount, type AgentSite } from './agencyAgents.js';
import type { JobResult } from './sync/index.js';

export interface OptimizerParams { minCreativesLeft: number; mode: 'auto' | 'suggest'; minHoursBeforeAction: number; minSpendBrl: number; hoursBetweenActions: number }
const DEFAULTS = { minCreativesLeft: 1, mode: 'auto' as const, minHoursBeforeAction: 24, hoursBetweenActions: 12 };
const STALE_HOURS = 3;
const TZ = config.appTz.replace(/[^A-Za-z0-9_/+-]/g, '');
const HOUR = 3_600_000;

export async function runAgencyOptimizer(): Promise<JobResult> {
  const day = today();
  const sites = (await activeSites()).filter((s) => s.operation_start_date && s.operation_start_date <= day);
  if (!sites.length) return { status: 'skipped', message: 'nenhum site da Agência em operação' };
  const { params, version, invalid } = await skillParams<OptimizerParams>('optimizer');
  if (invalid.length) await agentEvent(null, 'optimizer', 'warn', `Parâmetros da Skill Otimizador (v${version}) inválidos, usando os padrões: ${invalid.join('; ')}`, { dedupeKey: 'params', everyHours: 24 });

  const notes: string[] = [];
  let failed = 0;
  for (const site of sites) {
    const p: OptimizerParams = { ...DEFAULTS, minSpendBrl: site.test_budget_brl, ...params };
    try {
      notes.push(`${site.hostname}: ${await optimizeSite(site, p)}`);
    } catch (e) {
      failed++;
      const msg = (e as Error).message;
      notes.push(`${site.hostname}: erro (${msg})`);
      await agentEvent(site.id, 'optimizer', 'error', `Falha ao otimizar o site: ${msg}`, { dedupeKey: 'crash', everyHours: 6 }).catch(() => {});
    }
  }
  return { status: failed === sites.length ? 'failed' : 'success', message: notes.join(' · ').slice(0, 500) };
}

interface Camp { id: string; external_id: string; name: string; first_date: string | null; last_action: Date | null }
interface Ad { id: string; external_id: string; name: string }

async function optimizeSite(site: AgentSite, p: OptimizerParams): Promise<string> {
  if (!site.meta_token_enc || !site.meta_ad_account_id) return 'sem token ou conta de anúncio';
  const account = await syncedMetaAccount(site.meta_ad_account_id);
  if (!account) {
    await agentEvent(site.id, 'optimizer', 'error', `A conta de anúncio act_${site.meta_ad_account_id} não está na sincronização da Meta do Pluto: o Otimizador não enxerga custo nem receita e não age.`, { dedupeKey: 'account-not-synced', everyHours: 6 });
    return 'conta fora da sincronização';
  }
  if (!account.lastSyncAt || Date.now() - new Date(account.lastSyncAt).getTime() > STALE_HOURS * HOUR) {
    await agentEvent(site.id, 'optimizer', 'warn', `A conta de anúncio ${account.name} não sincroniza há mais de ${STALE_HOURS} h${account.status && account.status !== 'ok' ? ` (status: ${account.status})` : ''}: nenhuma decisão com dados velhos.`, { dedupeKey: 'stale', everyHours: 6 });
    return 'dados da Meta desatualizados';
  }

  const camps = await q<Camp>(`
    SELECT c.id::text, c.external_id, c.name,
           (SELECT min(m.date)::text FROM daily_metrics m WHERE m.campaign_id = c.id AND m.platform = 'meta' AND m.spend_brl > 0) AS first_date,
           (SELECT max(x.created_at) FROM arb_optimizer_actions x WHERE x.meta_campaign_id = c.external_id AND x.status IN ('ok', 'suggested')) AS last_action
      FROM campaigns c
     WHERE c.account_id = $1 AND c.platform = 'meta' AND c.status = 'ENABLED' AND c.domain_id = $2
     ORDER BY c.id`, [account.id, site.domain_id]);
  if (!camps.length) return 'nenhuma campanha ativa';

  const token = decrypt(site.meta_token_enc);
  const out = { waiting: 0, ok: 0, acted: 0, suggested: 0, failed: 0 };
  for (const c of camps) {
    const r = await optimizeCampaign(site, p, token, c);
    out[r]++;
  }
  const parts = [`${camps.length} campanha(s)`, out.ok && `${out.ok} acima do ROI mínimo`, out.waiting && `${out.waiting} aguardando amostra`,
    out.acted && `${out.acted} ação(ões)`, out.suggested && `${out.suggested} sugestão(ões)`, out.failed && `${out.failed} falha(s)`].filter(Boolean);
  return parts.join(', ');
}

async function optimizeCampaign(site: AgentSite, p: OptimizerParams, token: string, c: Camp): Promise<'waiting' | 'ok' | 'acted' | 'suggested' | 'failed'> {
  if (!c.first_date) return 'waiting';
  const now = Date.now();
  // início da janela: última ação, ou o começo do primeiro dia com gasto (fuso do Pluto)
  const startRow = c.last_action ? null : await one<{ t: Date }>(`SELECT ($1::date::timestamp AT TIME ZONE '${TZ}') AS t`, [c.first_date]);
  const windowStart = c.last_action ? new Date(c.last_action) : new Date(startRow!.t);
  const hours = (now - windowStart.getTime()) / HOUR;
  if (hours < p.minHoursBeforeAction) return 'waiting';
  if (c.last_action && (now - new Date(c.last_action).getTime()) / HOUR < p.hoursBetweenActions) return 'waiting';

  const ads = await q<Ad>(`
    SELECT a.id::text, a.external_id, a.name FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id
     WHERE g.campaign_id = $1 AND a.status = 'ACTIVE' ORDER BY a.id`, [c.id]);
  if (!ads.length) return 'waiting';

  const from = c.last_action ? (await one<{ d: string }>(`SELECT ($1::timestamptz AT TIME ZONE '${TZ}')::date::text AS d`, [windowStart]))!.d : c.first_date;
  const to = today();
  const ids = ads.map((a) => a.id);
  const base = { from, to, domainIds: [site.domain_id], filter: null };
  const perAd = await aggregate({ ...base, groupBy: 'm.ad_id', where: 'm.campaign_id = $5::bigint AND m.ad_id = ANY($6::bigint[])', params: [c.id, ids] });
  const camp = (await aggregate({ ...base, where: 'm.campaign_id = $5::bigint AND (m.ad_id IS NULL OR m.ad_id = ANY($6::bigint[]))', params: [c.id, ids] })).get('');
  const spend = camp?.spend ?? 0;
  if (spend < p.minSpendBrl) return 'waiting';
  const roi = camp?.roi ?? null;
  const metrics = { from, to, spendBrl: spend, revenueBrl: camp?.revenueBrl ?? 0, profitBrl: camp?.profit ?? 0, roiPct: roi, minRoiPct: site.min_roi_pct, activeAds: ads.length, hoursInWindow: Math.round(hours) };
  if (roi != null && roi >= site.min_roi_pct) return 'ok';

  const roiText = `ROI ${pct(roi)} (mínimo ${pct(site.min_roi_pct)}) com ${brl(spend)} de gasto desde ${from.split('-').reverse().join('/')}`;
  if (ads.length > p.minCreativesLeft) {
    // anúncio de maior gasto na janela
    const worst = ads.map((a) => ({ a, spend: perAd.get(a.id)?.spend ?? 0, roi: perAd.get(a.id)?.roi ?? null })).sort((x, y) => y.spend - x.spend)[0];
    const reason = `${roiText}: pausar o anúncio de maior gasto, "${worst.a.name}" (${brl(worst.spend)}, ROI ${pct(worst.roi)}). Ficam ${ads.length - 1} anúncio(s) ativo(s).`;
    return act(site, p, token, { campaign: c, ad: worst.a, action: 'pause_ad', reason, metrics: { ...metrics, adSpendBrl: worst.spend, adRoiPct: worst.roi } });
  }
  const reason = `${roiText}, já com ${ads.length} criativo(s), o mínimo da Skill: encerrar a campanha "${c.name}" (pausada na Meta, nada é apagado).`;
  return act(site, p, token, { campaign: c, ad: null, action: 'end_campaign', reason, metrics });
}

async function act(site: AgentSite, p: OptimizerParams, token: string, x: { campaign: Camp; ad: Ad | null; action: 'pause_ad' | 'end_campaign'; reason: string; metrics: Record<string, unknown> }): Promise<'acted' | 'suggested' | 'failed'> {
  const target = x.ad ? x.ad.external_id : x.campaign.external_id;
  const record = (status: 'ok' | 'failed' | 'suggested', error: string | null) => q(`
    INSERT INTO arb_optimizer_actions (site_id, campaign_id, ad_id, meta_campaign_id, meta_ad_id, action, mode, status, reason, metrics, error)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [site.id, x.campaign.id, x.ad?.id ?? null, x.campaign.external_id, x.ad?.external_id ?? null, x.action, p.mode, status, x.reason, JSON.stringify(x.metrics), error]);

  if (p.mode === 'suggest') {
    await record('suggested', null);
    await agentEvent(site.id, 'optimizer', 'info', `Sugestão (modo suggest, nada foi alterado na Meta): ${x.reason}`, { data: x.metrics });
    return 'suggested';
  }
  try {
    await graphPost(token, target, { status: 'PAUSED' });
  } catch (e) {
    const msg = toHttpError(e).message;
    await record('failed', msg);
    await agentEvent(site.id, 'optimizer', 'error', `Não consegui ${x.action === 'pause_ad' ? 'pausar o anúncio' : 'encerrar a campanha'} na Meta (${msg}). Decisão: ${x.reason}`, { dedupeKey: `fail:${target}`, everyHours: 6, data: x.metrics });
    return 'failed';
  }
  // reflete já no Pluto (a próxima sincronização confirma) para a próxima execução não contar o objeto como ativo
  if (x.ad) await q(`UPDATE ads SET status = 'PAUSED' WHERE id = $1`, [x.ad.id]);
  else await q(`UPDATE campaigns SET status = 'PAUSED', updated_at = now() WHERE id = $1`, [x.campaign.id]);
  await record('ok', null);
  await agentEvent(site.id, 'optimizer', 'action', x.action === 'pause_ad' ? `Anúncio pausado: ${x.reason}` : `Campanha encerrada: ${x.reason}`, { data: x.metrics });
  return 'acted';
}
