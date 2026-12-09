/**
 * 0.18.86 · Agência Autônoma — Fluxo de boas-vindas e Opt-in personalizado do web push (publicação manual na Publeno).
 * Montado dentro de /agency. Ler: quem tem a flag da Agência. Criar, gerar, editar, mudar situação e apagar: SuperAdmin.
 *
 *  GET    /agency/sites/:id/push            rascunhos e publicados do site (com o roteiro e os avisos) e a lista de exclusão
 *  PUT    /agency/sites/:id/push/settings   0.18.87 · { linkExclusions } categorias/caminhos que os links do push não usam
 *  POST   /agency/sites/:id/push            rascunho em branco { kind }
 *  POST   /agency/sites/:id/push/generate   rascunho pela IA { kind, url?, notes?, messages? }
 *  PUT    /agency/push/:pid                 salva { name, config } (publicado volta para rascunho: precisa publicar de novo)
 *  PUT    /agency/push/:pid/status          draft | published | archived (published = "configurei na Publeno")
 *  DELETE /agency/push/:pid                 apaga um rascunho ou um arquivado
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { HttpError, notFound, parse } from '../lib/http.js';
import { blankConfig, check, generateAsset, KIND_LABEL, parseConfig, PUSH_KINDS, setSiteExclusions, sheet, siteExclusions, type PushKind } from '../services/pushAssets.js';

export const pushAssetsRouter = Router();

const superAdminOnly = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.role === 'superadmin' ? next() : next(new HttpError(403, 'superadmin_only', 'Só o SuperAdmin pode alterar o web push da Agência.'));
const id = z.string().regex(/^\d+$/, 'id inválido');
const kind = z.enum(PUSH_KINDS);

interface Row {
  id: string; site_id: string; hostname: string; kind: PushKind; name: string; config: unknown; status: 'draft' | 'published' | 'archived';
  source: 'manual' | 'ai'; ai_model: string | null; ai_rationale: string | null; published_at: string | null; published_by_name: string | null;
  created_at: string; updated_at: string;
}
const ROW_SQL = `
  SELECT a.id::text, a.site_id::text, d.hostname, a.kind, a.name, a.config, a.status, a.source, a.ai_model, a.ai_rationale,
         a.published_at, u.name AS published_by_name, a.created_at, a.updated_at
    FROM arb_push_assets a JOIN arb_sites s ON s.id = a.site_id JOIN domains d ON d.id = s.domain_id
    LEFT JOIN users u ON u.id = a.published_by`;

function view(r: Row, excl: string[] = []) {
  const c = parseConfig(r.kind, r.config);
  return {
    id: r.id, siteId: r.site_id, kind: r.kind, name: r.name, config: c, status: r.status, source: r.source,
    aiModel: r.ai_model, aiRationale: r.ai_rationale, publishedAt: r.published_at, publishedBy: r.published_by_name,
    createdAt: r.created_at, updatedAt: r.updated_at,
    sheet: sheet(r.kind, r.name, r.hostname, c), warnings: check(r.kind, r.hostname, c, excl),
  };
}
const load = async (pid: string) => { const r = await one<Row>(`${ROW_SQL} WHERE a.id = $1`, [pid]); if (!r) throw notFound('Item de web push não encontrado.'); return r; };
const viewOf = async (pid: string) => { const r = await load(pid); return view(r, await siteExclusions(r.site_id)); };
const siteHost = async (sid: string) => {
  const s = await one<{ hostname: string }>(`SELECT d.hostname FROM arb_sites s JOIN domains d ON d.id = s.domain_id WHERE s.id = $1`, [sid]);
  if (!s) throw notFound('Site da Agência não encontrado.');
  return s.hostname;
};
async function insert(sid: string, k: PushKind, name: string, cfg: unknown, src: 'manual' | 'ai', model: string | null = null, rationale: string | null = null) {
  const r = await one<{ id: string }>(`INSERT INTO arb_push_assets (site_id, kind, name, config, source, ai_model, ai_rationale)
    VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7) RETURNING id::text`, [sid, k, name, JSON.stringify(cfg), src, model, rationale]);
  return viewOf(r!.id);
}

pushAssetsRouter.get('/sites/:id/push', async (req, res) => {
  const sid = parse(id, req.params.id);
  await siteHost(sid);
  const rows = await q<Row>(`${ROW_SQL} WHERE a.site_id = $1 ORDER BY a.kind, (a.status = 'archived'), a.updated_at DESC`, [sid]);
  const excl = await siteExclusions(sid);
  res.json({ assets: rows.map((r) => view(r, excl)), linkExclusions: excl });
});

pushAssetsRouter.put('/sites/:id/push/settings', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  await siteHost(sid);
  const b = parse(z.object({ linkExclusions: z.array(z.string().trim().max(120)).max(30) }), req.body);
  res.json({ linkExclusions: await setSiteExclusions(sid, b.linkExclusions) });
});

pushAssetsRouter.post('/sites/:id/push', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  const b = parse(z.object({ kind }), req.body);
  const host = (await siteHost(sid)).replace(/^www\./, '');
  res.status(201).json(await insert(sid, b.kind, `${host} - ${KIND_LABEL[b.kind]}`, blankConfig(b.kind), 'manual'));
});

pushAssetsRouter.post('/sites/:id/push/generate', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  const b = parse(z.object({ kind, url: z.string().trim().url().max(2000).optional().or(z.literal('')), notes: z.string().max(1000).optional(), messages: z.number().int().min(2).max(10).optional() }), req.body);
  const g = await generateAsset(sid, b.kind, { url: b.url || undefined, notes: b.notes, messages: b.messages }, req.user!.id);
  res.status(201).json(await insert(sid, b.kind, g.name, g.config, 'ai', g.model, g.rationale));
});

pushAssetsRouter.put('/push/:pid', superAdminOnly, async (req, res) => {
  const pid = parse(id, req.params.pid);
  const cur = await load(pid);
  const b = parse(z.object({ name: z.string().trim().min(1).max(80), config: z.unknown() }), req.body);
  let cfg;
  try { cfg = parseConfig(cur.kind, b.config); } catch (e) {
    throw new HttpError(422, 'invalid_config', e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : 'Configuração inválida.');
  }
  // editar o que está publicado: volta para rascunho (o painel da Publeno precisa receber a mudança)
  await q(`UPDATE arb_push_assets SET name = $2, config = $3::jsonb, updated_at = now(),
             status = CASE WHEN status = 'published' THEN 'draft' ELSE status END WHERE id = $1`, [pid, b.name, JSON.stringify(cfg)]);
  res.json(await viewOf(pid));
});

pushAssetsRouter.put('/push/:pid/status', superAdminOnly, async (req, res) => {
  const pid = parse(id, req.params.pid);
  const b = parse(z.object({ status: z.enum(['draft', 'published', 'archived']) }), req.body);
  await load(pid);
  await q(`UPDATE arb_push_assets SET status = $2, updated_at = now(),
             published_at = CASE WHEN $2 = 'published' THEN now() ELSE published_at END,
             published_by = CASE WHEN $2 = 'published' THEN $3::bigint ELSE published_by END WHERE id = $1`, [pid, b.status, req.user!.id]);
  res.json(await viewOf(pid));
});

pushAssetsRouter.delete('/push/:pid', superAdminOnly, async (req, res) => {
  const pid = parse(id, req.params.pid);
  const r = await load(pid);
  if (r.status === 'published') throw new HttpError(409, 'published', 'Arquive antes de apagar: o item está publicado na Publeno.');
  await q(`DELETE FROM arb_push_assets WHERE id = $1`, [pid]);
  res.status(204).end();
});
