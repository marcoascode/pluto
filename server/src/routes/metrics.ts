/**
 * Rotas de leitura (dashboard, domínios, campanhas, URLs, Ad Manager, relatórios, atribuição, busca, UTM, câmbio).
 * TODAS passam por scope() (auth/scope.ts): Gestor só os domínios/contas dele, Gerente os Squads dele, ?company= filtra a Empresa.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { HttpError, notFound, parse } from '../lib/http.js';
import { addDays, isIsoDate, lastMonths, monthBounds, today } from '../lib/dates.js';
import { requireCap } from '../auth/session.js';
import { isAdminRole } from '../auth/permissions.js';
import { allowedDomains, canSeeCampaign, scope, type RowFilter, type Scope } from '../auth/scope.js';
import { AD_SOURCES, aggregate, PUBLENO_PUSH_SOURCE, retentionChannel, roiDays, total, toMetrics, type Metrics } from '../services/metrics.js';
import * as fx from '../services/fx.js';
import { utmTemplates } from '../services/utm.js';
import { gadsColumns } from '../services/googleAdsEdit.js';
import { optimizerMarkers } from '../services/optimizerMarkers.js';

export const metricsRouter = Router();

/* ---------- filtros comuns ---------- */
const MAX_DAYS = 400;
export function period(req: Request) {
  const t = today();
  const from = isIsoDate(req.query.from) ? req.query.from : t;
  const to = isIsoDate(req.query.to) ? req.query.to : t;
  if (from > to) throw new HttpError(422, 'invalid_period', '"from" depois de "to".');
  if (Date.parse(to) - Date.parse(from) > MAX_DAYS * 864e5) throw new HttpError(422, 'period_too_long', `Período máximo de ${MAX_DAYS} dias.`);
  return { from, to, today: t };
}
/** Período anterior de mesmo tamanho. Se inclui hoje (e tem mais de 1 dia), compara sem hoje. Só hoje → null. */
export function previous(from: string, to: string, t: string) {
  if (from === t && to === t) return null;
  const end = to === t ? addDays(to, -1) : to;
  const len = Math.round((Date.parse(end) - Date.parse(from)) / 864e5) + 1;
  return { from: addDays(from, -len), to: addDays(from, -1) };
}
export const d3 = (t: string) => addDays(t, -3);

/* ---------- dashboard ---------- */
metricsRouter.get('/dashboard', async (req, res) => {
  const p = period(req);
  const sc = await scope(req, req.query.domain);
  const base = { domainIds: sc.ids, filter: sc.filter };
  const prev = previous(p.from, p.to, p.today);
  const dailyFrom = p.from < addDays(p.to, -13) ? p.from : addDays(p.to, -13);
  const [metrics, cmp, daily, byDom, sync] = await Promise.all([
    total({ ...base, from: p.from, to: p.to }),
    prev ? total({ ...base, ...prev }) : null,
    aggregate({ ...base, from: dailyFrom, to: p.today, groupBy: 'm.date' }),
    aggregate({ ...base, from: p.from, to: p.to, groupBy: 'm.domain_id' }),
    one<{ at: string | null }>('SELECT max(last_sync_at) AS at FROM integration_connections'),
  ]);
  const days: { date: string; partial: boolean; metrics: Metrics }[] = [];
  for (let d = p.today; d >= dailyFrom; d = addDays(d, -1)) days.push({ date: d, partial: d === p.today, metrics: daily.get(d) ?? toMetrics() });
  res.json({
    period: { from: p.from, to: p.to },
    comparison: prev && cmp ? { ...prev, metrics: cmp } : null,
    metrics,
    daily: days,
    domains: sc.ids.map((id, i) => ({ domain: sc.hosts[i], metrics: byDom.get(id) ?? toMetrics() })),
    lastSyncAt: sync?.at ? new Date(sync.at).toISOString() : null,
  });
});

/* ---------- domínios ---------- */
metricsRouter.get('/domains/summary', async (req, res) => {
  const p = period(req);
  const sc = await scope(req);
  const by = await aggregate({ domainIds: sc.ids, filter: sc.filter, from: p.from, to: p.to, groupBy: 'm.domain_id' });
  res.json({ domains: sc.ids.map((id, i) => ({ domain: sc.hosts[i], metrics: by.get(id) ?? toMetrics() })) });
});

export interface CampRow { id: string; db_id: string; domain_id: string; platform: 'google' | 'meta'; name: string; domain: string; account_id: string; account_name: string; status: 'ENABLED' | 'PAUSED' | 'REMOVED'; no_domain: boolean; domain_manual: boolean }
/**
 * Campanha sem domínio (campaigns.domain_id nulo) aparece no domínio técnico "Sem domínio", que só está no escopo
 * de Admin/SuperAdmin; para os outros papéis ela simplesmente não existe. noDomain = mostrar o seletor de domínio.
 */
export const CAMP_SQL = `
  SELECT c.external_id AS id, c.id::text AS db_id, d.id::text AS domain_id, c.platform, c.name, d.hostname AS domain, a.id::text AS account_id, a.name AS account_name, c.status,
         (c.domain_id IS NULL) AS no_domain, c.domain_manual
    FROM campaigns c
    JOIN domains d ON d.id = COALESCE(c.domain_id, (SELECT t.id FROM domains t WHERE t.is_technical LIMIT 1))
    JOIN integration_accounts a ON a.id = c.account_id
   WHERE d.id = ANY($1::bigint[])`;
/** Telas que listam campanhas "vivas" (detalhe do domínio etc.). */
const CAMP_LIVE_SQL = `${CAMP_SQL} AND c.status <> 'REMOVED'`;
/** Teve custo ou receita no período: entra na lista e nos totais mesmo pausada/arquivada hoje. */
const hasActivity = (m: Metrics) => m.spend > 0 || m.revenue > 0;

/** Só as campanhas liberadas no escopo (Gestor: contas dele em cada domínio). */
const visible = (sc: Scope, camps: CampRow[]) => camps.filter((c) => canSeeCampaign(sc, c.db_id, c.domain_id));

async function campaignRows(camps: CampRow[], base: { domainIds: string[]; filter: RowFilter | null }, from: string, to: string, t: string) {
  const ids = camps.map((c) => c.db_id);
  if (!ids.length) return [];
  const [by, rd] = await Promise.all([
    aggregate({ ...base, from, to, groupBy: 'm.campaign_id', where: 'm.campaign_id = ANY($5::bigint[])', params: [ids] }),
    roiDays({ ...base, key: 'm.campaign_id', today: t, d3: d3(t), where: 'm.campaign_id = ANY($5::bigint[])', params: [ids] }),
  ]);
  return camps.map((c) => ({ id: c.id, platform: c.platform, name: c.name, domain: c.domain, noDomain: c.no_domain, domainManual: c.domain_manual, accountId: c.account_id, accountName: c.account_name, status: c.status, metrics: by.get(c.db_id) ?? toMetrics(), roiDays: rd(c.db_id) }));
}

metricsRouter.get('/domains/:hostname', async (req, res) => {
  const p = period(req);
  const sc = await scope(req, req.params.hostname);
  const base = { domainIds: sc.ids, filter: sc.filter };
  const prev = previous(p.from, p.to, p.today);
  const attributed = `m.platform <> 'none'`;
  const camps = visible(sc, await q<CampRow>(CAMP_LIVE_SQL + ' ORDER BY c.name', [sc.ids]));
  const [metrics, cmp, ct, ctr, rows] = await Promise.all([
    total({ ...base, from: p.from, to: p.to }),
    prev ? total({ ...base, ...prev }) : null,
    total({ ...base, from: p.from, to: p.to, where: attributed }),
    roiDays({ ...base, key: `''`, today: p.today, d3: d3(p.today), where: attributed }),
    campaignRows(camps, base, p.from, p.to, p.today),
  ]);
  res.json({ domain: sc.hosts[0], comparison: prev && cmp ? { ...prev, metrics: cmp } : null, metrics, campaignTotals: ct, campaignTotalsRoiDays: ctr(''), campaigns: rows });
});

/* ---------- campanhas ---------- */
metricsRouter.get('/campaigns', async (req, res) => {
  const platform = parse(z.enum(['google', 'meta']), req.query.platform);
  if (!req.user!.permissions.includes(platform === 'google' ? 'campaigns.google.view' : 'campaigns.meta.view')) throw new HttpError(403, 'forbidden_module', 'Este módulo não está liberado para o seu usuário.');
  const p = period(req);
  const sc = await scope(req, req.query.domain);
  const base = { domainIds: sc.ids, filter: sc.filter };
  const includePaused = req.query.includePaused === 'true';
  const accountId = typeof req.query.accountId === 'string' && /^\d+$/.test(req.query.accountId) ? req.query.accountId : null;
  const all = visible(sc, await q<CampRow>(`${CAMP_SQL} AND c.platform = $2 ORDER BY c.name`, [sc.ids, platform]));
  // O status é o ATUAL (sync de estrutura). Campanha pausada/arquivada hoje que gastou ou recebeu receita no período
  // continua na lista e nos totais; senão o custo e a receita atribuída a ela somem da tela (a Meta não tem o filtro de pausadas).
  const pool = all.filter((c) => !accountId || c.account_id === accountId);
  const allRows = await campaignRows(pool, base, p.from, p.to, p.today);
  const keep = pool.map((c, i) => hasActivity(allRows[i].metrics) || c.status === 'ENABLED' || (includePaused && c.status === 'PAUSED'));
  const rows = allRows.filter((_, i) => keep[i]);
  const ids = pool.filter((_, i) => keep[i]).map((c) => c.db_id);
  const where = 'm.campaign_id = ANY($5::bigint[])';
  const prev = previous(p.from, p.to, p.today);
  const [totals, cmp, trd] = await Promise.all([
    total({ ...base, from: p.from, to: p.to, where, params: [ids] }),
    prev ? total({ ...base, ...prev, where, params: [ids] }) : null,
    roiDays({ ...base, key: `''`, today: p.today, d3: d3(p.today), where, params: [ids] }),
  ]);
  const accounts = [...new Map(all.filter((c) => c.status !== 'REMOVED').map((c) => [c.account_id, { id: c.account_id, name: c.account_name }])).values()];
  // 0.18.20: Custo/Conv, CPA/ROAS desejado e orçamento (moeda da conta) — editáveis por quem tem can_edit_google_ads
  // 0.18.70 · Meta: quantos anúncios ativos de cada campanha estão em regra de manutenção ou escala do Otimizador
  let out: object[] = rows;
  if (platform === 'google') out = await withGads(rows, ids, p.from, p.to);
  else {
    const mk = (await optimizerMarkers(ids)).byCampaign;
    out = rows.map((r, i) => { const m = mk.get(ids[i]); return m ? { ...r, optimizer: m } : r; });
  }
  res.json({ comparison: prev && cmp ? { ...prev, metrics: cmp } : null, totals, totalsRoiDays: trd(''), campaigns: out, accounts });
});

async function withGads<T extends object>(rows: T[], dbIds: string[], from: string, to: string) {
  const rates = (await fx.latest()).rates as Record<string, number | null>;
  const cols = await gadsColumns(dbIds, from, to, rates);
  return rows.map((r, i) => ({ ...r, gads: cols.get(dbIds[i]) ?? null }));
}

async function findCampaign(req: Request) {
  const platform = parse(z.enum(['google', 'meta']), req.params.platform);
  const sc = await allowedDomains(req);
  const c = await one<CampRow>(`${CAMP_SQL} AND c.platform = $2 AND c.external_id = $3`, [sc.ids, platform, req.params.id]);
  if (!c || !canSeeCampaign(sc, c.db_id, c.domain_id)) throw notFound('Campanha não encontrada.');
  return { c, ids: sc.ids, filter: sc.filter };
}

metricsRouter.get('/campaigns/:platform/:id/children', async (req, res) => {
  const p = period(req);
  const { c, ids, filter } = await findCampaign(req);
  const base = { domainIds: ids, filter, where: 'm.campaign_id = $5', params: [c.db_id] };
  const groups = await q<{ id: string; ext: string; name: string; cpa: number | null; roas: number | null; status: string | null }>('SELECT id::text, external_id AS ext, name, gads_target_cpa_micros / 1e6 AS cpa, gads_target_roas::float AS roas, status FROM ad_groups WHERE campaign_id = $1 ORDER BY name', [c.db_id]);
  const ads = await q<{ id: string; ext: string; name: string; gid: string; status: string | null }>('SELECT a.id::text, a.external_id AS ext, a.name, a.ad_group_id::text AS gid, a.status FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id WHERE g.campaign_id = $1 ORDER BY a.name', [c.db_id]);
  const [gm, am, grd, ard] = await Promise.all([
    aggregate({ ...base, from: p.from, to: p.to, groupBy: 'm.ad_group_id' }),
    aggregate({ ...base, from: p.from, to: p.to, groupBy: 'm.ad_id' }),
    roiDays({ ...base, key: 'm.ad_group_id', today: p.today, d3: d3(p.today) }),
    roiDays({ ...base, key: 'm.ad_id', today: p.today, d3: d3(p.today) }),
  ]);
  // 0.18.59 · Meta: effective_status do conjunto/anúncio (menu pausar/ativar/excluir na tela)
  const meta = c.platform === 'meta';
  // 0.18.70 · marcadores das regras de manutenção e escala do Otimizador (só anúncios ativos)
  const markers = meta ? (await optimizerMarkers([c.db_id])).byAd : null;
  res.json({ groups: groups.map((g) => ({ id: g.ext, name: g.name, metrics: gm.get(g.id) ?? toMetrics(), roiDays: grd(g.id),
    ...(c.platform === 'google' ? { gadsTarget: { cpa: g.cpa === null ? null : Number(g.cpa), roas: g.roas } } : {}),
    ...(meta ? { status: g.status } : {}),
    ads: ads.filter((a) => a.gid === g.id).map((a) => ({ id: a.ext, name: a.name, metrics: am.get(a.id) ?? toMetrics(), roiDays: ard(a.id),
      ...(meta ? { status: a.status, ...(markers?.get(a.id) ? { markers: markers.get(a.id) } : {}) } : {}) })) })) });
});

const regionName = new Intl.DisplayNames(['pt-BR'], { type: 'region' });
const countryName = (cc: string) => { if (cc === 'ZZ') return 'Desconhecido'; try { return regionName.of(cc) ?? cc; } catch { return cc; } };

metricsRouter.get('/campaigns/:platform/:id/countries', async (req, res) => {
  const p = period(req);
  const { c, ids, filter } = await findCampaign(req);
  const base = { domainIds: ids, filter, from: p.from, to: p.to, where: 'm.campaign_id = $5', params: [c.db_id] };
  const [tot, by] = await Promise.all([total(base), aggregate({ ...base, groupBy: 'm.country' })]);
  res.json({ campaign: { id: c.id, name: c.name, platform: c.platform, domain: c.domain }, totals: tot,
    countries: [...by].map(([k, m]) => ({ country: k, name: countryName(k), metrics: m })).sort((a, b) => b.metrics.spend - a.metrics.spend) });
});

/* ---------- URLs ---------- */
/**
 * Origem da linha (tela URLs): utm_source de retenção colocado à mão na URL (push, whatsapp, email…) vira origem
 * própria; utm_source de anúncio (google, fb, ig…) ou vazio cai na plataforma da campanha atribuída
 * (Google Ads / Meta Ads); o resto é "Sem origem" (direto, orgânico ou sem utm). O custo das campanhas fica em Google/Meta.
 */
export const ORIGIN_SQL = `CASE WHEN m.utm_source IS NOT NULL AND m.utm_source !~ '^(${AD_SOURCES})$' THEN 'utm:' || m.utm_source
  WHEN m.platform IN ('google', 'meta') THEN m.platform ELSE 'none' END`;
const ORIGIN = z.string().regex(/^(google|meta|none|utm:[a-z0-9_.-]{1,40})$/);
const RANK = { google: 0, meta: 1, retention: 2, none: 3 } as const;
const CHANNEL = { push: 'Push', whatsapp: 'WhatsApp', other: 'Retenção' } as const;
const originLabel = (k: string) => (k === 'google' ? 'Google Ads' : k === 'meta' ? 'Meta Ads' : k === 'none' ? 'Sem origem'
  : k === `utm:${PUBLENO_PUSH_SOURCE}` ? 'Push · Publeno'   // 0.18.85: pushes enviados pelo Pluto (Integrações → Publeno)
  : `${CHANNEL[retentionChannel(k.slice(4)) ?? 'other']} · ${k.slice(4)}`);

metricsRouter.get('/urls', requireCap('urls.view'), async (req, res) => {
  const p = period(req);
  const sc = await scope(req, req.query.domain);
  const origin = req.query.origin ? parse(ORIGIN, req.query.origin) : null;
  const base = { domainIds: sc.ids, filter: sc.filter, from: p.from, to: p.to };
  const [by, orig] = await Promise.all([
    aggregate({ ...base, groupBy: `d.hostname || '|' || COALESCE(u.path, '(sem URL)')`,
      joins: 'JOIN domains d ON d.id = m.domain_id LEFT JOIN urls u ON u.id = m.url_id',
      ...(origin ? { where: `(${ORIGIN_SQL}) = $5`, params: [origin] } : {}) }),
    aggregate({ ...base, groupBy: ORIGIN_SQL }),
  ]);
  const kind = (k: string) => (k.startsWith('utm:') ? 'retention' : k) as 'google' | 'meta' | 'none' | 'retention';
  res.json({
    urls: [...by].map(([k, m]) => { const i = k.indexOf('|'); return { domain: k.slice(0, i), path: k.slice(i + 1), metrics: m }; }),
    // receita por origem no mesmo período/domínio (para o cartão "Origem da receita" e o filtro)
    origins: [...orig].map(([k, m]) => ({ key: k, label: originLabel(k), kind: kind(k), metrics: m }))
      .sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.metrics.revenue - a.metrics.revenue),
    origin,
  });
});

/* ---------- Ad Manager ---------- */
metricsRouter.get('/gam/summary', requireCap('gam.view'), async (req, res) => {
  const p = period(req);
  const sc = await scope(req, req.query.domain);
  const base = { domainIds: sc.ids, filter: sc.filter, from: p.from, to: p.to };
  const [metrics, by, net] = await Promise.all([
    total(base), aggregate({ ...base, groupBy: 'm.domain_id' }),
    one<{ name: string; code: string; currency: string }>(`SELECT name, external_id AS code, currency FROM integration_accounts WHERE provider = 'gam' ORDER BY imported DESC, id LIMIT 1`),
  ]);
  res.json({ network: net ?? { name: 'Ad Manager não conectado', code: '—', currency: 'USD' }, metrics, domains: sc.ids.filter((id) => by.has(id)).map((id) => ({ domain: sc.hosts[sc.ids.indexOf(id)], metrics: by.get(id)! })) });
});

/* ---------- relatórios ---------- */

metricsRouter.get('/reports/daily', requireCap('reports.view'), async (req, res) => {
  const t = today();
  const month = parse(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'use YYYY-MM').default(t.slice(0, 7)), req.query.month);
  const sc = await scope(req, req.query.domain);
  const [first, last0] = monthBounds(month);
  const last = last0 > t ? t : last0;
  if (first > t) return res.json({ month, total: toMetrics(), days: [] });
  const base = { domainIds: sc.ids, filter: sc.filter, from: first, to: last };
  const [tot, by] = await Promise.all([total(base), aggregate({ ...base, groupBy: 'm.date' })]);
  const days = [];
  for (let d = last; d >= first; d = addDays(d, -1)) days.push({ key: d, partial: d >= d3(t), metrics: by.get(d) ?? toMetrics() });
  res.json({ month, total: tot, days });
});

metricsRouter.get('/reports/monthly', requireCap('reports.view'), async (req, res) => {
  const t = today();
  const n = Math.min(Math.max(1, Number(req.query.months) || 14), 36);
  const sc = await scope(req, req.query.domain);
  const months = lastMonths(n, t);
  const base = { domainIds: sc.ids, filter: sc.filter, from: monthBounds(months[n - 1])[0], to: t };
  const [tot, by, locks, current] = await Promise.all([total(base), aggregate({ ...base, groupBy: `to_char(m.date, 'YYYY-MM')` }), fx.monthLocks(), fx.revenueRateNow()]);
  const lockOf = new Map(locks.map((l) => [l.month, l]));
  // fx: cotação usada no ROI do mês (travada ou a atual c/ deságio) · canLock: só Admin/SuperAdmin trava/destrava
  res.json({
    total: tot, currentRate: current, canLock: isAdminRole(req.user!.role),
    months: months.map((m) => {
      const l = lockOf.get(m);
      return { key: m, partial: m >= d3(t).slice(0, 7), metrics: by.get(m) ?? toMetrics(), fx: { rate: l?.rate ?? current, locked: !!l, note: l?.note ?? null, lockedAt: l?.createdAt ?? null, lockedBy: l?.createdBy ?? null } };
    }),
  });
});

/* ---------- Attribution Health ---------- */
const ISSUES: Record<string, [string, string, string]> = {
  missing_campaign_id: ['Sem UTM de campanha', 'Receita sem utm_campaign/utm_content: tráfego orgânico, direto, de retenção ou de anúncio sem o sufixo.', 'Se for de anúncio, conferir o sufixo do URL final da campanha e se o site repassa os key-values ao GPT.'],
  missing_adgroup_id: ['Missing Ad Group ID', 'utm_content chegou sem o {adgroupid}.', 'Conferir se utm_content={adgroupid}_{creative} está no template da conta.'],
  missing_creative_id: ['Missing Creative ID', 'utm_content chegou sem a parte {creative}.', 'Conferir o template da conta.'],
  invalid_utm: ['UTM inválida', 'Macro não substituída, por exemplo {campaignid} escrito na URL.', 'Usar o sufixo do URL final em vez de colar a URL pronta.'],
  unknown_domain: ['Domínio não identificado', 'Receita de um site que não está cadastrado.', 'Cadastrar o domínio em Configurações → Domínios.'],
  campaign_not_found: ['Campanha não localizada', 'O Campaign ID não existe nas contas importadas.', 'Importar a conta dona da campanha na MCC.'],
  meta_ad_not_found: ['Meta Ad não localizado', 'O Ad ID não está nas contas Meta conectadas.', 'Reconectar a conta Meta e conferir {{ad.id}}.'],
  gads_creative_not_found: ['Anúncio não localizado', 'O ID do anúncio (no formato antigo, utm_campaign={creative} no Google ou {{ad.id}} na Meta) não tem correspondência nas contas importadas.', 'Conferir se a conta do Google Ads está conectada e rodar o sync de estrutura.'],
  gam_kv_not_configured: ['Key-values fora dos relatórios do Ad Manager', 'O Ad Manager não está devolvendo o utm_content no relatório.', 'No Ad Manager: Inventário → Key-values → utm_content (e utm_campaign) → "Incluir valores nos relatórios". Não precisa de dimensão personalizada.'],
};
metricsRouter.get('/attribution/health', requireCap('attribution.view'), async (req, res) => {
  const p = period(req);
  const sc = await scope(req, req.query.domain);
  const base = { domainIds: sc.ids, filter: sc.filter, from: p.from, to: p.to };
  const winFrom = p.from < addDays(p.to, -13) ? p.from : addDays(p.to, -13);
  const [metrics, issues, issueDoms, daily, by] = await Promise.all([
    total(base),
    aggregate({ ...base, groupBy: `COALESCE(m.unattributed_reason, 'unknown')`, where: `m.platform = 'none'` }),
    q<{ reason: string; hosts: string[] }>(`SELECT COALESCE(m.unattributed_reason, 'unknown') AS reason, array_agg(DISTINCT d.hostname) AS hosts FROM daily_metrics m JOIN domains d ON d.id = m.domain_id
       WHERE m.platform = 'none' AND m.date BETWEEN $1 AND $2 AND m.domain_id = ANY($3::bigint[]) GROUP BY 1`, [p.from, p.to, sc.ids]),
    aggregate({ ...base, from: winFrom, groupBy: 'm.date' }),
    aggregate({ ...base, groupBy: 'm.domain_id' }),
  ]);
  const hosts = new Map(issueDoms.map((r) => [r.reason, r.hosts]));
  res.json({
    metrics,
    issues: [...issues].map(([k, m]) => ({ type: k, title: ISSUES[k]?.[0] ?? k, cause: ISSUES[k]?.[1] ?? '—', action: ISSUES[k]?.[2] ?? '—', sessions: m.sessions, revenue: m.revenue, domains: hosts.get(k) ?? [] })).sort((a, b) => b.revenue - a.revenue),
    daily: [...daily].map(([d, m]) => ({ date: d, attributionRate: m.attributionRate })).sort((a, b) => b.date.localeCompare(a.date)),
    domains: sc.ids.filter((id) => by.has(id)).map((id) => { const m = by.get(id)!; return { domain: sc.hosts[sc.ids.indexOf(id)], registered: true, revenue: m.revenue, unattributed: m.unattributedRevenue, attributionRate: m.attributionRate }; }),
  });
});

/* ---------- busca (Ctrl+K) ---------- */
metricsRouter.get('/search', async (req, res) => {
  const t = String(req.query.q ?? '').trim().toLowerCase().slice(0, 80);
  if (t.length < 2) return res.json({ results: [] });
  const sc = await allowedDomains(req);
  const like = `%${t.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
  const camps = visible(sc, await q<CampRow>(`${CAMP_LIVE_SQL} AND (lower(c.name) LIKE $2 OR c.external_id LIKE $2) ORDER BY c.name LIMIT 30`, [sc.ids, like])).slice(0, 6);
  res.json({ results: [
    ...camps.filter((c) => req.user!.permissions.includes(c.platform === 'google' ? 'campaigns.google.view' : 'campaigns.meta.view'))
      .map((c) => ({ kind: 'campaign', label: c.name, sub: c.id, platform: c.platform, id: c.id, domain: c.domain })),
    ...sc.hosts.filter((h) => h.includes(t)).map((h) => ({ kind: 'domain', label: h, domain: h })),
  ] });
});

/* ---------- UTMs ---------- */
const templates = utmTemplates;
metricsRouter.get('/utm/templates', async (_req, res) => { res.json(await templates()); });

metricsRouter.post('/utm/debug', requireCap('utm.debug'), async (req, res) => {
  const { url: raw } = parse(z.object({ url: z.string().max(4000) }), req.body);
  const tpl = await templates();
  let url: URL;
  const checks: { level: 'ok' | 'warn' | 'error'; message: string; detail?: string }[] = [];
  try {
    url = new URL(raw.trim());
    // sufixo colado sem o "?" (ex.: https://site.com/utm_campaign=...&utm_content=...): os UTMs viram parte do caminho
    if (!url.search && /utm_[a-z]+=/i.test(decodeURIComponent(url.pathname))) {
      const path = decodeURIComponent(url.pathname), i = path.search(/utm_[a-z]+=/i);
      url = new URL(`${url.origin}${path.slice(0, i).replace(/[/?&]+$/, '') || '/'}?${path.slice(i)}`);
      checks.push({ level: 'warn', message: 'Faltou o "?" antes dos UTMs', detail: 'Analisado como se o "?" estivesse lá. Na Meta, cole o sufixo no campo "Parâmetros de URL" (sem "?"), não no fim do link.' });
    }
  } catch {
    return res.json({ status: 'invalid', source: null, domain: '', campaign: null, fields: {}, checks: [{ level: 'error', message: 'URL inválida', detail: 'Cole a URL completa, começando com https://' }], preview: { google: '', meta: '' } });
  }
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  const qs = Object.fromEntries(url.searchParams);
  const okv = (v?: string | null) => !!v && !/[{}]/.test(v);
  // formato do dash antigo: utm_campaign={creative} e utm_content={creative}_{placement} (Meta: {{ad.id}} e {{ad.id}}_{{placement}})
  const legacy = !!qs.utm_campaign && ((qs.utm_content ?? '') === qs.utm_campaign || (qs.utm_content ?? '').startsWith(`${qs.utm_campaign}_`));
  // sem utm_source, a plataforma do formato antigo sai do próprio ID do anúncio (ou das macros {{…}} da Meta)
  const legacyAd = legacy && okv(qs.utm_campaign)
    ? await one<{ platform: 'google' | 'meta' }>(`SELECT c.platform FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id JOIN campaigns c ON c.id = g.campaign_id WHERE a.external_id = $1 LIMIT 1`, [qs.utm_campaign])
    : null;
  const bySource = /^(fb|facebook|ig|instagram|an|msg|meta)$/i.test(qs.utm_source ?? '') || qs.utm_medium === 'paid_social' || !!qs.fbclid;
  const isMeta = bySource || legacyAd?.platform === 'meta' || (legacy && /^\{\{.+\}\}$/.test(qs.utm_campaign)) || (legacy && !legacyAd && /^\d{15,}$/.test(qs.utm_campaign));
  const isGoogle = !isMeta && (/^google$/i.test(qs.utm_source ?? '') || !!qs.gclid || qs.utm_medium === 'cpc' || legacyAd?.platform === 'google' || (legacy && /^\{[^{}]+\}$/.test(qs.utm_campaign)));
  const source = isMeta ? 'Meta Ads' : isGoogle ? 'Google Ads' : null;
  checks.push(source
    ? { level: 'ok', message: `Source identificada: ${source}`, detail: qs.utm_source ? undefined : 'Pelo formato utm_campaign / utm_content (utm_source não é obrigatório).' }
    : { level: 'error', message: 'Source não identificada', detail: 'Use utm_source=google / {{site_source_name}}, ou o formato utm_campaign={{ad.id}}&utm_content={{ad.id}}_{{placement}}.' });
  const dom = await one<{ hostname: string; active: boolean }>('SELECT hostname, active FROM domains WHERE hostname = $1', [host]);
  checks.push(dom ? { level: dom.active ? 'ok' : 'warn', message: dom.active ? `Domínio cadastrado: ${dom.hostname}` : `Domínio ${dom.hostname} está inativo` } : { level: 'error', message: `Domínio não identificado: ${host}` });
  const macros = Object.entries(qs).filter(([, v]) => /[{}]/.test(v));
  macros.forEach(([k, v]) => checks.push({ level: 'warn', message: `Macro em ${k}: "${v}"`, detail: 'A plataforma troca a macro na entrega. Para conferir a campanha, cole a URL de um clique real (com os IDs já preenchidos).' }));
  const [p1, p2] = (qs.utm_content ?? '').split('_');
  let fields: Record<string, string | null> = isMeta && legacy ? {} : isMeta
    ? { campaignId: qs.utm_campaign ?? null, adSetId: p1 || null, adId: p2 || null, placement: qs.utm_term ?? null }
    : { campaignId: qs.utm_campaign ?? null, adGroupId: p1 || null, creative: p2 || null, keyword: qs.utm_term ?? null, placement: qs.placement ?? null, network: qs.network ?? null, device: qs.device ?? null };
  if (legacy && isMeta) {
    const ad = await one<{ cid: string; gid: string }>(`SELECT c.external_id AS cid, g.external_id AS gid FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id JOIN campaigns c ON c.id = g.campaign_id
      WHERE a.external_id = $1 AND c.platform = 'meta' LIMIT 1`, [qs.utm_campaign]);
    fields = { campaignId: ad?.cid ?? null, adSetId: ad?.gid ?? null, adId: qs.utm_campaign, placement: (qs.utm_content ?? '').slice(qs.utm_campaign.length + 1) || null };
    checks.push({ level: 'ok', message: 'Formato Meta: utm_campaign={{ad.id}} e utm_content={{ad.id}}_{{placement}}', detail: !okv(qs.utm_campaign) ? 'Sufixo no formato certo; a Meta preenche {{ad.id}} e {{placement}} na entrega.' : ad ? 'Campanha e conjunto encontrados pelo ID do anúncio.' : undefined });
    if (okv(qs.utm_campaign) && !ad) checks.push({ level: 'error', message: `Anúncio ${qs.utm_campaign} não localizado`, detail: 'O ID não está nas contas Meta importadas: rode o sync de estrutura da Meta.' });
  } else if (legacy) {
    const ad = await one<{ cid: string; gid: string }>(`SELECT c.external_id AS cid, g.external_id AS gid FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id JOIN campaigns c ON c.id = g.campaign_id
      WHERE a.external_id = $1 AND c.platform = 'google' LIMIT 1`, [qs.utm_campaign]);
    fields = { campaignId: ad?.cid ?? null, adGroupId: ad?.gid ?? null, creative: qs.utm_campaign, keyword: qs.utm_term ?? null, placement: (qs.utm_content ?? '').slice(qs.utm_campaign.length + 1) || qs.placement || null, network: qs.network ?? null, device: qs.device ?? null };
    checks.push({ level: 'ok', message: 'Formato do dash antigo: utm_campaign={creative} e utm_content={creative}_{placement}', detail: ad ? 'Campanha e grupo encontrados pelo ID do criativo.' : 'O ID do criativo não está nas contas importadas (rode o sync do Google Ads).' });
  }
  const need = isMeta && legacy ? [['adId', 'ad.id'], ['campaignId', 'campanha (pelo ad.id)']] : isMeta ? [['campaignId', 'campaign.id'], ['adSetId', 'adset.id'], ['adId', 'ad.id']] : legacy ? [['creative', 'creative'], ['campaignId', 'campanha (pelo creative)']] : [['campaignId', 'campaignid'], ['adGroupId', 'adgroupid']];
  // template com macros (ainda não preenchido): basta a macro estar no lugar certo; a campanha só existe com o ID real
  const isMacro = (v?: string | null) => !!v && /[{}]/.test(v);
  need.forEach(([k, l]) => checks.push(okv(fields[k]) ? { level: 'ok', message: `${l} detectado` }
    : isMacro(fields[k]) || (legacy && macros.length && k === 'campaignId') ? { level: 'ok', message: `${l}: macro no lugar certo` }
    : { level: 'error', message: `${l} ausente` }));
  if (!isMeta && !legacy) checks.push(okv(fields.creative) ? { level: 'ok', message: 'creative detectado' } : { level: 'warn', message: 'creative vazio' });
  checks.push(okv(fields.placement) || isMacro(fields.placement) ? { level: 'ok', message: 'placement detectado' } : { level: 'warn', message: 'placement vazio', detail: 'A análise por placement fica sem essa sessão.' });
  let campaign: { id: string; name: string } | null = null;
  if (okv(fields.campaignId)) {
    const sc = await allowedDomains(req);
    const hit = await one<{ id: string; name: string; db_id: string; domain_id: string | null }>(`SELECT c.external_id AS id, c.name, c.id::text AS db_id, c.domain_id::text FROM campaigns c WHERE c.external_id = $1 AND (c.domain_id IS NULL OR c.domain_id = ANY($2::bigint[])) LIMIT 1`, [fields.campaignId, sc.ids]);
    campaign = hit && canSeeCampaign(sc, hit.db_id, hit.domain_id) ? { id: hit.id, name: hit.name } : null;
    checks.push(campaign ? { level: 'ok', message: `Campanha localizada: ${campaign.name}` } : { level: 'error', message: 'Campanha não localizada', detail: 'O ID não existe nas contas importadas.' });
  }
  // preview: link sem os parâmetros de rastreamento (os outros, ex.: ?id=12, ficam) + o template de cada plataforma
  const clean = new URL(url.toString());
  for (const k of [...clean.searchParams.keys()]) if (/^utm_/i.test(k) || ['fbclid', 'gclid', 'placement', 'network', 'device'].includes(k)) clean.searchParams.delete(k);
  clean.hash = '';
  const base = clean.toString(), join = (t: string) => (t.trim() ? `${base}${clean.search ? '&' : '?'}${t.trim().replace(/^[?&]+/, '')}` : '');
  res.json({ status: checks.some((c) => c.level === 'error') ? 'invalid' : 'valid', source, domain: host, campaign, fields, checks, preview: { google: join(tpl.google), meta: join(tpl.meta) } });
});

/* ---------- câmbio ---------- */
metricsRouter.get('/fx/latest', async (_req, res) => {
  const l = await fx.latest();
  if (l.rates.BRL == null || l.rates.EUR == null) throw new HttpError(503, 'fx_unavailable', 'Ainda não há cotação. Ela é buscada automaticamente em instantes.');
  res.json(l);
});
metricsRouter.get('/fx/history', async (req, res) => {
  res.json(await fx.history(Math.min(Math.max(1, Number(req.query.days) || 10), 400)));
});
