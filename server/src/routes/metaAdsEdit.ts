/**
 * 0.18.59 · Meta Ads pelo dash: pausar / ativar / excluir campanha, conjunto (ad set) e anúncio — menu à esquerda do
 * nome na tela /meta-ads, como o da tela Google Ads (0.18.24).
 * Montado em /meta-ads com requireMetaAdsEdit (0.18.60: flag can_edit_meta_ads, atribuída só pelo SuperAdmin; 2FA ativo para
 * Gestor/Gerente) e requireFreshMfa (código com menos de 15 min para Gestor/Gerente). Aqui ainda se confere, no servidor:
 *  - o módulo Meta Ads liberado no papel e a campanha no alcance do usuário (mesma regra das telas);
 *  - o conjunto/anúncio pertence à campanha informada;
 *  - no máximo GOOGLE_ADS_EDIT_PER_HOUR alterações por usuário por hora (o mesmo limite do Google Ads);
 *  - excluir exige repetir o nome (a Meta não deixa ativar de novo um objeto excluído);
 *  - tudo vai para meta_changes (quem, quando, antes, depois, resposta da Meta, IP), inclusive as recusadas.
 * Token: a integração de leitura da Meta só tem ads_read. A escrita usa o token de um Perfil do próprio usuário que
 * enxerga a conta de anúncios (Perfis & BMs) e, se não houver, o System User de um site da Agência com essa conta.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { HttpError, notFound, parse } from '../lib/http.js';
import { config } from '../config.js';
import { decrypt } from '../lib/crypto.js';
import { allowedDomains, canSeeCampaign } from '../auth/scope.js';
import { graphGet, graphPost, isMetaPermission, toHttpError } from '../services/metaGraph.js';
import { SyncError } from '../services/sync/http.js';

export const metaAdsEditRouter = Router();

type Level = 'campaign' | 'adset' | 'ad';
type Kind = 'pause' | 'enable' | 'delete';
const ext = z.string().regex(/^\d{1,25}$/, 'id inválido');
const LABEL: Record<Level, string> = { campaign: 'campanha', adset: 'conjunto', ad: 'anúncio' };

interface Target {
  level: Level; ext: string; name: string; status: string | null; dbId: string;
  campaign: { dbId: string; ext: string; name: string }; accountDbId: string; adAccount: string;
}

/** Campanha Meta no alcance do usuário (404 se não existir ou estiver fora — não revela que existe) e, se pedido, o conjunto/anúncio dela. */
async function target(req: Request, level: Level): Promise<Target> {
  if (!req.user!.permissions.includes('campaigns.meta.view')) throw new HttpError(403, 'forbidden_module', 'Este módulo não está liberado para o seu usuário.');
  const cid = parse(ext, req.params.cid);
  const c = await one<{ db_id: string; domain_id: string; name: string; status: string; account_db_id: string; ad_account: string }>(`
    SELECT c.id::text AS db_id, COALESCE(c.domain_id, (SELECT t.id FROM domains t WHERE t.is_technical LIMIT 1))::text AS domain_id, c.name, c.status,
           a.id::text AS account_db_id, a.external_id AS ad_account
      FROM campaigns c JOIN integration_accounts a ON a.id = c.account_id
     WHERE c.platform = 'meta' AND c.external_id = $1`, [cid]);
  const sc = await allowedDomains(req);
  if (!c || !sc.ids.includes(c.domain_id) || !canSeeCampaign(sc, c.db_id, c.domain_id)) throw notFound('Campanha não encontrada.');
  const base = { campaign: { dbId: c.db_id, ext: cid, name: c.name }, accountDbId: c.account_db_id, adAccount: c.ad_account };
  if (level === 'campaign') return { ...base, level, ext: cid, name: c.name, status: c.status, dbId: c.db_id };
  const id = parse(ext, req.params.id);
  const r = level === 'adset'
    ? await one<{ id: string; name: string; status: string | null }>('SELECT id::text, name, status FROM ad_groups WHERE campaign_id = $1 AND external_id = $2', [c.db_id, id])
    : await one<{ id: string; name: string; status: string | null }>('SELECT a.id::text, a.name, a.status FROM ads a JOIN ad_groups g ON g.id = a.ad_group_id WHERE g.campaign_id = $1 AND a.external_id = $2 LIMIT 1', [c.db_id, id]);
  if (!r) throw notFound(level === 'adset' ? 'Conjunto não encontrado.' : 'Anúncio não encontrado.');
  return { ...base, level, ext: id, name: r.name, status: r.status, dbId: r.id };
}

async function rateLimit(userId: string) {
  const r = await one<{ n: number }>(`SELECT count(*)::int AS n FROM meta_changes WHERE user_id = $1 AND created_at > now() - interval '1 hour'`, [userId]);
  if ((r?.n ?? 0) >= config.googleAdsEditPerHour)
    throw new HttpError(429, 'meta_rate_limit', `Limite de ${config.googleAdsEditPerHour} alterações por hora atingido. Tente de novo mais tarde.`);
}

/** Tokens que podem escrever na conta: Perfis do próprio usuário com a conta sincronizada; depois, System User de site da Agência. */
async function tokensFor(req: Request, adAccount: string): Promise<{ source: string; token: string }[]> {
  const profiles = await q<{ id: string; token_enc: Buffer }>(`
    SELECT p.id::text, p.token_enc FROM meta_profiles p
     WHERE p.user_id = $1 AND p.status <> 'invalid' AND (p.token_expires_at IS NULL OR p.token_expires_at > now())
       AND EXISTS (SELECT 1 FROM meta_profile_assets x WHERE x.profile_id = p.id AND x.kind = 'ad_account' AND x.external_id = $2)
     ORDER BY p.last_synced_at DESC NULLS LAST`, [req.user!.id, adAccount]);
  const sites = await q<{ id: string; meta_token_enc: Buffer }>(`SELECT id::text, meta_token_enc FROM arb_sites WHERE meta_token_enc IS NOT NULL AND regexp_replace(meta_ad_account_id, '^act_', '') = $1`, [adAccount]);
  return [...profiles.map((p) => ({ source: `profile:${p.id}`, token: decrypt(p.token_enc) })), ...sites.map((s) => ({ source: `site:${s.id}`, token: decrypt(s.meta_token_enc) }))];
}

/** effective_status da Meta → status da lista de campanhas (mesma regra do sync). */
const campStatus = (s: string) => /PAUSED|INACTIVE/i.test(s) ? 'PAUSED' : /DELETED|ARCHIVED/i.test(s) ? 'REMOVED' : 'ENABLED';

async function log(req: Request, t: Target, kind: Kind, e: { after: unknown; status: 'ok' | 'error'; source?: string | null; response?: unknown; error?: string | null }) {
  await q(`INSERT INTO meta_changes (user_id, user_name, account_id, ad_account, campaign_id, campaign_ext, campaign_name, level, object_ext, object_name, kind, before_value, after_value, status, token_source, meta_response, error, ip)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
    [req.user!.id, req.user!.name, t.accountDbId, t.adAccount, t.campaign.dbId, t.campaign.ext, t.campaign.name, t.level, t.ext, t.name, kind,
      JSON.stringify({ status: t.status }), JSON.stringify(e.after), e.status, e.source ?? null, e.response === undefined ? null : JSON.stringify(e.response), e.error?.slice(0, 1000) ?? null, req.ip ?? null]);
}

async function change(req: Request, t: Target, kind: Kind) {
  const status = kind === 'pause' ? 'PAUSED' : kind === 'enable' ? 'ACTIVE' : 'DELETED';
  const tokens = await tokensFor(req, t.adAccount);
  if (!tokens.length) {
    const msg = `Nenhum Perfil seu enxerga a conta de anúncios ${t.adAccount}. Conecte (ou sincronize) em Perfis & BMs um Perfil com acesso "Gerenciar campanhas" nessa conta.`;
    await log(req, t, kind, { after: { status: null }, status: 'error', error: msg });
    throw new HttpError(422, 'meta_no_token', msg);
  }
  // tenta cada token; só passa para o próximo quando a Meta recusa por permissão/token (a alteração não aconteceu)
  let used: { source: string; token: string } | null = null, r: unknown, last: unknown;
  for (const tk of tokens) {
    try { r = await graphPost(tk.token, t.ext, { status }); used = tk; break; }
    catch (e) { last = e; if (!(isMetaPermission(e) || (e instanceof SyncError && (e.code === 'token' || /\(#190\)/.test(e.message))))) break; }
  }
  if (!used) {
    const msg = (last as Error)?.message ?? 'erro desconhecido';
    await log(req, t, kind, { after: { status: null }, status: 'error', error: msg, response: last instanceof SyncError ? last.body?.slice(0, 1500) : undefined });
    const h = toHttpError(last);
    throw new HttpError(h.status, h.code, `A Meta recusou a alteração: ${h.message}`.slice(0, 600));
  }
  // relê na Meta e grava no banco (a lista da tela usa campaigns.status / ad_groups.status / ads.status)
  let now: string | null = null, readError: string | null = null;
  try {
    const g = await graphGet<{ status?: string; effective_status?: string }>(used.token, t.ext, { fields: 'status,effective_status' });
    now = g.effective_status ?? g.status ?? null;
  } catch (e) { readError = (e as Error).message; if (kind === 'delete') now = 'DELETED'; }
  if (now) {
    if (t.level === 'campaign') await q(`UPDATE campaigns SET status = $2, updated_at = now() WHERE id = $1`, [t.dbId, campStatus(now)]);
    else await q(`UPDATE ${t.level === 'adset' ? 'ad_groups' : 'ads'} SET status = $2 WHERE id = $1`, [t.dbId, now]);
  }
  await log(req, t, kind, { after: { status: now }, status: 'ok', source: used.source, response: r, error: readError && `releitura: ${readError}` });
  return { status: 'ok' as const, metaStatus: now, readError };
}

const isPaused = (s: string | null) => (s ?? '').toUpperCase() === 'PAUSED';
const isRemoved = (s: string | null) => /REMOVED|DELETED|ARCHIVED/i.test(s ?? '');

const PATHS: [Level, string][] = [['campaign', '/campaigns/:cid'], ['adset', '/campaigns/:cid/adsets/:id'], ['ad', '/campaigns/:cid/ads/:id']];
for (const [level, path] of PATHS) {
  metaAdsEditRouter.put(`${path}/status`, async (req, res) => {
    await rateLimit(req.user!.id);
    const t = await target(req, level);
    const b = parse(z.object({ status: z.enum(['ACTIVE', 'PAUSED']) }), req.body);
    if (isRemoved(t.status)) throw new HttpError(409, 'meta_removed', `O ${LABEL[level]} foi excluído e não pode mais ser alterado.`);
    if (b.status === 'PAUSED' && isPaused(t.status)) throw new HttpError(409, 'meta_same_status', `O ${LABEL[level]} já está pausado.`);
    if (b.status === 'ACTIVE' && !isPaused(t.status)) throw new HttpError(409, 'meta_same_status', `O ${LABEL[level]} já está ativo.`);
    res.json(await change(req, t, b.status === 'PAUSED' ? 'pause' : 'enable'));
  });
  metaAdsEditRouter.delete(path, async (req, res) => {
    await rateLimit(req.user!.id);
    const t = await target(req, level);
    const b = parse(z.object({ confirmName: z.string().max(300) }), req.body ?? {});
    if (isRemoved(t.status)) throw new HttpError(409, 'meta_removed', `O ${LABEL[level]} já foi excluído.`);
    if (b.confirmName.trim() !== t.name.trim()) throw new HttpError(422, 'meta_confirm_name', `Digite o nome do ${LABEL[level]} exatamente como aparece para confirmar a exclusão.`);
    res.json(await change(req, t, 'delete'));
  });
}
