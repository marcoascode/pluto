/**
 * 0.18.39 · 0.18.40 · Agência Autônoma — executor do Otimizador (job agency.optimizer, a cada hora).
 *
 * Regra da empresa (Skill optimizer):
 *  - CORTE: ir desativando os criativos de MAIOR custo, um a um, até sobrar o mínimo (minCreativesLeft, padrão 1);
 *    a campanha é encerrada quando o ROI médio continua abaixo do ROI mínimo do site, inclusive com o último criativo.
 *  - ESCALA (0.18.40, liga com scaleMinRoiPct + scaleStepBrl): com o ROI ≥ scaleMinRoiPct, soma scaleStepBrl ao orçamento
 *    diário, até scaleMaxBudgetBrl. Na Meta o orçamento fica no conjunto (ABO) ou na campanha (CBO), não no anúncio:
 *    escala-se o conjunto/campanha onde estão os criativos que sobraram.
 *  - DUPLICAR (0.18.41, scaleMethod "duplicate"): em vez de aumentar o orçamento da campanha, copia a campanha na Meta
 *    só com os conjuntos e anúncios ativos (os criativos pausados ficam de fora) e dá à cópia o orçamento atual + scaleStepBrl. A original segue como está. Cada original gera no máximo
 *    maxDuplicatesPerCampaign cópias; cópias não geram cópias. Enquanto a cópia não tiver outra ação do Otimizador, ROI
 *    abaixo do ROI de escala pausa a cópia (é o "voltar ao patamar anterior": a original continua no orçamento de antes).
 *  - QUEDA DEPOIS DA ESCALA: se, na análise seguinte a um aumento, o ROI fica abaixo de scaleMinRoiPct, onScaleDecline
 *    decide: "revert" volta ao orçamento anterior ao aumento (o patamar que tinha ROI para escalar) ou "pause" pausa o
 *    conjunto/campanha escalado. Depois de voltar, só escala de novo após scaleCooldownHours.
 *
 * Para cada campanha Meta ativa do site (conta de anúncio do site, domínio do site):
 *  - janela de avaliação = desde o início da campanha ou desde a última ação nela (cada passo tem amostra nova);
 *  - só decide com amostra mínima: minHoursBeforeAction horas de janela e minSpendBrl de gasto dos anúncios ativos;
 *  - ROI da janela = o mesmo ROI das telas do Pluto (receita líquida do revShare × cotação do ROI − Meta − IVA) ÷ gasto,
 *    somando as linhas dos anúncios ativos e as linhas da campanha sem anúncio identificado;
 *  - mode "suggest" só registra a recomendação; "auto" (padrão) executa na Meta com o token do System User do site.
 *
 * 0.18.56 · 0.18.57 · CORTE POR CUSTO (antes de tudo, sem esperar amostra de ROI nem o intervalo entre ações): cada regra
 * de costCuts pausa na hora o anúncio ativo que a atinge, com os números da vida inteira do anúncio. Padrão, na ordem:
 *  1. ≥ 10 impressões, nenhum clique no link e gasto > R$ 10 (o criativo que gasta sem receber clique);
 *  2. ≥ 20 impressões e CPC > R$ 6;
 *  3. ≥ 100 impressões e CPC > R$ 4.
 * CPC = gasto na Meta (sem impostos) ÷ cliques no link, como no Gerenciador de Anúncios; só existe com pelo menos um
 * clique (anúncio sem clique é tratado pelas regras de gasto). Se nenhum anúncio ativo sobra, a campanha é encerrada.
 * Os que sobram seguem para a análise de ROI abaixo.
 *
 * 0.18.65 · REGRAS POR PAÍS: os valores acima (e a proteção abaixo) são as regras dos EUA (countryRules.US). Campanha em
 * outro país segue a mesma lógica com os valores do país em countryRules; país sem regra fica sem corte por custo e sem
 * proteção (só a análise de ROI), com aviso. O país vem da segmentação da campanha (tarefa do Gestor de mídia; a cópia de
 * escala herda o da original) ou, sem tarefa, dos países-alvo do site.
 *
 * 0.18.65 · PROTEÇÃO DO CPC BARATO (cpcProtect; EUA: CPC < R$ 1,80, 2 dias, drop-off ≤ 50%): o Otimizador registra o
 * primeiro momento em que vê o CPC (vida inteira) do anúncio abaixo do valor (arb_ad_cpc_marks). Por minDays dias a partir
 * daí, o anúncio não é pausado pelo ROI abaixo do mínimo (nem a campanha é encerrada por isso) enquanto o drop-off da URL
 * (100% − conclusão do rewarded da página no Journey 360, desde o primeiro dia da campanha) não passar de maxDropOffPct.
 * Drop-off desconhecido (Journey sem dados da página) não protege. Os cortes por custo continuam valendo.
 *
 * 0.18.76 · CRIATIVO VENCEDOR (winnerScale; EUA: ≥ 100 impressões acumuladas, CPC < R$ 3,00 e ROI acima do mínimo do
 * site): o anúncio que atinge a regra (números da vida inteira) é escalado numa CÓPIA da campanha só com ele ativo (o
 * conjunto dele e só ele), com o orçamento da original (campanha no CBO, conjunto do anúncio no ABO) ou winnerBudgetBrl.
 * Cada criativo da campanha que atingir a regra ganha a sua própria cópia (no máximo uma por criativo); cópias não geram
 * cópias. Vale depois de minHoursBeforeAction horas de campanha (a receita do GAM chega com atraso), não espera o intervalo
 * entre ações e não mexe na janela de ROI da original. Site travado pelo Guardião de risco não escala.
 *
 * Não age com dados velhos: a conta de anúncio precisa ter sincronizado nas últimas 3 horas.
 * Não chama a IA. Cada decisão fica em arb_optimizer_actions e na Atividade dos agentes.
 */
import { config } from '../config.js';
import { one, q } from '../db.js';
import { decrypt } from '../lib/crypto.js';
import { addDays, today } from '../lib/dates.js';
import { aggregate, roiDays } from './metrics.js';
import { graphGet, graphList, graphPost, toHttpError } from './metaGraph.js';
import { activeSites, agentEvent, brl, COPY_ACTIONS_SQL, ddmm, holdText, notify, pct, skillParams, syncedMetaAccount, type AgentSite } from './agencyAgents.js';
import { normPath } from './rewardedBlock.js';
import { journeyArticles, publenoDomainId } from './sync/publenoMcp.js';
import { HttpError } from '../lib/http.js';
import { SyncError } from './sync/http.js';
import type { JobResult } from './sync/index.js';

/** Erro da Meta (traduzido) ou a mensagem do próprio erro do Otimizador. */
const errText = (e: unknown) => (e instanceof SyncError || e instanceof HttpError ? toHttpError(e).message : e instanceof Error ? e.message : String(e));

export interface OptimizerParams {
  minCreativesLeft: number; mode: 'auto' | 'suggest'; minHoursBeforeAction: number; minSpendBrl: number; hoursBetweenActions: number;
  scaleMinRoiPct?: number; scaleStepBrl?: number; scaleMaxBudgetBrl?: number; onScaleDecline: 'revert' | 'pause'; scaleCooldownHours: number;
  scaleMethod: 'budget' | 'duplicate'; maxDuplicatesPerCampaign: number;
  /** 0.18.56 · corte imediato por custo (formato antigo: se preenchido, vale como countryRules.US.costCuts) */
  costCuts?: CostCut[];
  /** 0.18.65 · regras de custo por país (código ISO de 2 letras) */
  countryRules: Record<string, CountryRule>;
  /** 0.18.76 · orçamento diário da cópia do criativo vencedor (ausente = o mesmo orçamento da original) */
  winnerBudgetBrl?: number;
  /** 0.18.88 · regra de decisão: impressões e CPC (padrão) ou evolução do ROI dos conjuntos (optimizeCampaignRoi) */
  strategy?: 'cost-cpc' | 'roi-trend';
  roiTrend?: Partial<RoiTrendParams>;
}
/** 0.18.88 · estratégia "roi-trend" */
export interface RoiTrendParams { minDays: number; scalePct: number; tolerancePts: number; duplicateRoiPct: number | null; bestUrlMinImpressions: number; bestUrlDays: number; maxBudgetBrl?: number }
export const ROI_TREND_DEFAULT: RoiTrendParams = { minDays: 3, scalePct: 20, tolerancePts: 0, duplicateRoiPct: 40, bestUrlMinImpressions: 500, bestUrlDays: 7 };
/** 0.18.65 · Proteção do CPC barato: ativo por minDays dias desde o 1º CPC < maxCpcBrl, se o drop-off ≤ maxDropOffPct. */
export interface CpcProtect { maxCpcBrl: number; minDays: number; maxDropOffPct: number }
/** 0.18.76 · Criativo vencedor: ≥ minImpressions impressões acumuladas, CPC < maxCpcBrl e ROI acima do mínimo do site. */
export interface WinnerScale { minImpressions: number; maxCpcBrl: number }
export interface CountryRule { costCuts?: CostCut[]; cpcProtect?: CpcProtect | null; winnerScale?: WinnerScale | null }
/** Regra de corte: a partir de minImpressions (e, com maxClicks, só com até tantos cliques), CPC ou gasto acima de maxBrl. */
export interface CostCut { minImpressions: number; maxBrl: number; metric?: 'cpc' | 'spend'; maxClicks?: number }
export const COST_CUTS_DEFAULT: CostCut[] = [
  { minImpressions: 10, maxClicks: 0, metric: 'spend', maxBrl: 10 },
  { minImpressions: 20, metric: 'cpc', maxBrl: 6 },
  { minImpressions: 100, metric: 'cpc', maxBrl: 4 },
];
export const CPC_PROTECT_DEFAULT: CpcProtect = { maxCpcBrl: 1.8, minDays: 2, maxDropOffPct: 50 };
export const WINNER_SCALE_DEFAULT: WinnerScale = { minImpressions: 100, maxCpcBrl: 3 };
/** Regras dos EUA: as de todas as campanhas até a 0.18.64. */
export const COUNTRY_RULES_DEFAULT: Record<string, CountryRule> = { US: { costCuts: COST_CUTS_DEFAULT, cpcProtect: CPC_PROTECT_DEFAULT, winnerScale: WINNER_SCALE_DEFAULT } };
const DEFAULTS = { minCreativesLeft: 1, mode: 'auto' as const, minHoursBeforeAction: 24, hoursBetweenActions: 12, onScaleDecline: 'revert' as const, scaleCooldownHours: 72, scaleMethod: 'budget' as const, maxDuplicatesPerCampaign: 1, countryRules: COUNTRY_RULES_DEFAULT };

/** Regras efetivas de uma campanha. country = país das regras (null quando não há regra única para a campanha). */
export interface Rules { country: string | null; countries: string[]; costCuts: CostCut[]; cpcProtect: CpcProtect | null; winnerScale: WinnerScale | null; problem: string | null }
/**
 * Regras dos países da campanha. Nos EUA, o que faltar em countryRules.US usa o padrão; nos outros países, o que faltar
 * fica desligado. Campanha com vários países só tem regras se todos tiverem as mesmas.
 */
export function rulesFor(p: Pick<OptimizerParams, 'countryRules' | 'costCuts'>, rawCountries: string[]): Rules {
  const countries = [...new Set(rawCountries.map((x) => String(x).trim().toUpperCase()).filter(Boolean))];
  const table: Record<string, CountryRule> = { ...p.countryRules };
  if (p.costCuts) table.US = { ...table.US, costCuts: p.costCuts };   // formato antigo = regras dos EUA
  const off = (problem: string | null): Rules => ({ country: null, countries, costCuts: [], cpcProtect: null, winnerScale: null, problem });
  if (!countries.length) return off('campanha sem país identificado');
  const missing = countries.filter((cc) => !table[cc]);
  if (missing.length) return off(`sem regras de custo para ${missing.join(', ')} em countryRules`);
  const eff = countries.map((cc) => {
    const r = table[cc];
    return { costCuts: r.costCuts ?? (cc === 'US' ? COST_CUTS_DEFAULT : []), cpcProtect: r.cpcProtect === undefined ? (cc === 'US' ? CPC_PROTECT_DEFAULT : null) : r.cpcProtect,
      winnerScale: r.winnerScale === undefined ? (cc === 'US' ? WINNER_SCALE_DEFAULT : null) : r.winnerScale };
  });
  if (new Set(eff.map((e) => JSON.stringify(e))).size > 1) return off(`os países ${countries.join(', ')} têm regras de custo diferentes em countryRules`);
  return { country: countries.length === 1 ? countries[0] : null, countries, ...eff[0], problem: null };
}
const STALE_HOURS = 3;
const TZ = config.appTz.replace(/[^A-Za-z0-9_/+-]/g, '');
const HOUR = 3_600_000;

type Action = 'pause_ad' | 'end_campaign' | 'scale_up' | 'scale_revert' | 'scale_pause' | 'scale_duplicate' | 'scale_winner' | 'roi_scale' | 'roi_split' | 'roi_best_url';
type Outcome = 'waiting' | 'ok' | 'acted' | 'suggested' | 'failed';
interface Account { id: string; name: string; currency: string }

export async function runAgencyOptimizer(): Promise<JobResult> {
  const day = today();
  const sites = (await activeSites()).filter((s) => s.operation_start_date && s.operation_start_date <= day);
  if (!sites.length) return { status: 'skipped', message: 'nenhum site da Agência em operação' };
  const { params, version, invalid } = await skillParams<OptimizerParams>('optimizer');
  if (invalid.length) await agentEvent(null, 'optimizer', 'warn', `Parâmetros da Skill Otimizador (v${version}) inválidos, usando os padrões (escala desligada): ${invalid.join('; ')}`, { dedupeKey: 'params', everyHours: 24 });

  dropOffCache.clear();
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

interface Camp { id: string; external_id: string; name: string; first_date: string | null }
interface Ad { id: string; external_id: string; name: string }
interface LastAction { action: Action; status: 'ok' | 'suggested'; created_at: Date; budget_level: 'campaign' | 'adset' | null; budget_object_id: string | null; budget_before_minor: string | null; budget_after_minor: string | null }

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
  if (p.scaleMinRoiPct != null && p.scaleMinRoiPct <= site.min_roi_pct) {
    await agentEvent(site.id, 'optimizer', 'warn', `Escala desligada neste site: o ROI de escala da Skill (${pct(p.scaleMinRoiPct)}) precisa ser maior que o ROI mínimo do site (${pct(site.min_roi_pct)}).`, { dedupeKey: 'scale-roi', everyHours: 24 });
  }

  const camps = await q<Camp>(`
    SELECT c.id::text, c.external_id, c.name,
           (SELECT min(m.date)::text FROM daily_metrics m WHERE m.campaign_id = c.id AND m.platform = 'meta' AND m.spend_brl > 0) AS first_date
      FROM campaigns c
     WHERE c.account_id = $1 AND c.platform = 'meta' AND c.status = 'ENABLED' AND c.domain_id = $2
     ORDER BY c.id`, [account.id, site.domain_id]);
  if (!camps.length) return 'nenhuma campanha ativa';

  const token = decrypt(site.meta_token_enc);
  const out: Record<Outcome, number> = { waiting: 0, ok: 0, acted: 0, suggested: 0, failed: 0 };
  for (const c of camps) out[await optimizeCampaign(site, p, account, token, c)]++;
  const parts = [`${camps.length} campanha(s)`, out.ok && `${out.ok} sem mudança`, out.waiting && `${out.waiting} aguardando amostra`,
    out.acted && `${out.acted} ação(ões)`, out.suggested && `${out.suggested} sugestão(ões)`, out.failed && `${out.failed} falha(s)`].filter(Boolean);
  return parts.join(', ');
}

async function optimizeCampaign(site: AgentSite, p: OptimizerParams, account: Account, token: string, c: Camp): Promise<Outcome> {
  if (!c.first_date) return 'waiting';
  if (p.strategy === 'roi-trend') return optimizeCampaignRoi(site, p, account, token, c);   // 0.18.88
  const ctx = await campaignContext(site, p, c);
  const live = await activeAds(c);
  if (!live.length) return 'waiting';
  const life = await adLifetime(site, c, live);
  const cut = await costGuard(site, p, token, c, ctx.rules, live, life);
  if (cut) return cut;
  await markCheapCpc(site, c, ctx.rules, live, life);
  const winner = await winnerGuard(site, p, account, token, c, ctx, live, life);
  if (winner) return winner;
  // 0.18.76: a cópia do criativo vencedor não conta como ação na original (não muda a janela de ROI dela)
  const last = await one<LastAction>(`
    SELECT action, status, created_at, budget_level, budget_object_id, budget_before_minor::text, budget_after_minor::text
      FROM arb_optimizer_actions WHERE meta_campaign_id = $1 AND status IN ('ok', 'suggested') AND action <> 'scale_winner' ORDER BY created_at DESC LIMIT 1`, [c.external_id]);
  const now = Date.now();
  // início da janela: última ação, ou o começo do primeiro dia com gasto (fuso do Pluto)
  const windowStart = last ? new Date(last.created_at)
    : new Date((await one<{ t: Date }>(`SELECT ($1::date::timestamp AT TIME ZONE '${TZ}') AS t`, [c.first_date]))!.t);
  const hours = (now - windowStart.getTime()) / HOUR;
  if (hours < p.minHoursBeforeAction) return 'waiting';
  if (last && hours < p.hoursBetweenActions) return 'waiting';

  const ads = live;

  const from = last ? (await one<{ d: string }>(`SELECT ($1::timestamptz AT TIME ZONE '${TZ}')::date::text AS d`, [windowStart]))!.d : c.first_date;
  const to = today();
  const ids = ads.map((a) => a.id);
  const base = { from, to, domainIds: [site.domain_id], filter: null };
  const perAd = await aggregate({ ...base, groupBy: 'm.ad_id', where: 'm.campaign_id = $5::bigint AND m.ad_id = ANY($6::bigint[])', params: [c.id, ids] });
  const camp = (await aggregate({ ...base, where: 'm.campaign_id = $5::bigint AND (m.ad_id IS NULL OR m.ad_id = ANY($6::bigint[]))', params: [c.id, ids] })).get('');
  const spend = camp?.spend ?? 0;
  if (spend < p.minSpendBrl) return 'waiting';
  const roi = camp?.roi ?? null;
  const metrics: Record<string, unknown> = { from, to, spendBrl: spend, revenueBrl: camp?.revenueBrl ?? 0, profitBrl: camp?.profit ?? 0, roiPct: roi, minRoiPct: site.min_roi_pct, activeAds: ads.length, hoursInWindow: Math.round(hours) };
  const roiText = `ROI ${pct(roi)} (mínimo ${pct(site.min_roi_pct)}) com ${brl(spend)} de gasto desde ${from.split('-').reverse().join('/')}`;
  // 0.18.44: site travado pelo Guardião de risco não escala (os cortes continuam)
  const scaleOn = p.scaleMinRoiPct != null && p.scaleStepBrl != null && p.scaleMinRoiPct > site.min_roi_pct && !holdText(site.risk_holds);

  // 0 · cópia criada pela escala por duplicação, na primeira análise: o ROI justifica a cópia?
  const origin = await one<{ meta_campaign_id: string }>(`
    SELECT meta_campaign_id FROM arb_optimizer_actions WHERE action = 'scale_duplicate' AND status = 'ok' AND budget_object_id = $1 ORDER BY created_at DESC LIMIT 1`, [c.external_id]);
  if (origin && !last) {
    const bar = p.scaleMinRoiPct ?? site.min_roi_pct;
    if (roi == null || roi < bar) {
      return act(site, p, token, { campaign: c, ad: null, action: 'scale_pause', objectId: c.external_id, body: { status: 'PAUSED' },
        budget: { level: 'campaign', objectId: c.external_id, beforeMinor: 0, afterMinor: 0 },
        reason: `${roiText}, abaixo do ROI de escala (${pct(bar)}) na análise da cópia de escala "${c.name}" (original ${origin.meta_campaign_id}): pausar a cópia; a original segue no orçamento de antes.`, metrics });
    }
  }

  // 1 · análise seguinte a um aumento: o ROI ainda justifica o patamar?
  if (last?.action === 'scale_up' && last.budget_object_id && last.budget_before_minor != null) {
    const bar = p.scaleMinRoiPct ?? site.min_roi_pct;
    if (roi == null || roi < bar) {
      const before = Number(last.budget_before_minor), after = Number(last.budget_after_minor);
      const isCamp = last.budget_level === 'campaign';
      const what = isCamp ? `a campanha "${c.name}" (CBO)` : `o conjunto ${last.budget_object_id}`;
      const ofWhat = isCamp ? `da campanha "${c.name}" (CBO)` : `do conjunto ${last.budget_object_id}`;
      const budget = { level: last.budget_level!, objectId: last.budget_object_id, beforeMinor: after, afterMinor: before };
      if (p.onScaleDecline === 'revert') {
        return act(site, p, token, { campaign: c, ad: null, action: 'scale_revert', objectId: last.budget_object_id, body: { daily_budget: before }, budget,
          reason: `${roiText}, abaixo do ROI de escala (${pct(bar)}) depois do aumento: orçamento ${ofWhat} volta de ${brl(after / 100)} para ${brl(before / 100)}/dia.`, metrics });
      }
      return act(site, p, token, { campaign: c, ad: null, action: 'scale_pause', objectId: last.budget_object_id, body: { status: 'PAUSED' }, budget: { ...budget, afterMinor: after },
        reason: `${roiText}, abaixo do ROI de escala (${pct(bar)}) depois do aumento para ${brl(after / 100)}/dia: pausar ${what}.`, metrics });
    }
  }

  // 2 · abaixo do ROI mínimo: corta o criativo de maior gasto; no mínimo de criativos, encerra a campanha
  //     0.18.65: anúncio protegido pelo CPC barato não é pausado, e a campanha com anúncio protegido não é encerrada
  if (roi == null || roi < site.min_roi_pct) {
    const prot = await protectedAds(site, c, ctx, ads, life);
    const protText = prot.size ? ` Protegido(s) pelo CPC barato (${prot.size}): ${[...prot.values()].join('; ')}.` : '';
    const candidates = ads.filter((a) => !prot.has(a.id));
    if (ads.length > p.minCreativesLeft && candidates.length) {
      const worst = candidates.map((a) => ({ a, spend: perAd.get(a.id)?.spend ?? 0, roi: perAd.get(a.id)?.roi ?? null })).sort((x, y) => y.spend - x.spend)[0];
      return act(site, p, token, { campaign: c, ad: worst.a, action: 'pause_ad', objectId: worst.a.external_id, body: { status: 'PAUSED' },
        reason: `${roiText}: pausar o anúncio de maior gasto${prot.size ? ' fora da proteção do CPC barato' : ''}, "${worst.a.name}" (${brl(worst.spend)}, ROI ${pct(worst.roi)}). Ficam ${ads.length - 1} anúncio(s) ativo(s).${protText}`,
        metrics: { ...metrics, adSpendBrl: worst.spend, adRoiPct: worst.roi, protectedAds: prot.size } });
    }
    if (prot.size) {
      await agentEvent(site.id, 'optimizer', 'info', `Campanha "${c.name}" com ${roiText}, mas mantida: ${prot.size === ads.length ? 'todos os anúncios ativos estão' : 'o mínimo de criativos inclui anúncio'} na proteção do CPC barato.${protText}`,
        { dedupeKey: `cpc-protect:${c.external_id}`, everyHours: 12, data: { ...metrics, protectedAds: prot.size } });
      return 'ok';
    }
    return act(site, p, token, { campaign: c, ad: null, action: 'end_campaign', objectId: c.external_id, body: { status: 'PAUSED' },
      reason: `${roiText}, já com ${ads.length} criativo(s), o mínimo da Skill: encerrar a campanha "${c.name}" (pausada na Meta, nada é apagado).`, metrics });
  }

  // 3 · acima do ROI de escala: aumenta o orçamento
  if (!scaleOn || roi < p.scaleMinRoiPct!) return 'ok';
  const revert = await one<{ t: Date }>(`SELECT max(created_at) AS t FROM arb_optimizer_actions WHERE meta_campaign_id = $1 AND action = 'scale_revert' AND status IN ('ok', 'suggested')`, [c.external_id]);
  if (revert?.t && (now - new Date(revert.t).getTime()) / HOUR < p.scaleCooldownHours) return 'ok';
  if (account.currency !== 'BRL') {
    await agentEvent(site.id, 'optimizer', 'warn', `Escala parada: a conta ${account.name} está em ${account.currency} e os valores de escala da Skill são em R$.`, { dedupeKey: 'scale-currency', everyHours: 24 });
    return 'ok';
  }
  let b: Awaited<ReturnType<typeof currentBudget>>;
  try { b = await currentBudget(token, c.external_id); } catch (e) { b = { error: toHttpError(e).message }; }
  if ('error' in b) {
    await agentEvent(site.id, 'optimizer', 'warn', `Campanha "${c.name}" com ${roiText} poderia escalar, mas ${b.error}`, { dedupeKey: `scale-budget:${c.external_id}`, everyHours: 24 });
    return 'ok';
  }
  const maxMinor = Math.round((p.scaleMaxBudgetBrl ?? site.test_budget_brl * 10) * 100);
  if (b.minor >= maxMinor) {
    await agentEvent(site.id, 'optimizer', 'info', `Campanha "${c.name}" com ${roiText} já está no teto de escala (${brl(maxMinor / 100)}/dia).`, { dedupeKey: `scale-cap:${c.external_id}`, everyHours: 24 });
    return 'ok';
  }
  const next = Math.min(b.minor + Math.round(p.scaleStepBrl! * 100), maxMinor);
  const what = b.level === 'campaign' ? `da campanha "${c.name}" (CBO)` : `do conjunto "${b.name}"`;
  if (p.scaleMethod === 'duplicate') {
    if (origin || ctx.copyOf) return 'ok';   // cópias (inclusive as do criativo vencedor) não geram cópias
    const n = await one<{ n: number }>(`SELECT count(*)::int AS n FROM arb_optimizer_actions WHERE meta_campaign_id = $1 AND action = 'scale_duplicate'
        AND (status IN ('ok', 'suggested') OR (status = 'failed' AND error LIKE 'cópia % criada%'))`, [c.external_id]);   // cópia que ficou pausada por falha conta: não recria a cada hora
    if ((n?.n ?? 0) >= p.maxDuplicatesPerCampaign) {
      await agentEvent(site.id, 'optimizer', 'info', `Campanha "${c.name}" com ${roiText} já gerou ${n!.n} cópia(s) de escala, o máximo da Skill (maxDuplicatesPerCampaign).`, { dedupeKey: `dup-cap:${c.external_id}`, everyHours: 24 });
      return 'ok';
    }
    const level = b.level;
    return act(site, p, token, { campaign: c, ad: null, action: 'scale_duplicate', objectId: c.external_id, body: {},
      budget: { level, objectId: '', beforeMinor: b.minor, afterMinor: next },
      exec: () => duplicateCampaign(token, c.external_id, level, next),
      reason: `${roiText}, acima do ROI de escala (${pct(p.scaleMinRoiPct!)}): duplicar a campanha "${c.name}" com orçamento ${brl(next / 100)}/dia (a original segue com ${brl(b.minor / 100)}/dia ${what}).`, metrics });
  }
  return act(site, p, token, { campaign: c, ad: null, action: 'scale_up', objectId: b.objectId, body: { daily_budget: next },
    budget: { level: b.level, objectId: b.objectId, beforeMinor: b.minor, afterMinor: next },
    reason: `${roiText}, acima do ROI de escala (${pct(p.scaleMinRoiPct!)}): orçamento ${what} sobe de ${brl(b.minor / 100)} para ${brl(next / 100)}/dia.`, metrics });
}

/** Números de um anúncio para o corte por custo (vida inteira). */
export interface AdCost { impressions: number; clicks: number; spend: number }
/** CPC: gasto ÷ cliques no link (null sem clique). */
export const cpcOf = (x: AdCost) => (x.clicks > 0 ? x.spend / x.clicks : null);
/** Primeira regra de costCuts que o anúncio atinge (ou null), na ordem da lista. */
export function costCutHit(x: AdCost, cuts: CostCut[]): CostCut | null {
  return cuts.find((r) => {
    if (x.impressions < r.minImpressions || (r.maxClicks != null && x.clicks > r.maxClicks)) return false;
    if ((r.metric ?? 'cpc') === 'spend') return x.spend > r.maxBrl;
    const cpc = cpcOf(x);
    return cpc != null && cpc > r.maxBrl;
  }) ?? null;
}

/**
 * 0.18.56 · Corte imediato por custo: pausa os anúncios ativos que atingem uma regra de costCuts e, sem anúncio ativo
 * sobrando, encerra a campanha. Devolve null quando nenhum anúncio foi cortado (segue a análise de ROI).
 */
async function costGuard(site: AgentSite, p: OptimizerParams, token: string, c: Camp, rules: Rules, ads: Ad[], life: Map<string, AdCost>): Promise<Outcome | null> {
  if (!rules.costCuts.length || !ads.length) return null;
  const to = today();
  const hits = ads.map((a) => {
    const x = life.get(a.id)!;
    return { a, x, rule: costCutHit(x, rules.costCuts) };
  }).filter((h) => h.rule);
  if (!hits.length) return null;

  // no modo suggest, não repete a mesma sugestão a cada hora
  const recent = p.mode === 'suggest' ? new Set((await q<{ meta_ad_id: string }>(`
    SELECT meta_ad_id FROM arb_optimizer_actions WHERE meta_campaign_id = $1 AND action = 'pause_ad' AND status = 'suggested'
       AND created_at > now() - make_interval(hours => $2)`, [c.external_id, p.hoursBetweenActions])).map((r) => r.meta_ad_id)) : new Set<string>();
  const todo = hits.filter((h) => !recent.has(h.a.external_id));
  if (!todo.length) return 'ok';

  const out: Outcome[] = [];
  for (const { a, x, rule } of todo) {
    const r = rule!;
    const metric = (r.metric ?? 'cpc') === 'spend' ? `gasto ${brl(x.spend)} acima de ${brl(r.maxBrl)}` : `CPC ${brl(cpcOf(x)!)} acima de ${brl(r.maxBrl)}`;
    const ruleText = `a partir de ${r.minImpressions} impressões${r.maxClicks != null ? (r.maxClicks === 0 ? ' sem clique' : ` com até ${r.maxClicks} clique(s)`) : ''}${rules.country ? `, ${rules.country}` : ''}`;
    out.push(await act(site, p, token, { campaign: c, ad: a, action: 'pause_ad', objectId: a.external_id, body: { status: 'PAUSED' },
      reason: `Corte por custo: "${a.name}" com ${x.impressions} impressões, ${x.clicks} clique(s) no link e ${metric} (regra: ${ruleText}). Pausado sem esperar a análise de ROI.`,
      metrics: { from: c.first_date, to, adImpressions: x.impressions, adLinkClicks: x.clicks, adSpendBrl: x.spend, adCpcBrl: cpcOf(x), rule: r, countries: rules.countries } }));
  }
  const left = ads.length - todo.length;
  if (left === 0 && !out.includes('failed')) {
    out.push(await act(site, p, token, { campaign: c, ad: null, action: 'end_campaign', objectId: c.external_id, body: { status: 'PAUSED' },
      reason: `Corte por custo: nenhum anúncio ativo sobrou em "${c.name}" (${todo.length} pausado(s) pelas regras de custo). Campanha encerrada (pausada na Meta, nada é apagado).`,
      metrics: { from: c.first_date, to, pausedAds: todo.length } }));
  }
  return out.includes('failed') ? 'failed' : out.includes('acted') ? 'acted' : 'suggested';
}

/**
 * 0.18.76 · Criativo vencedor: cada anúncio ativo com pelo menos winnerScale.minImpressions impressões acumuladas, CPC
 * abaixo de winnerScale.maxCpcBrl e ROI (vida inteira) acima do ROI mínimo do site ganha uma cópia da campanha só com ele
 * ativo. No máximo uma cópia por criativo; cópias não geram cópias. Devolve null quando nenhum criativo foi duplicado.
 */
async function winnerGuard(site: AgentSite, p: OptimizerParams, account: Account, token: string, c: Camp, ctx: CampCtx, ads: Ad[], life: Map<string, AdCost>): Promise<Outcome | null> {
  const w = ctx.rules.winnerScale;
  if (!w || ctx.copyOf || !ads.length || holdText(site.risk_holds)) return null;
  // a receita do GAM chega com atraso: só julga o ROI depois de minHoursBeforeAction horas de campanha
  const start = (await one<{ t: Date }>(`SELECT ($1::date::timestamp AT TIME ZONE '${TZ}') AS t`, [c.first_date]))!.t;
  if ((Date.now() - new Date(start).getTime()) / HOUR < p.minHoursBeforeAction) return null;
  const pre = ads.filter((a) => {
    const x = life.get(a.id)!, cpc = cpcOf(x);
    return x.impressions >= w.minImpressions && cpc != null && cpc < w.maxCpcBrl;
  });
  if (!pre.length) return null;
  const to = today();
  const perAd = await aggregate({ from: c.first_date!, to, domainIds: [site.domain_id], filter: null, groupBy: 'm.ad_id',
    where: 'm.campaign_id = $5::bigint AND m.ad_id = ANY($6::bigint[])', params: [c.id, pre.map((a) => a.id)] });
  const winners = pre.filter((a) => { const roi = perAd.get(a.id)?.roi; return roi != null && roi > site.min_roi_pct; });
  if (!winners.length) return null;
  // cópia que ficou pausada por falha também conta: não recria a cada hora
  const done = new Set((await q<{ meta_ad_id: string }>(`
    SELECT meta_ad_id FROM arb_optimizer_actions WHERE action = 'scale_winner' AND meta_ad_id = ANY($1::text[])
       AND (status IN ('ok', 'suggested') OR (status = 'failed' AND error LIKE 'cópia % criada%'))`, [winners.map((a) => a.external_id)])).map((r) => r.meta_ad_id));
  const todo = winners.filter((a) => !done.has(a.external_id));
  if (!todo.length) return null;
  if (p.winnerBudgetBrl != null && account.currency !== 'BRL') {
    await agentEvent(site.id, 'optimizer', 'warn', `Criativo vencedor sem cópia: a conta ${account.name} está em ${account.currency} e winnerBudgetBrl da Skill é em R$.`, { dedupeKey: 'winner-currency', everyHours: 24 });
    return null;
  }

  const out: Outcome[] = [];
  for (const a of todo) {
    const x = life.get(a.id)!, cpc = cpcOf(x)!, roi = perAd.get(a.id)!.roi!;
    let b: Awaited<ReturnType<typeof adBudget>>;
    try { b = await adBudget(token, c.external_id, a.external_id); } catch (e) { b = { error: toHttpError(e).message }; }
    if ('error' in b) {
      await agentEvent(site.id, 'optimizer', 'warn', `Criativo vencedor "${a.name}" (campanha "${c.name}") sem cópia de escala: ${b.error}`, { dedupeKey: `winner-budget:${a.external_id}`, everyHours: 24 });
      continue;
    }
    const after = p.winnerBudgetBrl != null ? Math.round(p.winnerBudgetBrl * 100) : b.minor;
    const level = b.level, adsetId = b.adsetId;
    out.push(await act(site, p, token, { campaign: c, ad: a, action: 'scale_winner', objectId: a.external_id, body: {},
      budget: { level, objectId: '', beforeMinor: b.minor, afterMinor: after },
      exec: () => duplicateAdCampaign(token, c.external_id, adsetId, a.external_id, level, after === b.minor ? null : after),
      reason: `Criativo vencedor: "${a.name}" com ${x.impressions} impressões acumuladas, CPC ${brl(cpc)} (abaixo de ${brl(w.maxCpcBrl)}${ctx.rules.country ? `, ${ctx.rules.country}` : ''}) e ROI ${pct(roi)} (acima do mínimo ${pct(site.min_roi_pct)}) desde ${c.first_date!.split('-').reverse().join('/')}: duplicar a campanha "${c.name}" só com este criativo ativo, com ${brl(after / 100)}/dia ${level === 'campaign' ? 'na campanha (CBO)' : 'no conjunto'}. A original segue como está.`,
      metrics: { from: c.first_date, to, adImpressions: x.impressions, adLinkClicks: x.clicks, adSpendBrl: x.spend, adCpcBrl: cpc, adRoiPct: roi, minRoiPct: site.min_roi_pct, rule: w, countries: ctx.rules.countries } }));
  }
  if (!out.length) return null;
  return out.includes('failed') ? 'failed' : out.includes('acted') ? 'acted' : 'suggested';
}

async function activeAds(c: Camp): Promise<Ad[]> {
  return q<Ad>(`
    SELECT a.id::text, a.external_id, a.name FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id
     WHERE g.campaign_id = $1 AND a.status = 'ACTIVE' ORDER BY a.id`, [c.id]);
}

/** Impressões, cliques no link e gasto na Meta de cada anúncio, na vida inteira (desde o primeiro dia com gasto). */
async function adLifetime(site: AgentSite, c: Camp, ads: Ad[]): Promise<Map<string, AdCost>> {
  const perAd = await aggregate({ from: c.first_date!, to: today(), domainIds: [site.domain_id], filter: null, groupBy: 'm.ad_id',
    where: `m.platform = 'meta' AND m.campaign_id = $5::bigint AND m.ad_id = ANY($6::bigint[])`, params: [c.id, ads.map((a) => a.id)] });
  return new Map(ads.map((a) => {
    const m = perAd.get(a.id);
    return [a.id, { impressions: m?.metaImpressions ?? 0, clicks: m?.metaLinkClicks ?? 0, spend: m?.metaSpend ?? 0 }];
  }));
}

/** 0.18.65 · Países e URL da campanha (tarefa do Gestor de mídia; a cópia de escala usa a da original) e as regras dela. */
interface CampCtx { rules: Rules; lpPath: string | null; /** ID Meta da original, quando a campanha é cópia de escala (0.18.76) */ copyOf: string | null }
async function campaignContext(site: AgentSite, p: OptimizerParams, c: Camp): Promise<CampCtx> {
  const origin = await one<{ ext: string }>(`
    SELECT meta_campaign_id AS ext FROM arb_optimizer_actions WHERE action IN ${COPY_ACTIONS_SQL} AND status = 'ok' AND budget_object_id = $1 ORDER BY created_at DESC LIMIT 1`, [c.external_id]);
  const t = await one<{ rc: unknown; pc: unknown; lp_path: string | null; lp_url: string | null }>(`
    SELECT result->'countries' AS rc, payload->'countries' AS pc, payload->>'lpPath' AS lp_path, payload->>'lpUrl' AS lp_url
      FROM arb_tasks WHERE site_id = $1 AND result->>'metaCampaignId' = ANY($2::text[])
     ORDER BY (result->>'metaCampaignId' = $3) DESC, id DESC LIMIT 1`, [site.id, [c.external_id, origin?.ext].filter(Boolean), c.external_id]);
  const list = (v: unknown) => (Array.isArray(v) && v.length ? v.map(String) : null);
  const countries = list(t?.rc) ?? list(t?.pc) ?? site.target_geos ?? [];
  let lpPath: string | null = t?.lp_path ? normPath(t.lp_path) : null;
  if (!lpPath && t?.lp_url) { try { lpPath = normPath(new URL(t.lp_url).pathname); } catch { /* URL inválida: sem drop-off */ } }
  const rules = rulesFor(p, countries);
  if (rules.problem) {
    await agentEvent(site.id, 'optimizer', 'warn', `Campanha "${c.name}": ${rules.problem}. Sem corte por custo e sem proteção do CPC barato nela (só a análise de ROI). Cadastre os valores do país no parâmetro countryRules da Skill Otimizador.`,
      { dedupeKey: `country-rules:${countries.join(',')}`, everyHours: 24 });
  }
  return { rules, lpPath, copyOf: origin?.ext ?? null };
}

/** 0.18.65 · Registra o primeiro momento em que o CPC (vida inteira) do anúncio ficou abaixo do valor do país. */
async function markCheapCpc(site: AgentSite, c: Camp, rules: Rules, ads: Ad[], life: Map<string, AdCost>): Promise<void> {
  const pr = rules.cpcProtect;
  if (!pr) return;
  for (const a of ads) {
    const cpc = cpcOf(life.get(a.id)!);
    if (cpc == null || cpc >= pr.maxCpcBrl) continue;
    const ins = await one<{ at: Date }>(`
      INSERT INTO arb_ad_cpc_marks (meta_ad_id, site_id, meta_campaign_id, country, threshold_brl, first_cpc_brl) VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT (meta_ad_id) DO NOTHING RETURNING first_below_at AS at`, [a.external_id, site.id, c.external_id, rules.country, pr.maxCpcBrl, cpc]);
    if (ins) {
      await agentEvent(site.id, 'optimizer', 'info', `CPC barato: "${a.name}" (campanha "${c.name}") com CPC ${brl(cpc)}, abaixo de ${brl(pr.maxCpcBrl)}${rules.country ? ` (${rules.country})` : ''}. Fica ativo por pelo menos ${pr.minDays} dia(s), mesmo com ROI abaixo do mínimo, enquanto o drop-off da URL não passar de ${pct(pr.maxDropOffPct)}.`,
        { data: { metaAdId: a.external_id, cpcBrl: cpc, ...pr } });
    }
  }
}

/** Conclusão do rewarded por caminho (Journey 360), por site e período, uma vez por execução do Otimizador. */
const dropOffCache = new Map<string, Promise<Map<string, number | null> | string>>();
async function completionByPath(site: AgentSite, from: string): Promise<Map<string, number | null> | string> {
  const start = from < addDays(today(), -89) ? addDays(today(), -89) : from;
  const key = `${site.id}:${start}`;
  if (!dropOffCache.has(key)) {
    dropOffCache.set(key, (async () => {
      try {
        const d = await one<{ pid: string | null }>(`SELECT publeno_domain_id::text AS pid FROM domains WHERE id = $1`, [site.domain_id]);
        const pid = await publenoDomainId({ hostname: site.hostname, publeno_domain_id: d?.pid ?? null });
        if (pid == null) return `o domínio ${site.hostname} não aparece na conta da Publeno`;
        const data = await journeyArticles(pid, start, today());
        return new Map(data.articles.map((x) => [normPath(x.path), x.rewarded_completion_pct ?? null]));
      } catch (e) { return `Journey 360 indisponível (${errText(e)})`; }
    })());
  }
  return dropOffCache.get(key)!;
}

/**
 * 0.18.65 · Anúncios ativos dentro da proteção do CPC barato (id → texto para o motivo): primeiro CPC abaixo do valor
 * há menos de minDays dias e drop-off da URL ≤ maxDropOffPct. Drop-off desconhecido não protege (com aviso).
 */
async function protectedAds(site: AgentSite, c: Camp, ctx: CampCtx, ads: Ad[], life: Map<string, AdCost>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const pr = ctx.rules.cpcProtect;
  if (!pr || !ads.length) return out;
  const marks = await q<{ meta_ad_id: string; first_below_at: Date; until: Date }>(`
    SELECT meta_ad_id, first_below_at, first_below_at + make_interval(days => $2) AS until FROM arb_ad_cpc_marks
     WHERE meta_ad_id = ANY($1::text[]) AND first_below_at + make_interval(days => $2) > now()`, [ads.map((a) => a.external_id), pr.minDays]);
  if (!marks.length) return out;
  const unknown = async (why: string) => {
    await agentEvent(site.id, 'optimizer', 'warn', `Campanha "${c.name}": ${marks.length} anúncio(s) com CPC abaixo de ${brl(pr.maxCpcBrl)}, mas sem o drop-off da URL (${why}); a proteção do CPC barato não vale sem ele e a análise de ROI segue normal.`,
      { dedupeKey: `cpc-protect-dropoff:${c.external_id}`, everyHours: 12 });
    return out;
  };
  if (!ctx.lpPath) return unknown('a campanha não tem LP conhecida pela Agência');
  const byPath = await completionByPath(site, c.first_date!);
  if (typeof byPath === 'string') return unknown(byPath);
  const done = byPath.get(ctx.lpPath);
  if (done == null) return unknown(`o Journey 360 não tem a conclusão do rewarded de ${ctx.lpPath}`);
  const dropOff = Math.max(0, 100 - done);
  if (dropOff > pr.maxDropOffPct) {
    await agentEvent(site.id, 'optimizer', 'info', `Campanha "${c.name}": ${marks.length} anúncio(s) com CPC abaixo de ${brl(pr.maxCpcBrl)} sem proteção, porque o drop-off de ${ctx.lpPath} está em ${pct(dropOff)} (acima de ${pct(pr.maxDropOffPct)}).`,
      { dedupeKey: `cpc-protect-high:${c.external_id}`, everyHours: 12 });
    return out;
  }
  const fmt = (d: Date) => `${ddmm(new Date(d).toLocaleDateString('sv-SE', { timeZone: TZ }))} ${new Date(d).toLocaleTimeString('pt-BR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}`;
  // 0.18.70: registra a aplicação da proteção (marcador "Mantido" na tela Meta Ads)
  await q(`UPDATE arb_ad_cpc_marks SET last_protected_at = now(), drop_off_pct = $2, min_days = $3 WHERE meta_ad_id = ANY($1::text[])`,
    [marks.map((m) => m.meta_ad_id), Math.round(dropOff * 10) / 10, pr.minDays]);
  for (const m of marks) {
    const a = ads.find((x) => x.external_id === m.meta_ad_id)!;
    const cpc = cpcOf(life.get(a.id)!);
    out.set(a.id, `"${a.name}" (CPC ${cpc == null ? '—' : brl(cpc)}, abaixo de ${brl(pr.maxCpcBrl)} desde ${fmt(m.first_below_at)}, protegido até ${fmt(m.until)}, drop-off ${pct(dropOff)})`);
  }
  return out;
}

/** Onde está o orçamento diário (exportada para o teste contra a Meta): na campanha (CBO) ou no único conjunto ativo (ABO). */
export async function currentBudget(token: string, campaignId: string): Promise<{ level: 'campaign' | 'adset'; objectId: string; name: string; minor: number } | { error: string }> {
  const camp = await graphGet<{ name?: string; daily_budget?: string; lifetime_budget?: string }>(token, campaignId, { fields: 'name,daily_budget,lifetime_budget' });
  if (camp.daily_budget && Number(camp.daily_budget) > 0) return { level: 'campaign', objectId: campaignId, name: camp.name ?? campaignId, minor: Number(camp.daily_budget) };
  if (camp.lifetime_budget && Number(camp.lifetime_budget) > 0) return { error: 'ela usa orçamento total (vitalício), e a escala só mexe em orçamento diário.' };
  // status próprio do conjunto (effective_status muda com a campanha pausada ou com edição em análise, IN_PROCESS)
  const sets = (await graphList<{ id: string; name: string; daily_budget?: string; status?: string }>(token, `${campaignId}/adsets`, { fields: 'id,name,daily_budget,status' }))
    .filter((s) => s.status === 'ACTIVE' && Number(s.daily_budget ?? 0) > 0);
  if (sets.length === 1) return { level: 'adset', objectId: sets[0].id, name: sets[0].name, minor: Number(sets[0].daily_budget) };
  return { error: sets.length ? `tem ${sets.length} conjuntos ativos com orçamento próprio; a escala automática só trata campanha com orçamento na campanha (CBO) ou com um único conjunto ativo.` : 'não achei orçamento diário ativo na campanha nem nos conjuntos.' };
}

/**
 * Duplica a campanha para escala (exportada para o teste contra a Meta) e devolve o ID da cópia.
 * A Meta recusa cópia síncrona com 3 objetos ou mais (campanha + conjunto + anúncio já são 3; erro #100/1885194), então a
 * cópia é montada nível a nível, um objeto por chamada: campanha (pausada) → cada conjunto ATIVO → cada anúncio ATIVO.
 * Criativos pausados da original não vão para a cópia. Com tudo montado, o orçamento novo vai para a cópia (campanha no
 * CBO, o único conjunto no ABO) e só então a cópia é ativada, se a original estiver ativa. Falha no caminho: a cópia
 * fica pausada e o erro sobe com o ID dela.
 */
export async function duplicateCampaign(token: string, campaignId: string, level: 'campaign' | 'adset', budgetMinor: number): Promise<string> {
  const orig = await graphGet<{ status?: string }>(token, campaignId, { fields: 'status' });
  const r = await graphPost<{ copied_campaign_id?: string }>(token, `${campaignId}/copies`, {
    deep_copy: false, status_option: 'PAUSED', rename_options: { rename_strategy: 'ONLY_TOP_LEVEL_RENAME', rename_suffix: ' · Escala' },
  });
  const copyId = r.copied_campaign_id;
  if (!copyId) throw new Error('a Meta não devolveu o ID da campanha copiada');
  const same = { status_option: 'INHERITED_FROM_SOURCE', rename_options: { rename_strategy: 'NO_RENAME' } };
  try {
    const sets = (await graphList<{ id: string; status?: string }>(token, `${campaignId}/adsets`, { fields: 'id,status' })).filter((x) => x.status === 'ACTIVE');
    if (!sets.length) throw new Error('a original não tem conjunto ativo para copiar');
    const newSets: string[] = [];
    for (const set of sets) {
      const ads = (await graphList<{ id: string; status?: string }>(token, `${set.id}/ads`, { fields: 'id,status' })).filter((x) => x.status === 'ACTIVE');
      if (!ads.length) continue;
      const s = await graphPost<{ copied_adset_id?: string }>(token, `${set.id}/copies`, { campaign_id: copyId, deep_copy: false, ...same });
      if (!s.copied_adset_id) throw new Error(`a Meta não devolveu o ID da cópia do conjunto ${set.id}`);
      newSets.push(s.copied_adset_id);
      for (const ad of ads) await graphPost(token, `${ad.id}/copies`, { adset_id: s.copied_adset_id, ...same });
    }
    if (!newSets.length) throw new Error('a original não tem anúncio ativo para copiar');
    if (level === 'campaign') await graphPost(token, copyId, { daily_budget: budgetMinor });
    else {
      if (newSets.length !== 1) throw new Error(`a cópia ficou com ${newSets.length} conjuntos ativos (esperado 1 com orçamento no conjunto)`);
      await graphPost(token, newSets[0], { daily_budget: budgetMinor });
    }
    if (orig.status === 'ACTIVE') await graphPost(token, copyId, { status: 'ACTIVE' });
  } catch (e) {
    await graphPost(token, copyId, { status: 'PAUSED' }).catch(() => {});
    throw new Error(`cópia ${copyId} criada, mas não foi concluída (${errText(e)}); a cópia foi pausada e conta no limite de cópias`);
  }
  return copyId;
}

/** 0.18.76 · Onde está o orçamento diário que paga o anúncio: na campanha (CBO) ou no conjunto dele (ABO). */
export async function adBudget(token: string, campaignId: string, adId: string): Promise<{ level: 'campaign' | 'adset'; adsetId: string; minor: number } | { error: string }> {
  const ad = await graphGet<{ adset_id?: string }>(token, adId, { fields: 'adset_id' });
  if (!ad.adset_id) return { error: 'a Meta não devolveu o conjunto do anúncio.' };
  const camp = await graphGet<{ daily_budget?: string; lifetime_budget?: string }>(token, campaignId, { fields: 'daily_budget,lifetime_budget' });
  if (Number(camp.daily_budget ?? 0) > 0) return { level: 'campaign', adsetId: ad.adset_id, minor: Number(camp.daily_budget) };
  if (Number(camp.lifetime_budget ?? 0) > 0) return { error: 'a campanha usa orçamento total (vitalício), e a escala só trata orçamento diário.' };
  const set = await graphGet<{ daily_budget?: string }>(token, ad.adset_id, { fields: 'daily_budget' });
  if (Number(set.daily_budget ?? 0) > 0) return { level: 'adset', adsetId: ad.adset_id, minor: Number(set.daily_budget) };
  return { error: 'não achei orçamento diário na campanha nem no conjunto do anúncio.' };
}

/**
 * 0.18.76 · Cópia da campanha só com o criativo vencedor (exportada para o teste contra a Meta); devolve o ID da cópia.
 * Monta nível a nível, como duplicateCampaign: campanha (pausada) → só o conjunto do anúncio → só o anúncio, os dois
 * ativos. Com budgetMinor, o orçamento novo vai para a campanha (CBO) ou para o conjunto copiado (ABO); sem ele, a cópia
 * fica com o orçamento da original. A cópia só é ativada no fim, se a original estiver ativa. Falha no caminho: a cópia
 * fica pausada e o erro sobe com o ID dela.
 */
export async function duplicateAdCampaign(token: string, campaignId: string, adsetId: string, adId: string, level: 'campaign' | 'adset', budgetMinor: number | null): Promise<string> {
  const orig = await graphGet<{ status?: string }>(token, campaignId, { fields: 'status' });
  const r = await graphPost<{ copied_campaign_id?: string }>(token, `${campaignId}/copies`, {
    deep_copy: false, status_option: 'PAUSED', rename_options: { rename_strategy: 'ONLY_TOP_LEVEL_RENAME', rename_suffix: ' · Escala criativo' },
  });
  const copyId = r.copied_campaign_id;
  if (!copyId) throw new Error('a Meta não devolveu o ID da campanha copiada');
  const active = { status_option: 'ACTIVE', rename_options: { rename_strategy: 'NO_RENAME' } };
  try {
    const s = await graphPost<{ copied_adset_id?: string }>(token, `${adsetId}/copies`, { campaign_id: copyId, deep_copy: false, ...active });
    if (!s.copied_adset_id) throw new Error(`a Meta não devolveu o ID da cópia do conjunto ${adsetId}`);
    await graphPost(token, `${adId}/copies`, { adset_id: s.copied_adset_id, ...active });
    if (budgetMinor != null) await graphPost(token, level === 'campaign' ? copyId : s.copied_adset_id, { daily_budget: budgetMinor });
    if (orig.status === 'ACTIVE') await graphPost(token, copyId, { status: 'ACTIVE' });
  } catch (e) {
    await graphPost(token, copyId, { status: 'PAUSED' }).catch(() => {});
    throw new Error(`cópia ${copyId} criada, mas não foi concluída (${errText(e)}); a cópia foi pausada e conta como a cópia deste criativo`);
  }
  return copyId;
}

interface ActInput {
  campaign: Camp; ad: Ad | null; action: Action; objectId: string; body: Record<string, unknown>; reason: string; metrics: Record<string, unknown>;
  budget?: { level: 'campaign' | 'adset'; objectId: string; beforeMinor: number; afterMinor: number };
  /** Execução própria (ex.: duplicar); devolve o ID do objeto criado, guardado em budget_object_id. */
  exec?: () => Promise<string>;
}

const ACTION_TEXT: Record<Action, [done: string, verb: string]> = {
  pause_ad: ['Anúncio pausado', 'pausar o anúncio'],
  end_campaign: ['Campanha encerrada', 'encerrar a campanha'],
  scale_up: ['Orçamento aumentado', 'aumentar o orçamento'],
  scale_revert: ['Orçamento de volta ao patamar anterior', 'voltar o orçamento'],
  scale_pause: ['Escala pausada', 'pausar o que foi escalado'],
  scale_duplicate: ['Campanha duplicada para escala', 'duplicar a campanha'],
  scale_winner: ['Criativo vencedor duplicado para escala', 'duplicar a campanha com o criativo vencedor'],
  roi_scale: ['Orçamento aumentado pelo ROI', 'aumentar o orçamento'],
  roi_split: ['Criativos do conjunto duplicados para escala', 'duplicar a campanha com os criativos do conjunto'],
  roi_best_url: ['Campanha duplicada com a melhor URL do site', 'duplicar a campanha com a melhor URL'],
};

async function act(site: AgentSite, p: OptimizerParams, token: string, x: ActInput): Promise<'acted' | 'suggested' | 'failed'> {
  const record = (status: 'ok' | 'failed' | 'suggested', error: string | null) => q(`
    INSERT INTO arb_optimizer_actions (site_id, campaign_id, ad_id, meta_campaign_id, meta_ad_id, action, mode, status, reason, metrics, error,
                                       budget_level, budget_object_id, budget_before_minor, budget_after_minor)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [site.id, x.campaign.id, x.ad?.id ?? null, x.campaign.external_id, x.ad?.external_id ?? null, x.action, p.mode, status, x.reason, JSON.stringify(x.metrics), error,
      x.budget?.level ?? null, x.budget?.objectId || null, x.budget?.beforeMinor ?? null, x.budget?.afterMinor ?? null]);
  const [done, verb] = ACTION_TEXT[x.action];

  if (p.mode === 'suggest') {
    await record('suggested', null);
    await agentEvent(site.id, 'optimizer', 'info', `Sugestão (modo suggest, nada foi alterado na Meta): ${x.reason}`, { data: x.metrics });
    return 'suggested';
  }
  try {
    if (x.exec) { const created = await x.exec(); if (x.budget) x.budget.objectId = created; }
    else await graphPost(token, x.objectId, x.body);
  } catch (e) {
    const msg = errText(e);
    await record('failed', msg);
    await notify(site.id, 'optimizer', 'warn', `Otimizador não conseguiu ${verb}: ${site.hostname}`, `${msg}. Decisão: ${x.reason}`, { dedupeKey: `fail:${x.objectId}:${x.action}`, everyHours: 24 }).catch(() => {});
    await agentEvent(site.id, 'optimizer', 'error', `Não consegui ${verb} na Meta (${msg}). Decisão: ${x.reason}`, { dedupeKey: `fail:${x.objectId}:${x.action}`, everyHours: 6, data: x.metrics });
    return 'failed';
  }
  // reflete já no Pluto (a próxima sincronização confirma) para a próxima execução não contar o objeto como ativo
  if (x.action === 'pause_ad' && x.ad) await q(`UPDATE ads SET status = 'PAUSED' WHERE id = $1`, [x.ad.id]);
  if (x.action === 'end_campaign' || (x.action === 'scale_pause' && x.budget?.level === 'campaign')) await q(`UPDATE campaigns SET status = 'PAUSED', updated_at = now() WHERE id = $1`, [x.campaign.id]);
  if (x.action === 'scale_pause' && x.budget?.level === 'adset') {
    await q(`UPDATE ads SET status = 'ADSET_PAUSED' WHERE ad_group_id IN (SELECT id FROM ad_groups WHERE campaign_id = $1 AND external_id = $2) AND status = 'ACTIVE'`, [x.campaign.id, x.objectId]);
  }
  await record('ok', null);
  if (x.action !== 'pause_ad') await notify(site.id, 'optimizer', 'info', `${done}: ${site.hostname}`, x.reason).catch(() => {});
  const extra = ['scale_duplicate', 'scale_winner', 'roi_split', 'roi_best_url'].includes(x.action) && x.budget?.objectId ? ` Cópia criada: campanha ${x.budget.objectId}.` : '';
  await agentEvent(site.id, 'optimizer', 'action', `${done}: ${x.reason}${extra}`, { data: x.metrics });
  return 'acted';
}

/* ───────────────────────── 0.18.88 · estratégia "roi-trend": evolução do ROI dos conjuntos ───────────────────────── */

/** Tendência do ROI (D-3 → hoje): inclinação da reta (mínimos quadrados) dos dias com ROI, o último valor e o anterior. */
export function roiTrend(series: (number | null)[], minDays: number): { points: number; slope: number | null; latest: number | null; prev: number | null } {
  const pts = series.map((v, i) => [i, v] as const).filter((x): x is readonly [number, number] => x[1] != null);
  const latest = pts.at(-1)?.[1] ?? null, prev = pts.at(-2)?.[1] ?? null;
  if (pts.length < Math.max(2, minDays)) return { points: pts.length, slope: null, latest, prev };
  const mx = pts.reduce((a, [x]) => a + x, 0) / pts.length, my = pts.reduce((a, [, y]) => a + y, 0) / pts.length;
  const den = pts.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  return { points: pts.length, slope: den ? pts.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / den : 0, latest, prev };
}

/** URL do site com o maior eCPM no GAM entre as com mais de minImpressions impressões nos últimos `days` dias. */
export async function bestSiteUrl(site: AgentSite, days: number, minImpressions: number): Promise<{ url: string; path: string; ecpm: number; impressions: number } | null> {
  const to = today(), from = addDays(to, -(days - 1));
  const by = await aggregate({ from, to, domainIds: [site.domain_id], filter: null, groupBy: `COALESCE(u.path, '')`, joins: 'LEFT JOIN urls u ON u.id = m.url_id' });
  const best = [...by].filter(([path, m]) => path && path.startsWith('/') && m.impressions > minImpressions && m.ecpm != null)
    .sort((a, b) => b[1].ecpm! - a[1].ecpm!)[0];
  return best ? { url: `https://${site.hostname}${best[0]}`, path: best[0], ecpm: best[1].ecpm!, impressions: best[1].impressions } : null;
}

const fmtRoi = (s: (number | null)[]) => s.map((v) => pct(v)).join(' → ');
/** ação feita, sugerida ou com a cópia criada (mesmo que incompleta): não repete */
const ROI_DONE_SQL = `(status IN ('ok', 'suggested') OR (status = 'failed' AND error LIKE 'cópia % criada%'))`;

/**
 * Estratégia "roi-trend" (Skill Otimizador): decide pela evolução do ROI% de cada conjunto em D-3, D-2, D-1 e hoje
 * (os números da tela Meta Ads), sem os cortes por custo/CPC.
 *  1. Campanha original com ROI dos 4 dias acima de duplicateRoiPct (padrão 40%): cópia exatamente como está, com a URL
 *     de destino trocada pela melhor URL do site (bestSiteUrl). Uma vez por campanha.
 *  2. Conjunto com tendência de crescimento e ROI ainda negativo: mantido.
 *  3. Conjunto com tendência de crescimento e ROI positivo: começa a escala. Com mais de 1 criativo ativo (campanha
 *     original), o melhor criativo vai para uma cópia da campanha só com ele e os demais para outra cópia; senão,
 *     +scalePct% no orçamento (conjunto no ABO, campanha no CBO).
 *  4. Conjunto em escala: no dia seguinte, ROI de hoje ≥ ROI anterior − tolerancePts (e positivo) → mais scalePct% sobre o
 *     orçamento atual; ROI caiu → mantém. No máximo um aumento por dia em cada orçamento.
 * A original é sempre mantida; cópias não geram cópias (só escalam pelo orçamento).
 */
async function optimizeCampaignRoi(site: AgentSite, p: OptimizerParams, account: Account, token: string, c: Camp): Promise<Outcome> {
  const cfg: RoiTrendParams = { ...ROI_TREND_DEFAULT, ...p.roiTrend };
  const ctx = await campaignContext(site, p, c);
  const day = today(), d3 = addDays(day, -3);
  const groups = await q<{ id: string; external_id: string; name: string }>(`
    SELECT DISTINCT g.id::text, g.external_id, g.name FROM ad_groups g JOIN ads a ON a.ad_group_id = g.id
     WHERE g.campaign_id = $1 AND a.status = 'ACTIVE' ORDER BY g.id::text`, [c.id]);
  if (!groups.length) return 'waiting';
  const base = { domainIds: [site.domain_id], filter: null, where: 'm.campaign_id = $5::bigint', params: [c.id] };
  const rd = await roiDays({ ...base, key: 'm.ad_group_id', today: day, d3 });
  const camp4 = (await aggregate({ ...base, from: d3, to: day })).get('');
  const held = !!holdText(site.risk_holds);
  if (account.currency !== 'BRL') {
    await agentEvent(site.id, 'optimizer', 'warn', `Otimização por ROI parada: a conta ${account.name} está em ${account.currency} e os orçamentos da Skill são em R$.`, { dedupeKey: 'roi-currency', everyHours: 24 });
    return 'ok';
  }

  // 1 · ROI da campanha acima de duplicateRoiPct: cópia com a melhor URL do site (só originais, uma vez)
  if (cfg.duplicateRoiPct != null && !ctx.copyOf && !held && camp4?.roi != null && camp4.roi > cfg.duplicateRoiPct) {
    const done = await one(`SELECT 1 FROM arb_optimizer_actions WHERE meta_campaign_id = $1 AND action = 'roi_best_url' AND ${ROI_DONE_SQL} LIMIT 1`, [c.external_id]);
    if (!done) {
      const best = await bestSiteUrl(site, cfg.bestUrlDays, cfg.bestUrlMinImpressions);
      if (!best) {
        await agentEvent(site.id, 'optimizer', 'warn', `Campanha "${c.name}" com ROI ${pct(camp4.roi)} nos 4 dias (acima de ${pct(cfg.duplicateRoiPct)}), mas nenhuma URL de ${site.hostname} passou de ${cfg.bestUrlMinImpressions} impressões no GAM nos últimos ${cfg.bestUrlDays} dias: a cópia com a melhor URL espera.`,
          { dedupeKey: `roi-best-url:${c.external_id}`, everyHours: 24 });
      } else {
        return act(site, p, token, { campaign: c, ad: null, action: 'roi_best_url', objectId: c.external_id, body: {},
          budget: { level: 'campaign', objectId: '', beforeMinor: 0, afterMinor: 0 },
          exec: () => copyCampaignWithUrl(token, c.external_id, best.url),
          reason: `ROI da campanha "${c.name}" em ${pct(camp4.roi)} de ${ddmm(d3)} a ${ddmm(day)} (acima de ${pct(cfg.duplicateRoiPct)}): duplicar a campanha exatamente como está, com a URL de destino trocada pela melhor URL do site, ${best.url} (eCPM US$ ${best.ecpm.toFixed(2)} com ${best.impressions.toLocaleString('pt-BR')} impressões no GAM em ${cfg.bestUrlDays} dias). A original segue como está.`,
          metrics: { from: d3, to: day, campaignRoiPct: camp4.roi, spendBrl: camp4.spend, bestUrl: best } });
      }
    }
  }

  // 2–4 · conjuntos
  let cbo: { minor: number } | null = null;
  try {
    const cg = await graphGet<{ daily_budget?: string }>(token, c.external_id, { fields: 'daily_budget' });
    if (Number(cg.daily_budget ?? 0) > 0) cbo = { minor: Number(cg.daily_budget) };
  } catch (e) {
    await agentEvent(site.id, 'optimizer', 'warn', `Campanha "${c.name}": não consegui ler o orçamento na Meta (${errText(e)}).`, { dedupeKey: `roi-budget:${c.external_id}`, everyHours: 24 });
    return 'failed';
  }
  const notes: string[] = [];
  const toScale: { g: (typeof groups)[number]; why: string; series: (number | null)[] }[] = [];
  for (const g of groups) {
    const r = rd(g.id);
    const series = [r.d3, r.d2, r.d1, r.today];
    const t = roiTrend(series, cfg.minDays);
    if (t.slope == null) { notes.push(`"${g.name}": ${t.points} dia(s) com ROI, esperando ${cfg.minDays}`); continue; }
    const started = await one<{ split: boolean }>(`
      SELECT bool_or(action = 'roi_split') AS split FROM arb_optimizer_actions
       WHERE meta_campaign_id = $1 AND action IN ('roi_scale', 'roi_split') AND ${ROI_DONE_SQL} AND metrics->'adsetIds' ? $2 HAVING count(*) > 0`, [c.external_id, g.external_id]);
    if (started?.split) continue;   // criativos já divididos em cópias: a original fica como está
    if (started) {
      if (t.latest! > 0 && t.prev != null && t.latest! >= t.prev - cfg.tolerancePts) toScale.push({ g, series, why: `ROI ${t.latest! >= t.prev ? 'subindo' : 'no mesmo patamar'} (${fmtRoi(series)})` });
      else notes.push(`"${g.name}": ROI caiu (${fmtRoi(series)}), orçamento mantido`);
      continue;
    }
    if (t.slope <= 0) continue;
    if (t.latest! <= 0) { notes.push(`"${g.name}": ROI crescendo e ainda negativo (${fmtRoi(series)}), mantido como está`); continue; }
    // começa a escala: com mais de 1 criativo ativo na campanha original, divide os criativos em cópias
    const ads = await q<{ id: string; external_id: string; name: string }>(`SELECT a.id::text, a.external_id, a.name FROM ads a WHERE a.ad_group_id = $1 AND a.status = 'ACTIVE' ORDER BY a.id`, [g.id]);
    if (ads.length > 1 && !ctx.copyOf) {
      if (held) { notes.push(`"${g.name}": pronto para escalar, mas o site está travado pelo Guardião de risco`); continue; }
      const perAd = await aggregate({ ...base, from: d3, to: day, groupBy: 'm.ad_id', where: 'm.campaign_id = $5::bigint AND m.ad_id = ANY($6::bigint[])', params: [c.id, ads.map((a) => a.id)] });
      const ranked = ads.map((a) => ({ a, roi: perAd.get(a.id)?.roi ?? null, spend: perAd.get(a.id)?.spend ?? 0 }))
        .sort((x, y) => (y.roi ?? -Infinity) - (x.roi ?? -Infinity) || y.spend - x.spend);
      const best = ranked[0], rest = ranked.slice(1);
      const metrics = { from: d3, to: day, adsetId: g.external_id, adsetIds: [g.external_id], series, adRoi: ranked.map((x) => ({ ad: x.a.external_id, roi: x.roi, spend: x.spend })) };
      const o1 = await act(site, p, token, { campaign: c, ad: best.a, action: 'roi_split', objectId: c.external_id, body: {},
        budget: { level: cbo ? 'campaign' : 'adset', objectId: '', beforeMinor: 0, afterMinor: 0 },
        exec: () => copyCampaignAds(token, c.external_id, g.external_id, [best.a.external_id], ' · Escala melhor criativo'),
        reason: `Conjunto "${g.name}" (campanha "${c.name}") com ROI crescendo e positivo (${fmtRoi(series)}) e ${ads.length} criativos ativos: o de melhor desempenho, "${best.a.name}" (ROI ${pct(best.roi)} nos 4 dias), vai para uma cópia da campanha só com ele. A original segue como está.`,
        metrics: { ...metrics, adIds: [best.a.external_id] } });
      const o2 = await act(site, p, token, { campaign: c, ad: null, action: 'roi_split', objectId: c.external_id, body: {},
        budget: { level: cbo ? 'campaign' : 'adset', objectId: '', beforeMinor: 0, afterMinor: 0 },
        exec: () => copyCampaignAds(token, c.external_id, g.external_id, rest.map((x) => x.a.external_id), ' · Escala demais criativos'),
        reason: `Conjunto "${g.name}" (campanha "${c.name}") com ROI crescendo e positivo (${fmtRoi(series)}): os outros ${rest.length} criativo(s) (${rest.map((x) => `"${x.a.name}"`).join(', ')}) vão para outra cópia da campanha só com eles. A original segue como está.`,
        metrics: { ...metrics, adIds: rest.map((x) => x.a.external_id) } });
      return [o1, o2].includes('failed') ? 'failed' : [o1, o2].includes('acted') ? 'acted' : 'suggested';
    }
    toScale.push({ g, series, why: `ROI crescendo e positivo (${fmtRoi(series)})` });
  }

  if (notes.length) await dailyNote(site, `roi-hold:${c.external_id}`, `Campanha "${c.name}" (otimização por ROI): ${notes.join('; ')}.`);
  if (!toScale.length) return 'ok';
  if (held) { await dailyNote(site, `roi-held:${c.external_id}`, `Campanha "${c.name}": ${toScale.length} conjunto(s) prontos para escalar, mas o site está travado pelo Guardião de risco.`); return 'ok'; }

  // +scalePct% no orçamento: a campanha (CBO, um aumento por dia mesmo com vários conjuntos) ou cada conjunto (ABO)
  const maxMinor = Math.round((cfg.maxBudgetBrl ?? site.test_budget_brl * 10) * 100);
  const targets = cbo ? [{ level: 'campaign' as const, objectId: c.external_id, name: `a campanha "${c.name}" (CBO)`, minor: cbo.minor, items: toScale }]
    : await Promise.all(toScale.map(async (x) => {
      const set = await graphGet<{ daily_budget?: string }>(token, x.g.external_id, { fields: 'daily_budget' }).catch(() => ({ daily_budget: undefined }));
      return { level: 'adset' as const, objectId: x.g.external_id, name: `o conjunto "${x.g.name}"`, minor: Number(set.daily_budget ?? 0), items: [x] };
    }));
  const out: Outcome[] = [];
  for (const tg of targets) {
    if (!(tg.minor > 0)) { await dailyNote(site, `roi-nobudget:${tg.objectId}`, `Escala por ROI: não achei orçamento diário em ${tg.name}.`); continue; }
    const today0 = await one(`SELECT 1 FROM arb_optimizer_actions WHERE action = 'roi_scale' AND budget_object_id = $1 AND status IN ('ok', 'suggested')
        AND (created_at AT TIME ZONE '${TZ}')::date = $2::date LIMIT 1`, [tg.objectId, day]);
    if (today0) continue;   // um aumento por dia
    if (tg.minor >= maxMinor) { await dailyNote(site, `roi-cap:${tg.objectId}`, `Escala por ROI: ${tg.name} já está no teto (${brl(maxMinor / 100)}/dia).`); continue; }
    const next = Math.min(Math.round(tg.minor * (1 + cfg.scalePct / 100)), maxMinor);
    out.push(await act(site, p, token, { campaign: c, ad: null, action: 'roi_scale', objectId: tg.objectId, body: { daily_budget: next },
      budget: { level: tg.level, objectId: tg.objectId, beforeMinor: tg.minor, afterMinor: next },
      reason: `${tg.items.map((x) => `"${x.g.name}": ${x.why}`).join('; ')}: orçamento d${tg.name.slice(1)} sobe ${cfg.scalePct}%, de ${brl(tg.minor / 100)} para ${brl(next / 100)}/dia.`,
      metrics: { from: d3, to: day, adsetIds: tg.items.map((x) => x.g.external_id), series: Object.fromEntries(tg.items.map((x) => [x.g.external_id, x.series])), scalePct: cfg.scalePct } }));
  }
  if (!out.length) return 'ok';
  return out.includes('failed') ? 'failed' : out.includes('acted') ? 'acted' : 'suggested';
}

/** Aviso informativo no máximo uma vez a cada 20 h por chave (os números mudam a cada hora). */
async function dailyNote(site: AgentSite, key: string, message: string) {
  const seen = await one(`SELECT 1 FROM arb_agent_events WHERE site_id = $1 AND dedupe_key = $2 AND created_at > now() - interval '20 hours' LIMIT 1`, [site.id, key]);
  if (!seen) await agentEvent(site.id, 'optimizer', 'info', message, { dedupeKey: key });
}

/**
 * 0.18.88 · Cópia da campanha só com os anúncios escolhidos de um conjunto (ativos), com o orçamento da original; devolve
 * o ID da cópia. Monta nível a nível (a Meta recusa cópia síncrona com 3 objetos ou mais) e só ativa no fim, se a
 * original estiver ativa. Falha no caminho: a cópia fica pausada e o erro sobe com o ID dela.
 */
export async function copyCampaignAds(token: string, campaignId: string, adsetId: string, adIds: string[], suffix: string): Promise<string> {
  const orig = await graphGet<{ status?: string }>(token, campaignId, { fields: 'status' });
  const r = await graphPost<{ copied_campaign_id?: string }>(token, `${campaignId}/copies`, {
    deep_copy: false, status_option: 'PAUSED', rename_options: { rename_strategy: 'ONLY_TOP_LEVEL_RENAME', rename_suffix: suffix },
  });
  const copyId = r.copied_campaign_id;
  if (!copyId) throw new Error('a Meta não devolveu o ID da campanha copiada');
  const active = { status_option: 'ACTIVE', rename_options: { rename_strategy: 'NO_RENAME' } };
  try {
    const s = await graphPost<{ copied_adset_id?: string }>(token, `${adsetId}/copies`, { campaign_id: copyId, deep_copy: false, ...active });
    if (!s.copied_adset_id) throw new Error(`a Meta não devolveu o ID da cópia do conjunto ${adsetId}`);
    for (const ad of adIds) await graphPost(token, `${ad}/copies`, { adset_id: s.copied_adset_id, ...active });
    if (orig.status === 'ACTIVE') await graphPost(token, copyId, { status: 'ACTIVE' });
  } catch (e) {
    await graphPost(token, copyId, { status: 'PAUSED' }).catch(() => {});
    throw new Error(`cópia ${copyId} criada, mas não foi concluída (${errText(e)}); a cópia foi pausada e conta como feita`);
  }
  return copyId;
}

/**
 * 0.18.88 · Cópia da campanha exatamente como está (conjuntos e anúncios ativos e pausados, com o mesmo status), com a
 * URL de destino dos anúncios trocada por `url`: cada anúncio copiado ganha um criativo novo igual ao dele, com o link
 * novo (a Meta não edita criativo). Devolve o ID da cópia; falha no caminho deixa a cópia pausada.
 */
export async function copyCampaignWithUrl(token: string, campaignId: string, url: string): Promise<string> {
  const orig = await graphGet<{ status?: string; account_id?: string }>(token, campaignId, { fields: 'status,account_id' });
  if (!orig.account_id) throw new Error('a Meta não devolveu a conta de anúncio da campanha');
  const r = await graphPost<{ copied_campaign_id?: string }>(token, `${campaignId}/copies`, {
    deep_copy: false, status_option: 'PAUSED', rename_options: { rename_strategy: 'ONLY_TOP_LEVEL_RENAME', rename_suffix: ' · Melhor URL' },
  });
  const copyId = r.copied_campaign_id;
  if (!copyId) throw new Error('a Meta não devolveu o ID da campanha copiada');
  const same = { status_option: 'INHERITED_FROM_SOURCE', rename_options: { rename_strategy: 'NO_RENAME' } };
  type Spec = { page_id?: string; link_data?: Record<string, unknown> & { call_to_action?: { type?: string; value?: Record<string, unknown> } } };
  try {
    const sets = (await graphList<{ id: string; status?: string }>(token, `${campaignId}/adsets`, { fields: 'id,status' })).filter((x) => x.status === 'ACTIVE' || x.status === 'PAUSED');
    if (!sets.length) throw new Error('a original não tem conjunto para copiar');
    for (const set of sets) {
      const s = await graphPost<{ copied_adset_id?: string }>(token, `${set.id}/copies`, { campaign_id: copyId, deep_copy: false, ...same });
      if (!s.copied_adset_id) throw new Error(`a Meta não devolveu o ID da cópia do conjunto ${set.id}`);
      const ads = (await graphList<{ id: string; status?: string }>(token, `${set.id}/ads`, { fields: 'id,status' })).filter((x) => x.status === 'ACTIVE' || x.status === 'PAUSED');
      for (const ad of ads) {
        const cp = await graphPost<{ copied_ad_id?: string }>(token, `${ad.id}/copies`, { adset_id: s.copied_adset_id, ...same });
        if (!cp.copied_ad_id) throw new Error(`a Meta não devolveu o ID da cópia do anúncio ${ad.id}`);
        const cr = await graphGet<{ creative?: { name?: string; object_story_spec?: Spec; url_tags?: string } }>(token, ad.id, { fields: 'creative{name,object_story_spec,url_tags}' });
        const spec = cr.creative?.object_story_spec;
        if (!spec?.link_data) throw new Error(`o criativo do anúncio ${ad.id} não é de link (object_story_spec.link_data): troque a URL à mão`);
        const cta = spec.link_data.call_to_action;
        const linkData = { ...spec.link_data, link: url, ...(cta ? { call_to_action: { ...cta, value: { ...(cta.value ?? {}), link: url } } } : {}) };
        const nc = await graphPost<{ id: string }>(token, `act_${orig.account_id}/adcreatives`, {
          name: `${cr.creative?.name ?? ad.id} · Melhor URL`.slice(0, 100), object_story_spec: { ...spec, link_data: linkData }, ...(cr.creative?.url_tags ? { url_tags: cr.creative.url_tags } : {}),
        });
        await graphPost(token, cp.copied_ad_id, { creative: { creative_id: nc.id } });
      }
    }
    if (orig.status === 'ACTIVE') await graphPost(token, copyId, { status: 'ACTIVE' });
  } catch (e) {
    await graphPost(token, copyId, { status: 'PAUSED' }).catch(() => {});
    throw new Error(`cópia ${copyId} criada, mas não foi concluída (${errText(e)}); a cópia foi pausada e conta como feita`);
  }
  return copyId;
}
