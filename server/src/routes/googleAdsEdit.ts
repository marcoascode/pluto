/**
 * 0.18.20 · Edição de campanhas Google Ads pelo dash — Etapa 2: CPA/ROAS desejado e orçamento.
 * Montado em /google-ads com requireGoogleAdsEdit (flag can_edit_google_ads + 2FA ativo para Gestor/Gerente) e
 * requireFreshMfa (código com menos de 15 min para Gestor/Gerente). Aqui ainda se confere, no servidor:
 *  - a campanha está no alcance do usuário (mesma regra das telas: Gestor só nas contas dele — 0.17);
 *  - no máximo GOOGLE_ADS_EDIT_PER_HOUR alterações por usuário por hora;
 *  - tudo vai para gads_changes (quem, quando, antes, depois, resposta do Google, IP), inclusive as recusadas.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { HttpError, notFound, parse } from '../lib/http.js';
import { config } from '../config.js';
import { allowedDomains, canSeeCampaign } from '../auth/scope.js';
import * as fx from '../services/fx.js';
import { ctx } from '../services/sync/googleAds.js';
import { SyncError } from '../services/sync/http.js';
import { budgetInfo, gadsColumns, loadSettings, readSettings, setBudget, setTarget, targetInfo, type CampaignSettings, type EditResult } from '../services/googleAdsEdit.js';

export const googleAdsEditRouter = Router();

const ext = z.string().regex(/^\d{1,20}$/, 'id inválido');

/** Campanha Google do alcance do usuário (404 se não existir ou estiver fora — não revela que existe). */
async function editableCampaign(req: Request): Promise<CampaignSettings> {
  const id = parse(ext, req.params.id);
  const row = await one<{ db_id: string; domain_id: string }>(`
    SELECT c.id::text AS db_id, COALESCE(c.domain_id, (SELECT t.id FROM domains t WHERE t.is_technical LIMIT 1))::text AS domain_id
      FROM campaigns c WHERE c.platform = 'google' AND c.external_id = $1 AND c.status <> 'REMOVED'`, [id]);
  const sc = await allowedDomains(req);
  if (!row || !sc.ids.includes(row.domain_id) || !canSeeCampaign(sc, row.db_id, row.domain_id)) throw notFound('Campanha não encontrada.');
  const s = await loadSettings(row.db_id);
  if (!s) throw notFound('Campanha não encontrada.');
  return s;
}

async function rateLimit(userId: string) {
  const r = await one<{ n: number }>(`SELECT count(*)::int AS n FROM gads_changes WHERE user_id = $1 AND created_at > now() - interval '1 hour'`, [userId]);
  if ((r?.n ?? 0) >= config.googleAdsEditPerHour)
    throw new HttpError(429, 'gads_rate_limit', `Limite de ${config.googleAdsEditPerHour} alterações por hora atingido. Tente de novo mais tarde.`);
}

interface LogEntry { kind: string; before: unknown; after: unknown; pct: number | null; status: 'ok' | 'partial' | 'error' | 'validated'; response?: unknown; error?: string | null }
async function log(req: Request, s: CampaignSettings, e: LogEntry) {
  await q(`INSERT INTO gads_changes (user_id, user_name, account_id, customer_id, campaign_id, campaign_ext, campaign_name, kind, before_value, after_value, change_pct, status, google_response, error, ip)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [req.user!.id, req.user!.name, s.account_id, s.customer_id, s.db_id, s.ext, s.name, e.kind, JSON.stringify(e.before), JSON.stringify(e.after),
      e.pct === null || !Number.isFinite(e.pct) ? null : Math.round(e.pct * 100) / 100, e.status, e.response === undefined ? null : JSON.stringify(e.response), e.error ?? null, req.ip ?? null]);
}
const pctChange = (before: number | null, after: number | null) => (before && after !== null ? ((after - before) / before) * 100 : null);

/** Aplica no Google, relê a campanha e devolve o valor que ficou lá (não o digitado). Erro do Google → 502 com a mensagem. */
async function apply(req: Request, s: CampaignSettings, kind: string, before: number | null, typed: number, run: (c: { mcc: string; token: string }) => Promise<EditResult>, readBack: (n: CampaignSettings) => number | null) {
  let c: { mcc: string; token: string };
  try { c = await ctx(); } catch (e) { throw new HttpError(503, 'google_ads_unavailable', (e as Error).message); }
  let r: EditResult;
  try {
    r = await run(c);
  } catch (e) {
    const msg = (e as Error).message;
    await log(req, s, { kind, before: { value: before }, after: { typed }, pct: pctChange(before, typed), status: 'error', error: msg.slice(0, 1000), response: e instanceof SyncError ? e.body?.slice(0, 1500) : undefined });
    throw new HttpError(502, 'google_ads_error', `O Google Ads recusou a alteração: ${msg}`.slice(0, 600));
  }
  // relê no Google (valor que de fato ficou) — se a releitura falhar, a alteração já foi feita: registra e avisa
  let fresh: CampaignSettings | null = s, readError: string | null = null;
  try { await readSettings(c, s.account_id, s.customer_id, [s.ext]); fresh = await loadSettings(s.db_id); } catch (e) { readError = (e as Error).message; }
  const after = fresh ? readBack(fresh) : null;
  await log(req, s, { kind, before: { value: before }, after: { typed, value: r.status === 'validated' ? null : after, groups: r.groups }, pct: pctChange(before, typed), status: r.status, response: r.response, error: [r.note, readError && `releitura: ${readError}`].filter(Boolean).join(' · ') || null });
  const rates = (await fx.latest()).rates as Record<string, number | null>;
  const cols = (await gadsColumns([s.db_id], '1900-01-01', '1900-01-01', rates)).get(s.db_id) ?? null;
  return { status: r.status, note: r.note, value: after, typed, groups: r.groups, readError, gads: cols };
}

/** CPA desejado (moeda da conta) ou ROAS desejado (razão: 3.5 = 350%) — campanha E todos os grupos ativos, numa chamada atômica. */
googleAdsEditRouter.put('/campaigns/:id/target', async (req, res) => {
  await rateLimit(req.user!.id);
  const s = await editableCampaign(req);
  const t = targetInfo(s);
  if (!t.editable || !t.kind) throw new HttpError(409, 'gads_target_not_editable', t.reason ?? 'Esta campanha não tem meta de lance editável.');
  const b = parse(z.object({ value: t.kind === 'cpa' ? z.number().min(0.01).max(1e7) : z.number().min(0.01).max(1000) }), req.body);
  const out = await apply(req, s, t.kind === 'cpa' ? 'target_cpa' : 'target_roas', t.value, b.value, (c) => setTarget(c, s, b.value), (n) => targetInfo(n).value);
  res.json(out);
});

/** Orçamento diário (moeda da conta). Orçamento compartilhado: a mudança vale para todas as campanhas que o usam (a tela avisa). */
googleAdsEditRouter.put('/campaigns/:id/budget', async (req, res) => {
  await rateLimit(req.user!.id);
  const s = await editableCampaign(req);
  const bi = budgetInfo(s);
  if (!bi.editable) throw new HttpError(409, 'gads_budget_not_editable', bi.reason ?? 'O orçamento desta campanha não é editável pelo dash.');
  const b = parse(z.object({ amount: z.number().min(0.01).max(1e8) }), req.body);
  const out = await apply(req, s, 'budget', bi.value, b.amount, (c) => setBudget(c, s, b.amount), (n) => budgetInfo(n).value);
  res.json(out);
});
