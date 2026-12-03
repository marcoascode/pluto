/**
 * 0.18.44 · Agência Autônoma — Guardião de risco (job agency.risk-guardian, a cada 30 min).
 *
 * Para cada site em operação, confere e trava o site quando preciso (risk_holds). Com trava: o Orquestrador não abre
 * teste, o Gestor de mídia não gera nem publica e o Otimizador não escala; os cortes do Otimizador continuam.
 *  1. Conta de anúncio (Meta): desativada, pagamento pendente, em análise de risco ou encerrando → trava "conta".
 *     Sai sozinha quando a conta volta ao normal.
 *  2. Anúncios reprovados ou com problema nas campanhas do site → aviso crítico com o motivo dado pela Meta.
 *  3. Teto de gasto diário do site (maxDailySpendBrlPerSite, desligado por padrão), pelo gasto de hoje na Meta (fuso da
 *     conta) → trava "gasto" até o dia seguinte; com onSpendCap "pause", pausa também as campanhas ativas do site.
 *  4. Sinais do GAM, do dia anterior contra a média dos 7 dias antes dele: eCPM caiu ecpmDropPct % ou mais, ou o CTR
 *     dos anúncios do site subiu ctrSpikeFactor× (cliques anormais = possível tráfego inválido) → trava "GAM", que só
 *     sai quando um SuperAdmin libera na tela do site.
 */
import { one, q } from '../db.js';
import { decrypt } from '../lib/crypto.js';
import { addDays, today } from '../lib/dates.js';
import { graphGet, graphList, graphPost, toHttpError } from './metaGraph.js';
import { activeSites, agentEvent, brl, holdText, notify, skillParams, type AgentSite, type RiskHolds } from './agencyAgents.js';
import type { JobResult } from './sync/index.js';

export interface RiskParams { maxDailySpendBrlPerSite?: number | null; onSpendCap: 'hold' | 'pause'; ecpmDropPct: number; ctrSpikeFactor: number; minImpressions: number }
const DEFAULTS: RiskParams = { maxDailySpendBrlPerSite: null, onSpendCap: 'hold', ecpmDropPct: 40, ctrSpikeFactor: 3, minImpressions: 5000 };

/** account_status da Meta → o que significa e se trava (9 = período de carência: só avisa). */
const ACCOUNT_STATUS: Record<number, [label: string, hold: boolean]> = {
  1: ['ativa', false], 2: ['desativada', true], 3: ['com pagamento pendente', true], 7: ['em análise de risco', true], 8: ['aguardando acerto de pagamento', true],
  9: ['em período de carência', false], 100: ['em encerramento', true], 101: ['encerrada', true],
};

export async function runAgencyRiskGuardian(): Promise<JobResult> {
  const sites = (await activeSites()).filter((s) => s.meta_token_enc && s.meta_ad_account_id);
  if (!sites.length) return { status: 'skipped', message: 'nenhum site da Agência em operação com conta de anúncio' };
  const { params, version, invalid } = await skillParams<RiskParams>('risk-guardian');
  if (invalid.length) await agentEvent(null, 'risk-guardian', 'warn', `Parâmetros da Skill Guardião de risco (v${version}) inválidos, usando os padrões: ${invalid.join('; ')}`, { dedupeKey: 'params', everyHours: 24 });
  const p: RiskParams = { ...DEFAULTS, ...params };
  const notes: string[] = [];
  let failed = 0;
  for (const site of sites) {
    try { notes.push(`${site.hostname}: ${await guardSite(site, p)}`); } catch (e) {
      failed++;
      const msg = toHttpError(e).message === 'Falha ao consultar a Meta.' ? (e as Error).message : toHttpError(e).message;
      notes.push(`${site.hostname}: erro (${msg})`);
      await agentEvent(site.id, 'risk-guardian', 'error', `Falha ao conferir o site: ${msg}`, { dedupeKey: 'crash', everyHours: 6 }).catch(() => {});
      await notify(site.id, 'risk-guardian', 'warn', `Guardião de risco sem conseguir conferir ${site.hostname}`, msg, { dedupeKey: 'crash', everyHours: 12 }).catch(() => {});
    }
  }
  return { status: failed === sites.length ? 'failed' : 'success', message: notes.join(' · ').slice(0, 500) };
}

/** Data de hoje no fuso IANA. */
const dayIn = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

async function guardSite(site: AgentSite, p: RiskParams): Promise<string> {
  const token = decrypt(site.meta_token_enc!);
  const act = `act_${site.meta_ad_account_id}`;
  const before = JSON.stringify(site.risk_holds ?? {});
  const holds: RiskHolds = { ...(site.risk_holds ?? {}) };
  const now = new Date().toISOString();
  const notes: string[] = [];

  /* 1 · conta de anúncio */
  const acc = await graphGet<{ name?: string; account_status?: number; disable_reason?: number; currency?: string; timezone_name?: string }>(token, act,
    { fields: 'name,account_status,disable_reason,currency,timezone_name' });
  const st = acc.account_status ?? 1;
  const [label, blocks] = ACCOUNT_STATUS[st] ?? [`com status ${st}`, true];
  if (blocks) {
    const reason = `conta ${acc.name ?? act} ${label}${acc.disable_reason ? ` (motivo ${acc.disable_reason} na Meta)` : ''}`;
    if (!holds.account || holds.account.reason !== reason) {
      holds.account = { reason, at: now };
      await notify(site.id, 'risk-guardian', 'critical', `Conta de anúncio ${label}: ${site.hostname} travado`,
        `A conta ${acc.name ?? act} está ${label} na Meta. Nenhum teste novo, publicação ou escala até ela voltar ao normal. Contestação é feita por uma pessoa, no Gerenciador de Negócios.`,
        { dedupeKey: `account:${st}`, everyHours: 24 });
    }
    notes.push(`conta ${label}`);
  } else {
    if (holds.account) {
      delete holds.account;
      await notify(site.id, 'risk-guardian', 'info', `Conta de anúncio normalizada: ${site.hostname} liberado`, `A conta ${acc.name ?? act} voltou a ficar ${label}.`);
    }
    if (st === 9) await notify(site.id, 'risk-guardian', 'warn', `Conta de anúncio em período de carência`, `A conta ${acc.name ?? act} está em período de carência de pagamento na Meta: regularize para não ser desativada.`, { dedupeKey: 'account:9', everyHours: 24 });
  }

  /* campanhas do site: as da sincronização ligadas ao domínio + as criadas pelo Gestor de mídia (ainda não sincronizadas) */
  const campRows = await q<{ id: string }>(`
    SELECT c.external_id AS id FROM campaigns c JOIN integration_accounts a ON a.id = c.account_id
     WHERE c.platform = 'meta' AND c.domain_id = $1 AND a.external_id = $2
    UNION
    SELECT t.result->>'metaCampaignId' FROM arb_tasks t WHERE t.site_id = $3 AND t.kind = 'new_test' AND t.status = 'done' AND t.result ? 'metaCampaignId'`,
    [site.domain_id, site.meta_ad_account_id, site.id]);
  const mine = new Set(campRows.map((r) => r.id).filter(Boolean));

  /* 2 · anúncios reprovados ou com problema */
  if (mine.size) {
    const bad = (await graphList<{ id: string; name: string; campaign_id: string; effective_status: string; ad_review_feedback?: { global?: Record<string, string> }; issues_info?: { error_summary?: string; error_message?: string }[] }>(
      token, `${act}/ads`, { fields: 'id,name,campaign_id,effective_status,ad_review_feedback,issues_info', filtering: JSON.stringify([{ field: 'effective_status', operator: 'IN', value: ['DISAPPROVED', 'WITH_ISSUES'] }]), limit: '200' }))
      .filter((a) => mine.has(a.campaign_id));
    for (const a of bad) {
      const why = [...Object.entries(a.ad_review_feedback?.global ?? {}).map(([k, v]) => `${k}: ${v}`), ...(a.issues_info ?? []).map((i) => i.error_summary ?? i.error_message ?? '')]
        .filter(Boolean).join(' · ').replace(/\.+$/, '') || 'a Meta não informou o motivo';
      const what = a.effective_status === 'DISAPPROVED' ? 'reprovado' : 'com problema';
      if (await notify(site.id, 'risk-guardian', 'critical', `Anúncio ${what}: ${a.name}`,
        `Campanha ${a.campaign_id}, anúncio ${a.id}. Motivo: ${why}. Corrija e reenvie no Gerenciador de Anúncios, ou peça revisão à Meta.`,
        { dedupeKey: `ad:${a.id}:${a.effective_status}`, everyHours: 24 * 30 })) {
        await agentEvent(site.id, 'risk-guardian', 'warn', `Anúncio ${a.name} (${a.id}) ${what} pela Meta: ${why}`);
      }
    }
    if (bad.length) notes.push(`${bad.length} anúncio(s) reprovado(s)/com problema`);
  }

  /* 3 · teto de gasto diário do site */
  const tz = acc.timezone_name ?? 'America/Sao_Paulo';
  const accDay = dayIn(tz);
  if (holds.spend && holds.spend.until && holds.spend.until < accDay) {
    delete holds.spend;
    await notify(site.id, 'risk-guardian', 'info', `Teto de gasto: ${site.hostname} liberado`, 'Virou o dia na conta de anúncio: o site volta a abrir testes e escalar.');
  }
  const cap = p.maxDailySpendBrlPerSite;
  if (cap && cap > 0 && mine.size) {
    if (acc.currency && acc.currency !== 'BRL') {
      await agentEvent(site.id, 'risk-guardian', 'warn', `Teto de gasto não conferido: a conta está em ${acc.currency} e o teto é em R$.`, { dedupeKey: 'spend-currency', everyHours: 24 });
    } else {
      const rows = await graphList<{ campaign_id: string; spend?: string }>(token, `${act}/insights`, { level: 'campaign', date_preset: 'today', fields: 'campaign_id,spend', limit: '500' });
      const spent = rows.filter((r) => mine.has(r.campaign_id)).reduce((s, r) => s + Number(r.spend ?? 0), 0);
      notes.push(`gasto hoje ${brl(spent)} de ${brl(cap)}`);
      if (spent >= cap && !holds.spend) {
        holds.spend = { reason: `gasto de hoje ${brl(spent)} atingiu o teto de ${brl(cap)}/dia`, at: now, until: accDay };
        let paused = 0;
        if (p.onSpendCap === 'pause') {
          const active = (await graphList<{ id: string }>(token, `${act}/campaigns`, { fields: 'id', filtering: JSON.stringify([{ field: 'effective_status', operator: 'IN', value: ['ACTIVE'] }]), limit: '200' }))
            .filter((c) => mine.has(c.id));
          for (const c of active) {
            try { await graphPost(token, c.id, { status: 'PAUSED' }); paused++; await q(`UPDATE campaigns SET status = 'PAUSED', updated_at = now() WHERE platform = 'meta' AND external_id = $1`, [c.id]); }
            catch (e) { await agentEvent(site.id, 'risk-guardian', 'error', `Não consegui pausar a campanha ${c.id} no teto de gasto: ${toHttpError(e).message}`); }
          }
        }
        await notify(site.id, 'risk-guardian', 'critical', `Teto de gasto diário atingido: ${site.hostname}`,
          `Gasto de hoje nas campanhas do site: ${brl(spent)} (teto ${brl(cap)}/dia). Nenhum teste novo nem escala até amanhã${p.onSpendCap === 'pause' ? `; ${paused} campanha(s) pausada(s) — reative no Gerenciador quando quiser` : '; as campanhas seguem rodando'}.`);
      }
    }
  }

  /* 4 · sinais do GAM: ontem contra a média dos 7 dias anteriores */
  const y = addDays(today(), -1);
  if (!site.risk_gam_released_through || site.risk_gam_released_through < y) {
    const g = await one<{ y_imp: number; y_rev: number; y_clk: number; b_imp: number; b_rev: number; b_clk: number; b_days: number }>(`
      SELECT COALESCE(sum(impressions) FILTER (WHERE date = $2), 0)::float AS y_imp, COALESCE(sum(revenue_usd) FILTER (WHERE date = $2), 0)::float AS y_rev,
             COALESCE(sum(ad_clicks) FILTER (WHERE date = $2), 0)::float AS y_clk,
             COALESCE(sum(impressions) FILTER (WHERE date < $2), 0)::float AS b_imp, COALESCE(sum(revenue_usd) FILTER (WHERE date < $2), 0)::float AS b_rev,
             COALESCE(sum(ad_clicks) FILTER (WHERE date < $2), 0)::float AS b_clk,
             count(DISTINCT date) FILTER (WHERE date < $2 AND impressions > 0)::int AS b_days
        FROM daily_metrics WHERE domain_id = $1 AND date BETWEEN ($2::date - 7) AND $2::date`, [site.domain_id, y]);
    const avgImp = g && g.b_days ? g.b_imp / g.b_days : 0;
    if (g && g.b_days >= 3 && g.y_imp >= p.minImpressions && avgImp >= p.minImpressions && g.y_imp >= avgImp * 0.5) {
      const ecpmY = (g.y_rev / g.y_imp) * 1000, ecpmB = (g.b_rev / g.b_imp) * 1000;
      const ctrY = g.y_clk / g.y_imp, ctrB = g.b_clk / g.b_imp;
      const signals: string[] = [];
      if (ecpmB > 0 && (1 - ecpmY / ecpmB) * 100 >= p.ecpmDropPct) signals.push(`eCPM de ${y.split('-').reverse().join('/')} US$ ${ecpmY.toFixed(2)}, ${Math.round((1 - ecpmY / ecpmB) * 100)}% abaixo da média dos ${g.b_days} dias anteriores (US$ ${ecpmB.toFixed(2)})`);
      if (ctrB > 0 && ctrY >= ctrB * p.ctrSpikeFactor) signals.push(`CTR dos anúncios do site ${(ctrY * 100).toFixed(2)}%, ${(ctrY / ctrB).toFixed(1)}× a média (${(ctrB * 100).toFixed(2)}%): cliques anormais, possível tráfego inválido`);
      if (signals.length && !holds.gam) {
        holds.gam = { reason: signals.join('; '), at: now };
        await notify(site.id, 'risk-guardian', 'critical', `Sinal do GAM: ${site.hostname} travado`,
          `${signals.join('. ')}. Nenhum teste novo nem escala até um SuperAdmin conferir e liberar na tela do site. As campanhas seguem rodando (o Otimizador continua cortando o que fica abaixo do ROI mínimo).`);
      }
      if (signals.length) notes.push('sinal do GAM');
    }
  }

  if (JSON.stringify(holds) !== before) {
    await q(`UPDATE arb_sites SET risk_holds = $2 WHERE id = $1`, [site.id, JSON.stringify(holds)]);
    const t = holdText(holds);
    await agentEvent(site.id, 'risk-guardian', t ? 'warn' : 'info', t ? `Site travado: ${t}.` : 'Travas do Guardião de risco liberadas.');
  }
  const t = holdText(holds);
  return [t ? `TRAVADO (${t})` : 'ok', ...notes].join(', ');
}
