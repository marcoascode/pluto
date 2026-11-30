/**
 * 0.18.20 · Edição de campanhas Google Ads — Etapa 2: CPA/ROAS desejado e orçamento.
 *  - readSettings(): lê do Google a estratégia de lance, a meta (CPA/ROAS) da campanha e dos grupos e o orçamento, e grava
 *    em campaigns/ad_groups. Roda no sync de estrutura (todas as campanhas da conta) e logo depois de cada alteração.
 *  - setTarget(): "mudou um, vai nos dois" — UMA chamada googleAds:mutate atômica com a campanha e todos os grupos ativos.
 *  - setBudget(): campaign_budget.amount_micros.
 * Tudo na moeda da conta, sem conversão. GOOGLE_ADS_EDIT_VALIDATE_ONLY=true faz o Google só validar (nada muda na conta).
 */
import { config } from '../config.js';
import { one, q } from '../db.js';
import { requestJson, SyncError } from './sync/http.js';
import { gaql } from './sync/googleAds.js';

type Ctx = { mcc: string; token: string };
const digits = (s: string) => s.replace(/\D/g, '');

export type TargetKind = 'cpa' | 'roas';
/** Estratégia → campo da meta na campanha (caminho do update_mask e chave no JSON). */
const TARGET_FIELD: Record<string, { kind: TargetKind; mask: string; json: (v: string | number) => Record<string, unknown> }> = {
  MAXIMIZE_CONVERSIONS: { kind: 'cpa', mask: 'maximize_conversions.target_cpa_micros', json: (v) => ({ maximizeConversions: { targetCpaMicros: v } }) },
  TARGET_CPA: { kind: 'cpa', mask: 'target_cpa.target_cpa_micros', json: (v) => ({ targetCpa: { targetCpaMicros: v } }) },
  MAXIMIZE_CONVERSION_VALUE: { kind: 'roas', mask: 'maximize_conversion_value.target_roas', json: (v) => ({ maximizeConversionValue: { targetRoas: v } }) },
  TARGET_ROAS: { kind: 'roas', mask: 'target_roas.target_roas', json: (v) => ({ targetRoas: { targetRoas: v } }) },
};

interface SettingsRow {
  campaign: {
    id: string; advertisingChannelType?: string; biddingStrategyType?: string; biddingStrategy?: string;
    maximizeConversions?: { targetCpaMicros?: string }; targetCpa?: { targetCpaMicros?: string };
    maximizeConversionValue?: { targetRoas?: number }; targetRoas?: { targetRoas?: number };
  };
  campaignBudget?: { resourceName?: string; amountMicros?: string; explicitlyShared?: boolean; period?: string };
}
interface GroupRow { campaign: { id: string }; adGroup: { id: string; targetCpaMicros?: string; targetRoas?: number } }

const num = (v?: string | number | null) => (v === undefined || v === null || v === '' ? null : Number(v));
const pos = (v: number | null) => (v !== null && v > 0 ? v : null);

/** Lê a configuração atual e grava no banco. campaignExtIds vazio = todas as campanhas não removidas da conta. */
export async function readSettings(c: Ctx, accountId: string, customerId: string, campaignExtIds: string[] = []) {
  const only = campaignExtIds.length ? ` AND campaign.id IN (${campaignExtIds.map(digits).filter(Boolean).join(',')})` : '';
  const rows = await gaql<SettingsRow>(c, customerId,
    `SELECT campaign.id, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign.bidding_strategy,
            campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros,
            campaign.maximize_conversion_value.target_roas, campaign.target_roas.target_roas,
            campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared, campaign_budget.period
       FROM campaign WHERE campaign.status != 'REMOVED'${only}`);
  const groups = await gaql<GroupRow>(c, customerId,
    `SELECT campaign.id, ad_group.id, ad_group.target_cpa_micros, ad_group.target_roas
       FROM ad_group WHERE ad_group.status != 'REMOVED' AND campaign.status != 'REMOVED'${only}`);
  for (const { campaign: k, campaignBudget: b } of rows) {
    const cpa = pos(num(k.maximizeConversions?.targetCpaMicros) ?? num(k.targetCpa?.targetCpaMicros));
    const roas = pos(num(k.maximizeConversionValue?.targetRoas) ?? num(k.targetRoas?.targetRoas));
    await q(`UPDATE campaigns SET gads_channel = $3, gads_bidding = $4, gads_portfolio = $5, gads_target_cpa_micros = $6, gads_target_roas = $7,
                    gads_budget_resource = $8, gads_budget_micros = $9, gads_budget_shared = $10, gads_budget_period = $11, gads_settings_at = now()
              WHERE platform = 'google' AND external_id = $1 AND account_id = $2`,
      [String(k.id), accountId, k.advertisingChannelType ?? null, k.biddingStrategyType ?? null, !!k.biddingStrategy, cpa, roas,
        b?.resourceName ?? null, num(b?.amountMicros), b?.explicitlyShared ?? null, b?.period ?? null]);
  }
  for (const g of groups) {
    await q(`UPDATE ad_groups SET gads_target_cpa_micros = $3, gads_target_roas = $4
              WHERE external_id = $1 AND campaign_id = (SELECT id FROM campaigns WHERE platform = 'google' AND external_id = $2 AND account_id = $5)`,
      [String(g.adGroup.id), String(g.campaign.id), pos(num(g.adGroup.targetCpaMicros)), pos(num(g.adGroup.targetRoas)), accountId]);
  }
  return rows.length;
}

/** googleAds:mutate atômico (partialFailure = false: se o Google recusar uma operação, nenhuma é aplicada). */
export async function mutate(c: Ctx, customerId: string, operations: unknown[], partialFailure = false) {
  const url = `${config.api.googleAds}/${config.oauth.googleAdsApiVersion}/customers/${digits(customerId)}/googleAds:mutate`;
  return requestJson<MutateResponse>(url, {
    method: 'POST', retries: 1, timeoutMs: 90_000,
    headers: { Authorization: `Bearer ${c.token}`, 'developer-token': config.oauth.googleAdsDeveloperToken!, 'login-customer-id': c.mcc },
    body: { mutateOperations: operations, partialFailure, validateOnly: config.googleAdsEditValidateOnly },
  });
}
export interface MutateResponse {
  mutateOperationResponses?: Record<string, { resourceName?: string } | undefined>[];
  partialFailureError?: { message?: string; details?: { errors?: { message?: string; location?: { fieldPathElements?: { fieldName?: string; index?: number }[] } }[] }[] };
}
/** partialFailure: índice da operação → mensagem de erro do Google. */
export function partialErrors(r: MutateResponse): Map<number, string> {
  const out = new Map<number, string>();
  for (const d of r.partialFailureError?.details ?? []) for (const e of d.errors ?? []) {
    const i = e.location?.fieldPathElements?.find((f) => f.fieldName === 'mutate_operations')?.index;
    if (typeof i === 'number' && !out.has(i)) out.set(i, e.message ?? 'recusado pelo Google');
  }
  if (!out.size && r.partialFailureError?.message) out.set(-1, r.partialFailureError.message);
  return out;
}
/** resourceName criado/alterado na resposta (campaignCriterionResult, sharedCriterionResult…). */
export const resultResource = (x: Record<string, { resourceName?: string } | undefined> | undefined) => (x ? Object.values(x).find((v) => v?.resourceName)?.resourceName ?? null : null);

/* ---------------- o que pode ser editado ---------------- */
export interface CampaignSettings {
  db_id: string; ext: string; name: string; account_id: string; customer_id: string; currency: string; status: string;
  gads_channel: string | null; gads_bidding: string | null; gads_portfolio: boolean;
  gads_target_cpa_micros: number | null; gads_target_roas: number | null;
  gads_budget_resource: string | null; gads_budget_micros: number | null; gads_budget_shared: boolean | null; gads_budget_period: string | null;
  gads_settings_at: string | null;
}
export const SETTINGS_SQL = `
  SELECT c.id::text AS db_id, c.external_id AS ext, c.name, a.id::text AS account_id, a.external_id AS customer_id, a.currency, c.status,
         c.gads_channel, c.gads_bidding, c.gads_portfolio, c.gads_target_cpa_micros, c.gads_target_roas::float AS gads_target_roas,
         c.gads_budget_resource, c.gads_budget_micros, c.gads_budget_shared, c.gads_budget_period, c.gads_settings_at
    FROM campaigns c JOIN integration_accounts a ON a.id = c.account_id
   WHERE c.platform = 'google'`;

/** Meta de lance editável? null + motivo quando não dá (tooltip na tela). */
export function targetInfo(s: Pick<CampaignSettings, 'gads_bidding' | 'gads_portfolio' | 'gads_target_cpa_micros' | 'gads_target_roas' | 'gads_settings_at'>) {
  const f = s.gads_bidding ? TARGET_FIELD[s.gads_bidding] : undefined;
  if (!s.gads_settings_at) return { kind: null, value: null, editable: false, reason: 'Configuração ainda não lida do Google Ads (aguarde o próximo sync de estrutura).' };
  if (s.gads_portfolio) return { kind: f?.kind ?? null, value: null, editable: false, reason: 'A campanha usa uma estratégia de lance de carteira (compartilhada): edite a meta no Google Ads.' };
  if (!f) return { kind: null, value: null, editable: false, reason: 'A estratégia de lance desta campanha não usa CPA desejado nem ROAS desejado.' };
  const value = f.kind === 'cpa' ? (s.gads_target_cpa_micros ? s.gads_target_cpa_micros / 1e6 : null) : s.gads_target_roas;
  // Maximizar conversões/valor SEM meta: definir a primeira meta muda o comportamento do lance; fica no Google Ads (cuidado nos testes)
  if (value === null) return { kind: f.kind, value: null, editable: false, reason: `A campanha está em ${f.kind === 'cpa' ? 'Maximizar conversões sem CPA desejado' : 'Maximizar valor da conversão sem ROAS desejado'}. Defina a primeira meta no Google Ads.` };
  return { kind: f.kind, value, editable: true, reason: null };
}
export function budgetInfo(s: Pick<CampaignSettings, 'gads_budget_resource' | 'gads_budget_micros' | 'gads_budget_period' | 'gads_settings_at'>) {
  if (!s.gads_settings_at || !s.gads_budget_resource || s.gads_budget_micros === null) return { value: null, editable: false, reason: 'Orçamento ainda não lido do Google Ads.' };
  if (s.gads_budget_period && s.gads_budget_period !== 'DAILY') return { value: s.gads_budget_micros / 1e6, editable: false, reason: 'Orçamento por período (não diário): edite no Google Ads.' };
  return { value: s.gads_budget_micros / 1e6, editable: true, reason: null };
}

/** Grupos ativos da campanha que recebem a mesma meta (regra "campanha e conjunto sempre iguais"). */
async function activeGroups(campaignDbId: string) {
  return q<{ ext: string }>(`SELECT external_id AS ext FROM ad_groups WHERE campaign_id = $1 AND COALESCE(status, 'ENABLED') = 'ENABLED' ORDER BY id`, [campaignDbId]);
}

export interface EditResult { status: 'ok' | 'partial' | 'validated'; note: string | null; response: unknown; groups: number }

/**
 * Nova meta na campanha E em todos os grupos ativos, numa única mutate atômica.
 * Geração de demanda: se o Google recusar a meta nos grupos, grava só na campanha (status 'partial', a tela avisa).
 */
export async function setTarget(c: Ctx, s: CampaignSettings, value: number): Promise<EditResult> {
  const f = TARGET_FIELD[s.gads_bidding ?? ''];
  if (!f) throw new SyncError('config', 'A estratégia de lance desta campanha não usa CPA/ROAS desejado.');
  const cid = digits(s.customer_id);
  // CPA em micros, arredondado ao centavo (o Google recusa frações menores que a unidade da moeda); ROAS com 4 casas
  const v: string | number = f.kind === 'cpa' ? String(Math.round(value * 100) * 10_000) : Math.round(value * 10_000) / 10_000;
  const campaignOp = { campaignOperation: { update: { resourceName: `customers/${cid}/campaigns/${s.ext}`, ...f.json(v) }, updateMask: f.mask } };
  const groups = await activeGroups(s.db_id);
  const groupOps = groups.map((g) => ({ adGroupOperation: {
    update: { resourceName: `customers/${cid}/adGroups/${g.ext}`, ...(f.kind === 'cpa' ? { targetCpaMicros: v } : { targetRoas: v }) },
    updateMask: f.kind === 'cpa' ? 'target_cpa_micros' : 'target_roas' } }));
  const status = config.googleAdsEditValidateOnly ? 'validated' as const : 'ok' as const;
  try {
    const r = await mutate(c, cid, [campaignOp, ...groupOps]);
    return { status, note: null, response: r, groups: groups.length };
  } catch (e) {
    if (!groupOps.length || s.gads_channel !== 'DEMAND_GEN' || !(e instanceof SyncError) || e.code !== 'api') throw e;
    const r = await mutate(c, cid, [campaignOp]);
    return { status: status === 'validated' ? 'validated' : 'partial', note: `O Google não aceita ${f.kind === 'cpa' ? 'CPA' : 'ROAS'} desejado nos grupos desta campanha de Geração de demanda: gravado só na campanha. (${e.message.slice(0, 200)})`, response: r, groups: 0 };
  }
}

export async function setBudget(c: Ctx, s: CampaignSettings, amount: number): Promise<EditResult> {
  if (!s.gads_budget_resource) throw new SyncError('config', 'Orçamento da campanha não encontrado.');
  const micros = String(Math.round(amount * 100) * 10_000);
  const r = await mutate(c, s.customer_id, [{ campaignBudgetOperation: { update: { resourceName: s.gads_budget_resource, amountMicros: micros }, updateMask: 'amount_micros' } }]);
  return { status: config.googleAdsEditValidateOnly ? 'validated' : 'ok', note: null, response: r, groups: 0 };
}

/** Outras campanhas (não removidas) que usam o mesmo orçamento compartilhado. */
export async function budgetSharedWith(resource: string | null, exceptDbId: string) {
  if (!resource) return [];
  return (await q<{ name: string }>(`SELECT name FROM campaigns WHERE gads_budget_resource = $1 AND id <> $2 AND status <> 'REMOVED' ORDER BY name`, [resource, exceptDbId])).map((r) => r.name);
}

export async function loadSettings(dbId: string) {
  return one<CampaignSettings>(`${SETTINGS_SQL} AND c.id = $1`, [dbId]);
}

/* ---------------- colunas da tela Google Ads ---------------- */
export interface GadsColumns {
  currency: string;
  /** unidades da moeda da conta por 1 USD (para a 2ª linha em dólar); null sem cotação */
  usdRate: number | null;
  conversions: number;
  costPerConv: number | null;
  target: { kind: TargetKind | null; value: number | null; editable: boolean; reason: string | null };
  budget: { value: number | null; editable: boolean; reason: string | null; shared: boolean; sharedWith: string[] };
  syncedAt: string | null;
}

/** Custo/Conv do período, meta e orçamento de cada campanha (ids do banco), na moeda da conta. */
export async function gadsColumns(dbIds: string[], from: string, to: string, ratesPerUsd: Record<string, number | null>): Promise<Map<string, GadsColumns>> {
  const out = new Map<string, GadsColumns>();
  if (!dbIds.length) return out;
  const [settings, sums] = await Promise.all([
    q<CampaignSettings>(`${SETTINGS_SQL} AND c.id = ANY($1::bigint[])`, [dbIds]),
    q<{ id: string; cost: number; conv: number }>(`SELECT campaign_id::text AS id, sum(cost)::float AS cost, sum(conversions)::float AS conv
       FROM gads_campaign_daily WHERE campaign_id = ANY($1::bigint[]) AND date BETWEEN $2 AND $3 GROUP BY campaign_id`, [dbIds, from, to]),
  ]);
  const byId = new Map(sums.map((r) => [r.id, r]));
  const shared = new Map<string, string[]>();
  const resources = [...new Set(settings.filter((s) => s.gads_budget_shared && s.gads_budget_resource).map((s) => s.gads_budget_resource!))];
  if (resources.length) {
    const rows = await q<{ resource: string; id: string; name: string }>(`SELECT gads_budget_resource AS resource, id::text, name FROM campaigns WHERE gads_budget_resource = ANY($1::text[]) AND status <> 'REMOVED' ORDER BY name`, [resources]);
    for (const s of settings) if (s.gads_budget_resource && s.gads_budget_shared) shared.set(s.db_id, rows.filter((r) => r.resource === s.gads_budget_resource && r.id !== s.db_id).map((r) => r.name));
  }
  for (const s of settings) {
    const m = byId.get(s.db_id);
    const b = budgetInfo(s);
    out.set(s.db_id, {
      currency: s.currency, usdRate: s.currency === 'USD' ? 1 : ratesPerUsd[s.currency] ?? null,
      conversions: m?.conv ?? 0, costPerConv: m && m.conv > 0 ? m.cost / m.conv : null,
      target: targetInfo(s), budget: { ...b, shared: !!s.gads_budget_shared, sharedWith: shared.get(s.db_id) ?? [] },
      syncedAt: s.gads_settings_at ? new Date(s.gads_settings_at).toISOString() : null,
    });
  }
  return out;
}
