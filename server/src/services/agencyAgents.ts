/**
 * 0.18.39 · Agência Autônoma — peças comuns dos agentes que rodam no agendador (Orquestrador, Otimizador).
 *  - sites em operação, com os campos que os agentes usam;
 *  - parâmetros da versão atual de uma Skill (validados pelo mesmo esquema da tela das Skills);
 *  - registro de atividade (arb_agent_events) sem repetir o mesmo aviso a cada execução.
 */
import { one, q } from '../db.js';
import type { SiteRow } from './agencyChecks.js';
import { validateSkillParams } from './agencySkillParams.js';
import { activeSkillVersion } from './agencySkills.js';

export type AgentSite = SiteRow & {
  status: 'setup' | 'active' | 'paused';
  campaign_start_time: string;   // HH:MM (fuso da conta de anúncio)
  min_roi_pct: number;
  test_budget_brl: number;
  /** 0.18.44 · travas do Guardião de risco (vazio = sem trava) */
  risk_holds: RiskHolds;
  risk_gam_released_through: string | null;
  /** 0.18.46 · quem cadastrou o site na Agência (recebe os avisos de configurar o rewarded das LPs novas) */
  created_by: string | null;
};

export interface RiskHold { reason: string; at: string; until?: string }
export type RiskHolds = Partial<Record<'account' | 'spend' | 'gam', RiskHold>>;
const HOLD_LABEL: Record<string, string> = { account: 'conta de anúncio', spend: 'teto de gasto', gam: 'sinal do GAM' };
/** Texto das travas ativas do site, ou null sem trava. */
export function holdText(h: RiskHolds | null | undefined): string | null {
  const e = Object.entries(h ?? {}).filter(([, v]) => v);
  return e.length ? e.map(([k, v]) => `${HOLD_LABEL[k] ?? k}: ${v!.reason}`).join('; ') : null;
}

const SITE_COLS = `
  s.id::text, s.domain_id::text, d.hostname, s.gam_account_id::text, s.niche, s.languages, s.target_geos, s.publeno_confirmed,
  s.wp_url, s.wp_username, s.wp_app_password_enc, s.meta_business_id, s.meta_system_user_id, s.meta_system_user_name, s.meta_token_enc,
  s.meta_ad_account_id, s.meta_page_id, s.meta_pixel_id, s.meta_domain_verified, s.google_ads_customer_id, s.image_provider, s.image_api_key_enc,
  s.anthropic_api_key_enc, s.anthropic_api_key_id, s.anthropic_api_key_name, s.ai_monthly_cap_usd::float AS ai_monthly_cap_usd,
  s.operation_start_date::text, to_char(s.campaign_start_time, 'HH24:MI') AS campaign_start_time, s.min_roi_pct::float AS min_roi_pct,
  s.test_budget_brl::float AS test_budget_brl, s.status, s.checks, s.risk_holds, s.risk_gam_released_through::text, s.created_by::text, s.extra_pages, s.cta_style`;

/** Sites com status "Em operação" (a data de início é conferida por cada agente). */
export function activeSites(): Promise<AgentSite[]> {
  return q<AgentSite>(`SELECT ${SITE_COLS} FROM arb_sites s JOIN domains d ON d.id = s.domain_id WHERE s.status = 'active' ORDER BY d.hostname`);
}

/**
 * Parâmetros da versão atual de uma Skill. Se a versão salva não passar no esquema (ex.: esquema ficou mais estrito numa
 * versão nova do Pluto), os parâmetros são ignorados e o agente usa os padrões: melhor parar num padrão seguro do que
 * agir com um valor inválido.
 */
export async function skillParams<T extends object>(key: string): Promise<{ params: Partial<T>; version: number | null; invalid: string[]; strategy: string | null }> {
  // 0.18.88: a versão vigente da estratégia ATIVA do agente
  const v = await activeSkillVersion(key);
  if (!v) return { params: {}, version: null, invalid: [], strategy: null };
  const invalid = validateSkillParams(key, v.params ?? {});
  return { params: invalid.length ? {} : (v.params as Partial<T>), version: v.version, invalid, strategy: v.strategyName };
}

/**
 * 0.18.88 · Ações do Otimizador que criam uma CÓPIA da campanha (o ID da cópia fica em budget_object_id): as cópias
 * contam no ROI da LP e não geram novas cópias.
 */
export const COPY_ACTIONS_SQL = `('scale_duplicate', 'scale_winner', 'roi_split', 'roi_best_url')`;

export type AgentName = 'orchestrator' | 'optimizer' | 'media-buyer' | 'risk-guardian' | 'content';
export type EventLevel = 'info' | 'action' | 'warn' | 'error';
export interface EventOpts {
  /** Mesmo aviso (mesma chave) não é gravado de novo dentro da janela. */
  dedupeKey?: string;
  everyHours?: number;
  data?: unknown;
}

/** Grava uma atividade do agente. Devolve false quando o aviso foi suprimido por já ter sido dado na janela. */
export async function agentEvent(siteId: string | null, agent: AgentName, level: EventLevel, message: string, o: EventOpts = {}): Promise<boolean> {
  if (o.dedupeKey) {
    const recent = await one<{ id: string }>(
      `SELECT id::text FROM arb_agent_events WHERE site_id IS NOT DISTINCT FROM $1::bigint AND dedupe_key = $2 AND message = $3
          AND created_at > now() - make_interval(hours => $4) LIMIT 1`,
      [siteId, o.dedupeKey, message, o.everyHours ?? 24]);
    if (recent) return false;
  }
  await q(`INSERT INTO arb_agent_events (site_id, agent, level, message, data, dedupe_key) VALUES ($1, $2, $3, $4, $5, $6)`,
    [siteId, agent, level, message.slice(0, 2000), o.data == null ? null : JSON.stringify(o.data), o.dedupeKey ?? null]);
  return true;
}

/**
 * 0.18.44 · Aviso na central de avisos da Agência (Skill Notificador). Mesmo aviso (mesma chave) não se repete dentro
 * da janela. Devolve false quando foi suprimido.
 */
export async function notify(siteId: string | null, source: AgentName, severity: 'info' | 'warn' | 'critical', title: string, message: string,
  o: { link?: string; dedupeKey?: string; everyHours?: number; /** 0.18.46: só esta pessoa vê o aviso (vazio = todos) */ userId?: string | null } = {}): Promise<boolean> {
  if (o.dedupeKey) {
    const recent = await one(`SELECT 1 FROM arb_notifications WHERE site_id IS NOT DISTINCT FROM $1::bigint AND dedupe_key = $2 AND created_at > now() - make_interval(hours => $3) LIMIT 1`,
      [siteId, o.dedupeKey, o.everyHours ?? 24]);
    if (recent) return false;
  }
  await q(`INSERT INTO arb_notifications (site_id, source, severity, title, message, link, dedupe_key, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [siteId, source, severity, title.slice(0, 200), message.slice(0, 2000), o.link ?? (siteId ? `/agencia/sites/${siteId}` : null), o.dedupeKey ?? null, o.userId ?? null]);
  return true;
}

/** Despesa de IA do site no mês corrente (US$): o maior entre o faturado (chega com atraso) e o estimado pelas chamadas. */
export async function aiSpendThisMonth(siteId: string): Promise<number> {
  const r = await one<{ billed: number; est: number }>(`
    SELECT COALESCE((SELECT sum(amount_usd) FROM arb_api_costs WHERE site_id = $1 AND date >= date_trunc('month', now() AT TIME ZONE 'UTC')::date), 0)::float AS billed,
           COALESCE((SELECT sum(est_cost_usd) FROM arb_api_calls WHERE site_id = $1 AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'), 0)::float AS est`, [siteId]);
  return Math.max(r?.billed ?? 0, r?.est ?? 0);
}

/** Conta de anúncio do site importada na sincronização da Meta do Pluto (sem ela não há custo nem receita por campanha). */
export async function syncedMetaAccount(adAccountId: string | null): Promise<{ id: string; name: string; status: string | null; currency: string; lastSyncAt: Date | null } | null> {
  if (!adAccountId) return null;
  return one(`SELECT id::text, name, status, currency, last_sync_at AS "lastSyncAt" FROM integration_accounts WHERE provider = 'meta' AND external_id = $1 AND imported LIMIT 1`, [adAccountId]);
}

export const brl = (v: number) => `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const pct = (v: number | null) => (v == null ? '—' : `${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`);
export const ddmm = (iso: string) => iso.split('-').reverse().join('/');
