/**
 * 0.18.20 · Edição de campanhas Google Ads pelo dash — Etapa 2: CPA/ROAS desejado e orçamento.
 * Montado em /google-ads com requireGoogleAdsEdit (0.18.61: todo usuário com o módulo Google Ads, sem flag; 2FA ativo para Gestor/Gerente) e
 * requireFreshMfa (código com menos de 15 min para Gestor/Gerente). Aqui ainda se confere, no servidor:
 *  - a campanha está no alcance do usuário (mesma regra das telas: Gestor só nas contas dele — 0.17);
 *  - no máximo GOOGLE_ADS_EDIT_PER_HOUR alterações por usuário por hora;
 *  - tudo vai para gads_changes (quem, quando, antes, depois, resposta do Google, IP), inclusive as recusadas.
 */
import { randomUUID } from 'node:crypto';
import { Router, type Request } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { HttpError, notFound, parse } from '../lib/http.js';
import { config } from '../config.js';
import { allowedDomains, canSeeCampaign } from '../auth/scope.js';
import * as fx from '../services/fx.js';
import { ctx, gaql } from '../services/sync/googleAds.js';
import { SyncError } from '../services/sync/http.js';
import { budgetInfo, gadsColumns, loadSettings, mutate, partialErrors, readSettings, resultResource, setBudget, setTarget, targetInfo, type CampaignSettings, type EditResult, type MutateResponse } from '../services/googleAdsEdit.js';
import { createList, findList, LIST_CHANNELS, LIST_NAME, listCampaigns, parsePlacement, type Account, type Camp, type ParsedPlacement } from '../services/gadsPlacements.js';
import { editTargets } from './placements.js';
import { period } from './metrics.js';

const digits = (s: string) => s.replace(/\D/g, '');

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
  // 0.18.21: uma ação na tela (lote de placements) conta como uma alteração
  const r = await one<{ n: number }>(`SELECT count(DISTINCT COALESCE(batch_id::text, id::text))::int AS n FROM gads_changes WHERE user_id = $1 AND created_at > now() - interval '1 hour'`, [userId]);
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

/* =====================================================================
   0.18.21 · Etapa 3: excluir e adicionar placements
   O escopo vem na query, igual à tela de Placements (?domain=&accounts=&campaigns=&from=&to=); Gestor só nas campanhas dele.
   Cada lote vai com partialFailure: uma campanha que recusa (ex.: tipo que não aceita) não derruba as outras.
   ===================================================================== */
const MAX_PLACEMENTS = 100;
const raws = z.array(z.string().trim().min(1).max(300)).min(1).max(MAX_PLACEMENTS);

interface Op { op: unknown; placement: string; label: string; camp: Camp | null; accountId: string; kind: string }
interface BatchOut { ok: number; already: number; failed: { placement: string; campaign: string | null; error: string }[]; status: 'ok' | 'partial' | 'error' | 'validated' }

function parseAll(list: string[]) {
  const ok = new Map<string, ParsedPlacement>(); const skipped: { raw: string; error: string }[] = [];
  for (const r of list) { const p = parsePlacement(r); if ('error' in p) skipped.push({ raw: r, error: p.error }); else ok.set(p.key, p); }
  return { parsed: [...ok.values()], skipped };
}
async function googleCtx() {
  try { return await ctx(); } catch (e) { throw new HttpError(503, 'google_ads_unavailable', (e as Error).message); }
}
async function logOps(req: Request, batch: string, account: Account, ops: Op[], st: (i: number) => { status: 'ok' | 'error' | 'validated'; resource: string | null; error: string | null }, response: unknown) {
  for (let i = 0; i < ops.length; i++) {
    const o = ops[i], r = st(i);
    await q(`INSERT INTO gads_changes (user_id, user_name, account_id, customer_id, campaign_id, campaign_ext, campaign_name, kind, before_value, after_value, status, google_response, error, ip, placement, resource, batch_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9, $10, $11, $12, $13, $14, $15, $16)`,
      [req.user!.id, req.user!.name, account.id, account.customerId, o.camp?.dbId ?? null, o.camp?.ext ?? null, o.camp?.name ?? null, o.kind,
        JSON.stringify({ placement: o.label }), r.status, i === 0 && response ? JSON.stringify(response).slice(0, 20000) : null, r.error, req.ip ?? null, o.placement, r.resource, batch]);
  }
}
/** Aplica as operações de UMA conta e registra cada uma. */
async function runBatch(req: Request, c: { mcc: string; token: string }, batch: string, account: Account, ops: Op[], out: BatchOut) {
  if (!ops.length) return;
  let r: MutateResponse;
  try { r = await mutate(c, account.customerId, ops.map((o) => o.op), true); }
  catch (e) {
    const msg = (e as Error).message.slice(0, 1000);
    await logOps(req, batch, account, ops, () => ({ status: 'error', resource: null, error: msg }), e instanceof SyncError ? e.body?.slice(0, 1500) : null);
    for (const o of ops) out.failed.push({ placement: o.label, campaign: o.camp?.name ?? null, error: msg });
    return;
  }
  const errs = partialErrors(r);
  const validated = config.googleAdsEditValidateOnly;
  const errFor = (i: number) => errs.get(i) ?? (errs.has(-1) && !resultResource(r.mutateOperationResponses?.[i]) && !(ops[i] as Op & { remove?: string }).remove ? errs.get(-1)! : null);
  await logOps(req, batch, account, ops, (i) => {
    const err = errFor(i);
    if (err) return { status: 'error', resource: null, error: err };
    const o = ops[i] as Op & { remove?: string };
    return { status: validated ? 'validated' : 'ok', resource: o.remove ?? resultResource(r.mutateOperationResponses?.[i]), error: null };
  }, r);
  ops.forEach((o, i) => {
    const err = errFor(i);
    if (!err) out.ok++;
    else if (DUPLICATE.test(err)) out.already++;   // já estava excluído/adicionado: não é falha
    else out.failed.push({ placement: o.label, campaign: o.camp?.name ?? null, error: err });
  });
}
const DUPLICATE = /already exists|duplicate|DUPLICATE/i;
const finish = (out: BatchOut): BatchOut => ({ ...out, status: config.googleAdsEditValidateOnly ? 'validated' : !out.failed.length ? 'ok' : out.ok ? 'partial' : 'error' });

/**
 * Excluir placements. target 'campaigns': nas campanhas indicadas (campaignIds) ou, sem elas, nas campanhas escolhidas
 * onde o placement apareceu no período. target 'list': na lista "Pluto · exclusões" de cada conta (cria se não existir)
 * e liga a lista às campanhas de Display/Vídeo/Geração de demanda da conta que ainda não a têm (Gerente, Admin, SuperAdmin).
 */
googleAdsEditRouter.post('/placements/exclude', async (req, res) => {
  await rateLimit(req.user!.id);
  const b = parse(z.object({ placements: raws, target: z.enum(['campaigns', 'list']), campaignIds: z.array(ext).max(500).optional() }), req.body);
  if (b.target === 'list' && req.user!.role === 'gestor') throw new HttpError(403, 'gads_list_forbidden', 'A lista de exclusão da conta é só para Gerente, Admin e SuperAdmin.');
  const t = await editTargets(req);
  const { parsed, skipped } = parseAll(b.placements);
  if (!parsed.length) throw new HttpError(422, 'no_valid_placements', `Nenhum placement válido. ${skipped.map((x) => `${x.raw}: ${x.error}`).join(' · ')}`.slice(0, 600));
  const c = await googleCtx();
  const batch = randomUUID();
  const out: BatchOut = { ok: 0, already: 0, failed: [], status: 'ok' };

  if (b.target === 'campaigns') {
    let camps: Camp[];
    if (b.campaignIds?.length) {
      camps = t.camps.filter((x) => b.campaignIds!.includes(x.ext));
      if (camps.length !== new Set(b.campaignIds).size) throw notFound('Campanha não encontrada.');
    } else {
      const p = period(req);
      const where = await q<{ cid: string; pl: string }>(`SELECT DISTINCT campaign_id::text AS cid, placement AS pl FROM placement_metrics
        WHERE source = 'google-ads' AND date BETWEEN $1 AND $2 AND campaign_id = ANY($3::bigint[]) AND placement = ANY($4::text[]) AND traffic_impressions > 0`,
        [p.from, p.to, t.camps.map((x) => x.dbId), parsed.flatMap((x) => x.aliases ?? [x.key])]);
      // 0.18.23: app gravado com ou sem "mobileapp::" (histórico antigo) conta como o mesmo placement
      const canon = new Map(parsed.flatMap((x) => (x.aliases ?? [x.key]).map((a) => [a, x.key] as [string, string])));
      const by = new Map<string, Set<string>>();
      for (const w of where) { const k = canon.get(w.pl) ?? w.pl; const s = by.get(k) ?? new Set(); s.add(w.cid); by.set(k, s); }
      for (const acc of t.accounts) {
        const ops: Op[] = [];
        for (const pl of parsed) for (const cp of t.camps.filter((x) => x.accountId === acc.id && by.get(pl.key)?.has(x.dbId)))
          ops.push({ op: { campaignCriterionOperation: { create: { campaign: `customers/${digits(acc.customerId)}/campaigns/${cp.ext}`, negative: true, ...pl.criterion } } }, placement: pl.key, label: pl.label, camp: cp, accountId: acc.id, kind: 'placement_exclude' });
        await runBatch(req, c, batch, acc, ops, out);
      }
      const none = parsed.filter((pl) => !by.has(pl.key));
      for (const pl of none) skipped.push({ raw: pl.label, error: 'não apareceu nas campanhas escolhidas no período' });
      return res.json({ ...finish(out), skipped });
    }
    for (const acc of t.accounts) {
      const ops: Op[] = [];
      for (const pl of parsed) for (const cp of camps.filter((x) => x.accountId === acc.id))
        ops.push({ op: { campaignCriterionOperation: { create: { campaign: `customers/${digits(acc.customerId)}/campaigns/${cp.ext}`, negative: true, ...pl.criterion } } }, placement: pl.key, label: pl.label, camp: cp, accountId: acc.id, kind: 'placement_exclude' });
      await runBatch(req, c, batch, acc, ops, out);
    }
    return res.json({ ...finish(out), skipped });
  }

  // lista de exclusão da conta
  for (const acc of t.accounts) {
    let list: { id: string; resourceName: string } | null;
    try {
      list = await findList(c, acc.customerId);
      if (!list && !config.googleAdsEditValidateOnly) {
        const rn = await createList(c, acc.customerId);
        list = { id: rn.split('/').pop()!, resourceName: rn };
        await logOps(req, batch, acc, [{ op: null, placement: '', label: LIST_NAME, camp: null, accountId: acc.id, kind: 'placement_list_create' }], () => ({ status: 'ok', resource: rn, error: null }), null);
      }
    } catch (e) { for (const pl of parsed) out.failed.push({ placement: pl.label, campaign: `${acc.name} (lista)`, error: (e as Error).message.slice(0, 300) }); continue; }
    if (!list) { out.ok += parsed.length; continue; }   // modo de teste sem a lista criada: nada a validar além do formato
    const ops: Op[] = parsed.map((pl) => ({ op: { sharedCriterionOperation: { create: { sharedSet: list!.resourceName, ...pl.criterion } } }, placement: pl.key, label: pl.label, camp: null, accountId: acc.id, kind: 'placement_exclude_list' }));
    // campanhas da conta (todas, não só as da tela) que aceitam a lista e ainda não a têm — inclui as criadas depois
    const accCamps = await q<{ db_id: string; ext: string; name: string; ch: string | null }>(`SELECT id::text AS db_id, external_id AS ext, name, gads_channel AS ch FROM campaigns WHERE account_id = $1 AND platform = 'google' AND status <> 'REMOVED'`, [acc.id]);
    const attached = await listCampaigns(c, acc.customerId, list.id).catch(() => new Set<string>());
    for (const cp of accCamps.filter((x) => LIST_CHANNELS.has(x.ch ?? '') && !attached.has(x.ext)))
      ops.push({ op: { campaignSharedSetOperation: { create: { campaign: `customers/${digits(acc.customerId)}/campaigns/${cp.ext}`, sharedSet: list.resourceName } } }, placement: '', label: `lista → ${cp.name}`, camp: { dbId: cp.db_id, ext: cp.ext, name: cp.name, accountId: acc.id, channel: cp.ch }, accountId: acc.id, kind: 'placement_list_attach' });
    await runBatch(req, c, batch, acc, ops, out);
  }
  res.json({ ...finish(out), skipped });
});

/** Segmentar (aparecer só neles): critério positivo em todos os grupos ativos de UMA campanha de Display. */
googleAdsEditRouter.post('/placements/target', async (req, res) => {
  await rateLimit(req.user!.id);
  const b = parse(z.object({ placements: raws, campaignId: ext }), req.body);
  const t = await editTargets(req);
  const cp = t.camps.find((x) => x.ext === b.campaignId);
  if (!cp) throw notFound('Campanha não encontrada.');
  if (cp.channel !== 'DISPLAY') throw new HttpError(409, 'gads_target_display_only', 'Adicionar (segmentar) placements só existe em campanhas de Display. Nesta campanha dá apenas para excluir.');
  const { parsed, skipped } = parseAll(b.placements);
  if (!parsed.length) throw new HttpError(422, 'no_valid_placements', `Nenhum placement válido. ${skipped.map((x) => `${x.raw}: ${x.error}`).join(' · ')}`.slice(0, 600));
  const groups = await q<{ ext: string; name: string }>(`SELECT external_id AS ext, name FROM ad_groups WHERE campaign_id = $1 AND COALESCE(status, 'ENABLED') = 'ENABLED' ORDER BY name`, [cp.dbId]);
  if (!groups.length) throw new HttpError(409, 'gads_no_ad_groups', 'A campanha não tem grupos de anúncios ativos.');
  const acc = t.accounts.find((a) => a.id === cp.accountId)!;
  const c = await googleCtx();
  const out: BatchOut = { ok: 0, already: 0, failed: [], status: 'ok' };
  const ops: Op[] = [];
  for (const pl of parsed) for (const g of groups)
    ops.push({ op: { adGroupCriterionOperation: { create: { adGroup: `customers/${digits(acc.customerId)}/adGroups/${g.ext}`, status: 'ENABLED', ...pl.criterion } } }, placement: pl.key, label: `${pl.label} · ${g.name}`, camp: cp, accountId: acc.id, kind: 'placement_target' });
  await runBatch(req, c, randomUUID(), acc, ops, out);
  res.json({ ...finish(out), skipped });
});

/** Desfazer exclusão / remover segmentação. Os critérios vêm da aba (resourceName do Google); o servidor confere o alcance. */
googleAdsEditRouter.post('/placements/remove', async (req, res) => {
  await rateLimit(req.user!.id);
  const b = parse(z.object({ resources: z.array(z.string().regex(/^customers\/\d+\/(campaignCriteria|adGroupCriteria|sharedCriteria)\/\d+~\d+$/, 'critério inválido')).min(1).max(MAX_PLACEMENTS) }), req.body);
  const t = await editTargets(req);
  const out: BatchOut = { ok: 0, already: 0, failed: [], status: 'ok' };
  const per = new Map<string, Op[]>();
  for (const rn of b.resources) {
    const [, cid, coll, pair] = rn.split('/');
    const acc = t.accounts.find((a) => digits(a.customerId) === cid);
    if (!acc) throw notFound('Critério não encontrado.');
    const parent = pair.split('~')[0];
    let camp: Camp | null = null, kind: string;
    if (coll === 'campaignCriteria') {
      camp = t.camps.find((x) => x.accountId === acc.id && x.ext === parent) ?? null;
      if (!camp) throw notFound('Critério não encontrado.');
      kind = 'placement_unexclude';
    } else if (coll === 'adGroupCriteria') {
      const g = await one<{ cid: string }>(`SELECT g.campaign_id::text AS cid FROM ad_groups g JOIN campaigns c ON c.id = g.campaign_id WHERE g.external_id = $1 AND c.account_id = $2`, [parent, acc.id]);
      camp = t.camps.find((x) => x.dbId === g?.cid) ?? null;
      if (!camp) throw notFound('Critério não encontrado.');
      kind = 'placement_untarget';
    } else {
      if (req.user!.role === 'gestor') throw new HttpError(403, 'gads_list_forbidden', 'A lista de exclusão da conta é só para Gerente, Admin e SuperAdmin.');
      kind = 'placement_unexclude_list';
    }
    const opKey = coll === 'campaignCriteria' ? 'campaignCriterionOperation' : coll === 'adGroupCriteria' ? 'adGroupCriterionOperation' : 'sharedCriterionOperation';
    const list = per.get(acc.id) ?? [];
    list.push({ op: { [opKey]: { remove: rn } }, placement: '', label: rn, camp, accountId: acc.id, kind, remove: rn } as Op & { remove: string });
    per.set(acc.id, list);
  }
  const c = await googleCtx();
  const batch = randomUUID();
  for (const [accId, ops] of per) await runBatch(req, c, batch, t.accounts.find((a) => a.id === accId)!, ops, out);
  res.json({ ...finish(out), skipped: [] });
});

/* =====================================================================
   0.18.24 · Pausar / ativar / excluir campanha (menu ao lado do nome, tela Google Ads)
   Mesmas travas das outras edições. Excluir no Google Ads é DEFINITIVO (campanha removida não volta a ativar):
   o corpo precisa repetir o nome da campanha (a tela pede para digitar) e o servidor confere.
   ===================================================================== */
async function changeStatus(req: Request, s: CampaignSettings, kind: 'campaign_pause' | 'campaign_enable' | 'campaign_remove', op: unknown) {
  const c = await googleCtx();
  const before = { status: s.status };
  let r: MutateResponse;
  try { r = await mutate(c, s.customer_id, [op]); }
  catch (e) {
    const msg = (e as Error).message;
    await log(req, s, { kind, before, after: { status: null }, pct: null, status: 'error', error: msg.slice(0, 1000), response: e instanceof SyncError ? e.body?.slice(0, 1500) : undefined });
    throw new HttpError(502, 'google_ads_error', `O Google Ads recusou a alteração: ${msg}`.slice(0, 600));
  }
  if (config.googleAdsEditValidateOnly) {
    await log(req, s, { kind, before, after: { status: null }, pct: null, status: 'validated', response: r });
    return { status: 'validated' as const, campaignStatus: s.status };
  }
  // relê o status no Google e grava no banco (a lista da tela usa campaigns.status)
  let now: string | null = null, readError: string | null = null;
  try {
    const rows = await gaql<{ campaign: { status: string } }>(c, s.customer_id, `SELECT campaign.status FROM campaign WHERE campaign.id = ${digits(s.ext)}`);
    now = rows[0]?.campaign.status ?? (kind === 'campaign_remove' ? 'REMOVED' : null);
    if (now && ['ENABLED', 'PAUSED', 'REMOVED'].includes(now)) await q(`UPDATE campaigns SET status = $2, updated_at = now() WHERE id = $1`, [s.db_id, now]);
  } catch (e) { readError = (e as Error).message; }
  await log(req, s, { kind, before, after: { status: now }, pct: null, status: 'ok', response: r, error: readError && `releitura: ${readError}` });
  return { status: 'ok' as const, campaignStatus: now, readError };
}

googleAdsEditRouter.put('/campaigns/:id/status', async (req, res) => {
  await rateLimit(req.user!.id);
  const s = await editableCampaign(req);
  const b = parse(z.object({ status: z.enum(['ENABLED', 'PAUSED']) }), req.body);
  if (s.status === b.status) throw new HttpError(409, 'gads_same_status', b.status === 'PAUSED' ? 'A campanha já está pausada.' : 'A campanha já está ativa.');
  const op = { campaignOperation: { update: { resourceName: `customers/${digits(s.customer_id)}/campaigns/${s.ext}`, status: b.status }, updateMask: 'status' } };
  res.json(await changeStatus(req, s, b.status === 'PAUSED' ? 'campaign_pause' : 'campaign_enable', op));
});

googleAdsEditRouter.delete('/campaigns/:id', async (req, res) => {
  await rateLimit(req.user!.id);
  const s = await editableCampaign(req);
  const b = parse(z.object({ confirmName: z.string().max(300) }), req.body ?? {});
  if (b.confirmName.trim() !== s.name.trim()) throw new HttpError(422, 'gads_confirm_name', 'Digite o nome da campanha exatamente como aparece para confirmar a exclusão.');
  const op = { campaignOperation: { remove: `customers/${digits(s.customer_id)}/campaigns/${s.ext}` } };
  res.json(await changeStatus(req, s, 'campaign_remove', op));
});
