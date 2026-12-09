/**
 * 0.18.31 · Integrações → Publeno (Admin vê; token, moeda e fonte da receita de cada domínio: só SuperAdmin).
 *
 *  GET    /admin/publeno                       conexão, moeda, domínios ligados (com a fonte da receita) e os sem par
 *  PUT    /admin/publeno/connection            { token?, currency }  · valida o token listando os domínios da Publeno
 *  DELETE /admin/publeno/connection            desconecta (o histórico gravado continua)
 *  POST   /admin/publeno/test                  amostra crua dos relatórios de ontem (para conferir os nomes dos campos)
 *  PUT    /admin/publeno/domains/:id           { revenueSource: 'gam' | 'publeno', revenueFrom?: 'YYYY-MM-DD' }
 *         Com revenueFrom no passado (até 90 dias), reprocessa a Publeno desde essa data só para o domínio.
 *  POST   /admin/integrations/publeno/sync     (rota genérica de integrations.ts) "Sincronizar agora"
 *  GET    /admin/publeno/pushes                0.18.84 · histórico dos web pushes enviados pelo Pluto
 *  POST   /admin/publeno/pushes                0.18.84 · envia/agenda um web push (só SuperAdmin; ENVIA de verdade)
 */
import { Router } from 'express';
import { z } from 'zod';
import { one, q } from '../../db.js';
import { HttpError, notFound, parse } from '../../lib/http.js';
import { encrypt } from '../../lib/crypto.js';
import { addDays, today } from '../../lib/dates.js';
import { requireSuperAdmin } from '../../auth/session.js';
import { adminScope } from '../../auth/scope.js';
import { SyncError } from '../../services/sync/http.js';
import { listPushes, sendPush } from '../../services/publenoPush.js';
import { fetchPublenoDomains, fetchPublenoReport, linkPublenoDomains, publenoSettings, publenoToken, runPubleno } from '../../services/sync/publeno.js';

export const publenoAdminRouter = Router();

const ISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');
const fail = (e: unknown): never => {
  if (e instanceof SyncError) throw new HttpError(e.code === 'token' || e.code === 'not_connected' ? 422 : 502, `publeno_${e.code}`, e.message);
  throw e;
};

publenoAdminRouter.get('/publeno', async (req, res) => {
  const c = await one<{ has: boolean; status: string; last_sync_at: string | null; connected_at: string | null; last4: string | null }>(
    `SELECT access_token_enc IS NOT NULL AS has, status, last_sync_at, connected_at, display_name AS last4 FROM integration_connections WHERE provider = 'publeno'`);
  const sc = await adminScope(req);
  const domains = await q<{ id: string; hostname: string; publenoId: string; revenueSource: 'gam' | 'publeno'; revenueFrom: string | null; lastData: string | null }>(`
    SELECT d.id::text, d.hostname, d.publeno_domain_id::text AS "publenoId", d.revenue_source AS "revenueSource", d.revenue_from::text AS "revenueFrom",
           (SELECT max(m.date)::text FROM daily_metrics m WHERE m.source = 'publeno' AND m.domain_id = d.id) AS "lastData"
      FROM domains d
     WHERE d.publeno_domain_id IS NOT NULL ${sc ? 'AND d.id = ANY($1::bigint[])' : ''}
     ORDER BY d.hostname`, sc ? [sc.domainIds] : []);
  res.json({
    connected: !!c?.has, tokenHint: c?.last4 ?? null, status: c?.has ? c.status : 'disconnected', lastSyncAt: c?.last_sync_at ?? null, connectedAt: c?.connected_at ?? null,
    currency: (await publenoSettings()).currency, domains,
  });
});

publenoAdminRouter.put('/publeno/connection', requireSuperAdmin, async (req, res) => {
  const b = parse(z.object({ token: z.string().trim().min(10).max(2000).optional(), currency: z.enum(['USD', 'BRL']).default('USD') }), req.body);
  if (b.token) {
    // valida antes de gravar: o token certo lista os domínios da conta
    const list = await fetchPublenoDomains(b.token).catch(fail);
    await q(`UPDATE integration_connections SET access_token_enc = $1, display_name = $2, status = 'ok', connected_at = now() WHERE provider = 'publeno'`,
      [encrypt(b.token), `…${b.token.slice(-4)}`]);
    await linkPublenoDomains(list);
  } else if (!(await one(`SELECT 1 FROM integration_connections WHERE provider = 'publeno' AND access_token_enc IS NOT NULL`))) {
    throw new HttpError(422, 'token_required', 'Cole o token da API da Publeno.');
  }
  await q(`INSERT INTO app_settings (key, value, updated_at) VALUES ('publeno', $1::jsonb, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [JSON.stringify({ currency: b.currency })]);
  res.json({ ok: true });
});

publenoAdminRouter.delete('/publeno/connection', requireSuperAdmin, async (_req, res) => {
  await q(`UPDATE integration_connections SET access_token_enc = NULL, display_name = NULL, status = 'disconnected' WHERE provider = 'publeno'`);
  res.status(204).end();
});

/** Amostra crua (até 5 linhas de cada relatório de ontem) e os nomes de campo recebidos. */
publenoAdminRouter.post('/publeno/test', async (_req, res) => {
  const token = await publenoToken().catch(fail);
  const day = addDays(today(), -1);
  const dims = ['date', 'idDomain', 'domain', 'country'];
  const metrics = ['revenue', 'impressions', 'clicks', 'responses_served', 'eligible_ad_requests', 'activeViewViewableImpressions', 'session'];
  const [domains, base, kv] = await Promise.all([
    fetchPublenoDomains(token),
    fetchPublenoReport(token, { from: day, to: day, dimensions: dims, metrics }),
    fetchPublenoReport(token, { from: day, to: day, dimensions: dims, metrics, custom: 'key_values' }),
  ]).catch(fail);
  const { linked, unmatched } = await linkPublenoDomains(domains);
  const fields = (rows: Record<string, unknown>[]) => [...new Set(rows.slice(0, 50).flatMap((r) => Object.keys(r)))];
  res.json({
    day, domains: domains.length, linked: linked.size, unmatched,
    base: { rows: base.length, fields: fields(base), sample: base.slice(0, 5) },
    keyValues: { rows: kv.length, fields: fields(kv), sample: kv.slice(0, 5) },
  });
});

publenoAdminRouter.put('/publeno/domains/:id', requireSuperAdmin, async (req, res) => {
  const id = parse(z.string().regex(/^\d+$/), req.params.id);
  const b = parse(z.object({ revenueSource: z.enum(['gam', 'publeno']), revenueFrom: ISO.optional().nullable() }), req.body);
  const t = today();
  const from = b.revenueSource === 'publeno' ? (b.revenueFrom ?? t) : null;
  if (from && (from > t || from < addDays(t, -90))) throw new HttpError(422, 'invalid_from', 'A data de início precisa estar entre hoje e 90 dias atrás.');
  const r = await one<{ id: string }>(`UPDATE domains SET revenue_source = $2, revenue_from = $3 WHERE id = $1 AND publeno_domain_id IS NOT NULL RETURNING id::text`, [id, b.revenueSource, from]);
  if (!r) throw notFound('Domínio não ligado à Publeno.');
  // a partir de uma data passada: reprocessa só este domínio desde lá (em segundo plano; o resultado aparece no domínio)
  if (from && from < t) {
    const close = addDays(t, -4);   // dias até D-4 já fechados (is_final), como no publeno.close
    const run = async () => {
      if (from <= close) await runPubleno({ from, to: close }, true, [id]);
      await runPubleno({ from: from > close ? from : addDays(close, 1), to: t }, false, [id]);
    };
    run().catch((e) => console.error('[publeno] reprocesso do domínio', id, (e as Error).message));
  }
  res.json({ ok: true, reprocessing: !!(from && from < t) });
});

/* 0.18.84 · Web push da Publeno (create_push). Ver services/publenoPush.ts. */
publenoAdminRouter.get('/publeno/pushes', async (_req, res) => {
  res.json({ pushes: await listPushes(50) });
});

publenoAdminRouter.post('/publeno/pushes', requireSuperAdmin, async (req, res) => {
  const b = parse(z.object({
    domainIds: z.array(z.string().regex(/^\d+$/)).min(1).max(50),
    title: z.string().trim().min(1).max(255),
    body: z.string().trim().min(1).max(125),
    link: z.string().trim().url(),
    icon: z.string().trim().url().regex(/^https:\/\//, 'o ícone precisa ser https'),
    scheduleAt: z.string().trim().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/, 'use AAAA-MM-DD HH:MM').nullable().optional(),
    ttlSeconds: z.number().int().min(0).max(2_419_200).nullable().optional(),
    utm: z.boolean().default(true),
  }), req.body);
  const push = await sendPush(req.user!.id, b).catch((e) => { if (e instanceof SyncError) fail(e); throw e; });
  res.status(201).json({ push });
});
