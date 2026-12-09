/**
 * Agregação de métricas: todas as telas somam a tabela daily_metrics.
 *
 * Moedas (0.18.6): nada é convertido nos relatórios.
 *   Receita (Ad Manager) fica em USD · Despesas (Google Ads + Meta Ads + IVA) ficam em BRL (gravadas em BRL pelo sync).
 *   A conversão acontece só no ROI:
 *     ROI (R$) = ((Receita − Receita × revShare) × cotação c/ deságio) − Despesas Google Ads − Despesas Meta Ads − IVA
 *   Cotação do ROI = a travada para o mês (fx_month_locks, Relatórios → Resultados mensais) ou, sem trava,
 *   a cotação atual com deságio (a mesma "USD/BRL c/ deságio" do topo). Período com vários meses: cada mês com a sua.
 *
 * Receita: daily_metrics.revenue_usd é a receita BRUTA do Ad Manager. A receita exibida (líquida) é
 *   bruta × (1 − revShare do domínio vigente no dia)   — o revShare não aparece em nenhuma tela.
 * Despesa: spend = Google Ads + Meta Ads + IVA (IVA = Meta × 13,83%, em BRL, gravado na importação).
 * Escopo: domainIds + filter (Gestor só vê as campanhas das contas dele em cada domínio — auth/scope.ts).
 */
import { q } from '../db.js';
import { rowFilterSql, type RowFilter } from '../auth/scope.js';
import { revenueRateNow } from './fx.js';

/** Moeda de cada valor: receita e derivados da receita em USD; despesas, ROI (R$) e custos por ação em BRL. */
export type Currency = 'USD' | 'BRL' | 'EUR';
export interface Metrics {
  /** USD */
  revenue: number; grossRevenue: number;
  /** Receita convertida para BRL pela cotação do ROI (travada no mês ou atual c/ deságio) e a cotação média resultante. */
  revenueBrl: number; fxRate: number | null;
  /** BRL: spend, googleSpend, metaSpend, iva, profit (ROI em R$), cpc, cpcLink, cpr, cpl. */
  spend: number; googleSpend: number; metaSpend: number; iva: number; googleShare: number | null; metaShare: number | null;
  profit: number; roi: number | null; margin: number | null; rps: number | null; ecpm: number | null;
  impressions: number; adRequests: number; responsesServed: number; dropOffRate: number | null; fillRate: number | null;
  ctr: number | null; adClicks: number; viewability: number | null; sessions: number;
  trafficClicks: number; trafficImpressions: number; trafficCtr: number | null; cpc: number | null;
  attributedRevenue: number; unattributedRevenue: number; attributionRate: number | null;
  /** Meta: impressões, cliques no link, conversas iniciadas (Resultados), leads e custos por ação (custo Meta sem IVA ÷ ação). */
  metaImpressions: number; metaLinkClicks: number; cpcLink: number | null; metaResults: number; cpr: number | null; metaLeads: number; cpl: number | null;
  /** Ad Manager: receita ÷ cliques no anúncio. */
  cpcAdx: number | null;
  /** RPS = receita ÷ sessões · RPM de Sessão = receita ÷ sessões × 1000. */
  sessionRpm: number | null;
  /** 0.15 · Retenção: receita (líquida) com utm_source de retenção. Push = pushalert ou terminando em "push";
   *  WhatsApp = terminando em "wpp" ou "whatsapp"; o resto (email, sms…) entra só no total. */
  retentionRevenue: number; pushRevenue: number; whatsappRevenue: number;
}

/** utm_source de anúncio: não é retenção (vai para Google/Meta). */
export const AD_SOURCES = 'google|gads|adwords|cpc|ppc|fb|facebook|ig|instagram|an|msg|messenger|meta|th|threads';
export const RET_SQL = `(m.utm_source IS NOT NULL AND m.utm_source !~ '^(${AD_SOURCES})$')`;
export const PUSH_SQL = `(m.utm_source ~ '^pushalert|push$')`;
export const WPP_SQL = `(m.utm_source ~ '(wpp|whatsapp)$')`;
/** 0.18.85 · Web push da Publeno enviado pelo Pluto: o link leva utm_source=publeno_push (canal Push, termina em "push")
 *  e utm_campaign=push-<id do envio> (0.18.86: ou push-welcome-<n> nas mensagens do Fluxo de boas-vindas). A Publeno só repassa utm_campaign/utm_content nos key-values, então a campanha
 *  push-<id> também identifica o push (vira retenção, e não "campanha não encontrada"). */
export const PUBLENO_PUSH_SOURCE = 'publeno_push';
export const PUBLENO_PUSH_CAMPAIGN = /^push-[a-z0-9_-]+$/i;   // 0.18.86: também push-welcome-<etapa> (Fluxo de boas-vindas)
/** Canal de retenção de um utm_source (mesma regra do SQL). */
export const retentionChannel = (s: string | null | undefined): 'push' | 'whatsapp' | 'other' | null => {
  if (!s || new RegExp(`^(${AD_SOURCES})$`).test(s)) return null;
  return /^pushalert|push$/.test(s) ? 'push' : /(wpp|whatsapp)$/.test(s) ? 'whatsapp' : 'other';
};
interface Sums { rb: number; spend: number; gs: number; ms: number; iva: number; rev: number; gross: number; un: number; rt: number; rp: number; rw: number; sess: number; ai: number; ar: number; rsv: number; ac: number; vw: number; clk: number; ti: number; mi: number; mlc: number; mres: number; mlead: number; n: number }

const n = (v: unknown) => (v == null ? 0 : Number(v));
const div = (a: number, b: number, k = 1) => (b ? (a / b) * k : null);

/** Mesmas fórmulas do front (docs/API.md). */
export function toMetrics(r?: Partial<Sums> | null): Metrics {
  const s: Sums = { rb: n(r?.rb), spend: n(r?.spend), gs: n(r?.gs), ms: n(r?.ms), iva: n(r?.iva), rev: n(r?.rev), gross: n(r?.gross), un: n(r?.un), rt: n(r?.rt), rp: n(r?.rp), rw: n(r?.rw), sess: n(r?.sess), ai: n(r?.ai), ar: n(r?.ar), rsv: n(r?.rsv), ac: n(r?.ac), vw: n(r?.vw), clk: n(r?.clk), ti: n(r?.ti), mi: n(r?.mi), mlc: n(r?.mlc), mres: n(r?.mres), mlead: n(r?.mlead), n: n(r?.n) };
  const profit = s.rb - s.spend;
  const att = s.rev - s.un;
  return {
    revenue: s.rev, grossRevenue: s.gross, revenueBrl: s.rb, fxRate: div(s.rb, s.rev),
    spend: s.spend, googleSpend: s.gs, metaSpend: s.ms, iva: s.iva, googleShare: s.spend > 0 ? div(s.gs, s.spend, 100) : null, metaShare: s.spend > 0 ? div(s.ms, s.spend, 100) : null,
    profit, roi: s.spend > 0 ? (profit / s.spend) * 100 : null, margin: s.rb > 0 ? (profit / s.rb) * 100 : null,
    rps: div(s.rev, s.sess), sessionRpm: div(s.rev, s.sess, 1000), ecpm: div(s.rev, s.ai, 1000), cpcAdx: div(s.rev, s.ac),
    impressions: s.ai, adRequests: s.ar, responsesServed: s.rsv, dropOffRate: s.rsv ? ((s.rsv - s.ai) / s.rsv) * 100 : null, fillRate: div(s.ai, s.ar, 100),
    ctr: div(s.ac, s.ai, 100), adClicks: s.ac, viewability: div(s.vw, s.ai, 100), sessions: s.sess,
    trafficClicks: s.clk, trafficImpressions: s.ti, trafficCtr: div(s.clk, s.ti, 100), cpc: div(s.spend, s.clk),
    attributedRevenue: att, unattributedRevenue: s.un, attributionRate: div(att, s.rev, 100),
    metaImpressions: s.mi, metaLinkClicks: s.mlc, cpcLink: div(s.ms, s.mlc), metaResults: s.mres, cpr: div(s.ms, s.mres), metaLeads: s.mlead, cpl: div(s.ms, s.mlead),
    retentionRevenue: s.rt, pushRevenue: s.rp, whatsappRevenue: s.rw,
  };
}

export interface AggOpts {
  from: string;
  to: string;
  domainIds: string[];
  /** Filtro de linhas do escopo (null = domínios inteiros). Obrigatório para nenhuma rota esquecer. */
  filter: RowFilter | null;
  /** Expressão de agrupamento (ex.: `m.date`, `m.domain_id`, `to_char(m.date,'YYYY-MM')`). Sem = total. */
  groupBy?: string;
  /** JOINs extras (podem usar o alias m). */
  joins?: string;
  /** Condição extra com placeholders a partir de $5. */
  where?: string;
  params?: unknown[];
}

/** Cotação do ROI por linha: travada no mês da linha ou a atual com deságio ($1). Alias esperado: m. */
export const ROI_FX_JOIN = `LEFT JOIN fx_month_locks lk ON lk.month = date_trunc('month', m.date)::date
    CROSS JOIN LATERAL (SELECT COALESCE(lk.rate, $1::numeric) AS rate) fx`;

/** Soma daily_metrics no período/escopo. Devolve Map(chave → Metrics). Chave '' quando não há groupBy. */
export async function aggregate(o: AggOpts): Promise<Map<string, Metrics>> {
  if (!o.domainIds.length) return new Map();
  const g = o.groupBy ?? `''`;
  const rf = rowFilterSql(o.filter, 5 + (o.params?.length ?? 0));
  const net = `m.revenue_usd * (1 - rs.share)`;
  const sql = `
    SELECT (${g})::text AS k,
      SUM(m.spend_brl + m.iva_brl) AS spend,
      SUM(CASE WHEN m.platform = 'google' THEN m.spend_brl ELSE 0 END) AS gs,
      SUM(CASE WHEN m.platform = 'meta'   THEN m.spend_brl ELSE 0 END) AS ms,
      SUM(m.iva_brl) AS iva,
      SUM(${net}) AS rev,
      SUM(${net} * fx.rate) AS rb,
      SUM(m.revenue_usd) AS gross,
      SUM(CASE WHEN m.platform = 'none' THEN ${net} ELSE 0 END) AS un,
      SUM(CASE WHEN ${RET_SQL} THEN ${net} ELSE 0 END) AS rt,
      SUM(CASE WHEN ${RET_SQL} AND ${PUSH_SQL} THEN ${net} ELSE 0 END) AS rp,
      SUM(CASE WHEN ${RET_SQL} AND ${WPP_SQL} AND NOT ${PUSH_SQL} THEN ${net} ELSE 0 END) AS rw,
      SUM(m.sessions) AS sess, SUM(m.impressions) AS ai, SUM(m.ad_requests) AS ar, SUM(m.responses_served) AS rsv,
      SUM(m.ad_clicks) AS ac, SUM(m.viewable) AS vw, SUM(m.traffic_clicks) AS clk, SUM(m.traffic_impressions) AS ti,
      SUM(CASE WHEN m.platform = 'meta' THEN m.traffic_impressions ELSE 0 END) AS mi,
      SUM(m.meta_link_clicks) AS mlc, SUM(m.meta_results) AS mres, SUM(m.meta_leads) AS mlead,
      COUNT(*) AS n
    FROM daily_metrics m
    ${ROI_FX_JOIN}
    CROSS JOIN LATERAL (SELECT COALESCE((SELECT x.rev_share FROM domain_rev_shares x WHERE x.domain_id = m.domain_id AND x.valid_from <= m.date
                                          ORDER BY x.valid_from DESC LIMIT 1), 0) AS share) rs
    ${o.joins ?? ''}
    WHERE m.date BETWEEN $2::date AND $3::date
      AND m.domain_id = ANY($4::bigint[])
      ${o.where ? `AND (${o.where})` : ''}
      ${rf.sql}
    GROUP BY 1`;
  const rows = await q<Sums & { k: string }>(sql, [await revenueRateNow(), o.from, o.to, o.domainIds, ...(o.params ?? []), ...rf.params]);
  return new Map(rows.map((r) => [r.k ?? '', toMetrics(r)]));
}

export async function total(o: Omit<AggOpts, 'groupBy'>): Promise<Metrics> {
  return (await aggregate(o)).get('') ?? toMetrics();
}

/** ROI de hoje, D-1, D-2, D-3 por chave (campanha, grupo, anúncio…). */
export async function roiDays(o: Omit<AggOpts, 'from' | 'to' | 'groupBy'> & { key: string; today: string; d3: string }) {
  const m = await aggregate({ ...o, from: o.d3, to: o.today, groupBy: `${o.key} || '|' || m.date` });
  return (id: string) => {
    const at = (d: string) => m.get(`${id}|${d}`)?.roi ?? null;
    const day = (k: number) => { const t = new Date(o.today + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - k); return t.toISOString().slice(0, 10); };
    return { today: at(day(0)), d1: at(day(1)), d2: at(day(2)), d3: at(day(3)) };
  };
}
