/**
 * 0.18.35 · Agência Autônoma — quiz do rewarded por LP (Skill "rewarded-quiz"). Montado dentro de /agency.
 * Ler: quem tem a flag da Agência. Criar, gerar, editar e mudar a situação: também o papel SuperAdmin.
 *
 *  GET    /agency/sites/:id/rewarded             quizzes do site (com a conferência das regras da Publeno e o roteiro)
 *  POST   /agency/sites/:id/rewarded             cria um rascunho em branco para uma LP { lpUrl }
 *  POST   /agency/sites/:id/rewarded/generate    rascunho pela IA { lpUrl, notes?, quizId? } (quizId = refazer um existente)
 *  POST   /agency/sites/:id/rewarded/metrics     lê o funil das LPs no Journey 360 da Publeno (MCP, só leitura)
 *  PUT    /agency/rewarded/:qid                  salva a configuração { config } (quiz ativo volta para "review")
 *  PUT    /agency/rewarded/:qid/status           draft | review | active | archived
 *  DELETE /agency/rewarded/:qid                  apaga um rascunho ou um arquivado
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { conflict, HttpError, notFound, parse } from '../lib/http.js';
import { checkQuiz, lpOf, newId, normPath, pasteSheet, QUIZ_LIMITS, quizConfigSchema, toPublenoPayload, type QuizConfig } from '../services/rewardedQuiz.js';
import { generateQuiz } from '../services/rewardedQuizAi.js';
import { fetchPublenoDomains, publenoToken } from '../services/sync/publeno.js';
import { journeyArticles } from '../services/sync/publenoMcp.js';
import { normHost } from '../services/sync/common.js';

export const rewardedRouter = Router();

const superAdminOnly = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.role === 'superadmin' ? next() : next(new HttpError(403, 'superadmin_only', 'Só o SuperAdmin pode alterar o quiz do rewarded.'));
const id = z.string().regex(/^\d+$/, 'id inválido');

interface Row {
  id: string; site_id: string; lp_url: string; lp_path: string; config: QuizConfig; status: 'draft' | 'review' | 'active' | 'archived';
  source: 'manual' | 'ai'; skill_version: number | null; ai_model: string | null; ai_rationale: string | null;
  metrics: unknown; metrics_at: string | null; activated_at: string | null; activated_by_name: string | null; created_at: string; updated_at: string;
}
const ROW_SQL = `
  SELECT r.id::text, r.site_id::text, r.lp_url, r.lp_path, r.config, r.status, r.source, r.skill_version, r.ai_model, r.ai_rationale,
         r.metrics, r.metrics_at, r.activated_at, u.name AS activated_by_name, r.created_at, r.updated_at
    FROM arb_rewarded_quizzes r LEFT JOIN users u ON u.id = r.activated_by`;

const rawPath = (url: string) => { try { return new URL(url).pathname || '/'; } catch { return '/'; } };
function view(r: Row) {
  const cfg = quizConfigSchema.parse(r.config);
  return {
    id: r.id, siteId: r.site_id, lpUrl: r.lp_url, lpPath: r.lp_path, status: r.status, source: r.source,
    config: cfg, check: checkQuiz(cfg), sheet: pasteSheet(cfg, rawPath(r.lp_url)), publenoPayload: toPublenoPayload(cfg, rawPath(r.lp_url)),
    skillVersion: r.skill_version, aiModel: r.ai_model, aiRationale: r.ai_rationale,
    metrics: r.metrics, metricsAt: r.metrics_at, activatedAt: r.activated_at, activatedBy: r.activated_by_name, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

async function siteOf(siteId: string) {
  const s = await one<{ id: string; hostname: string; publeno_domain_id: string | null }>(
    `SELECT s.id::text, d.hostname, d.publeno_domain_id::text FROM arb_sites s JOIN domains d ON d.id = s.domain_id WHERE s.id = $1`, [siteId]);
  if (!s) throw notFound('Site da Agência não encontrado.');
  return s;
}
async function quizOf(qid: string) {
  const r = await one<Row>(`${ROW_SQL} WHERE r.id = $1`, [qid]);
  if (!r) throw notFound('Quiz não encontrado.');
  return r;
}
function lpOrThrow(url: string, hostname: string) {
  try { return lpOf(url, hostname); } catch (e) { throw new HttpError(422, 'invalid_lp', (e as Error).message); }
}
/** A LP já tem um quiz em uso (o índice único parcial também garante). */
async function assertFreeLp(siteId: string, path: string, exceptId?: string) {
  const other = await one(`SELECT id FROM arb_rewarded_quizzes WHERE site_id = $1 AND lp_path = $2 AND status <> 'archived' AND ($3::bigint IS NULL OR id <> $3::bigint)`, [siteId, path, exceptId ?? null]);
  if (other) throw conflict('duplicate_lp', 'Esta LP já tem um quiz em uso. Edite o existente ou arquive-o antes.');
}

const blankConfig = (rawP: string): QuizConfig => {
  const taken = new Set<string>();
  return quizConfigSchema.parse({
    config_name: `pluto-${rawP.replace(/^\/+|\/+$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 60) || 'home'}`,
    questions: [{ id: newId('q', taken), question: '', alternatives: [{ id: newId('a', taken), text: '', goto: '', url: '' }, { id: newId('a', taken), text: '', goto: '', url: '' }] }],
  });
};

rewardedRouter.get('/sites/:id/rewarded', async (req, res) => {
  const site = await siteOf(parse(id, req.params.id));
  const rows = await q<Row>(`${ROW_SQL} WHERE r.site_id = $1 ORDER BY (r.status = 'archived'), r.updated_at DESC`, [site.id]);
  res.json({ hostname: site.hostname, limits: QUIZ_LIMITS, quizzes: rows.map(view) });
});

rewardedRouter.post('/sites/:id/rewarded', superAdminOnly, async (req, res) => {
  const site = await siteOf(parse(id, req.params.id));
  const b = parse(z.object({ lpUrl: z.string().trim().min(8).max(2000) }), req.body);
  const lp = lpOrThrow(b.lpUrl, site.hostname);
  await assertFreeLp(site.id, lp.path);
  const r = await one<{ id: string }>(`INSERT INTO arb_rewarded_quizzes (site_id, lp_url, lp_path, config, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id::text`,
    [site.id, lp.url, lp.path, JSON.stringify(blankConfig(lp.rawPath)), req.user!.id]);
  res.status(201).json(view(await quizOf(r!.id)));
});

rewardedRouter.post('/sites/:id/rewarded/generate', superAdminOnly, async (req, res) => {
  const site = await siteOf(parse(id, req.params.id));
  const b = parse(z.object({ lpUrl: z.string().trim().min(8).max(2000).optional(), notes: z.string().max(1000).optional(), quizId: id.optional() }), req.body);
  const existing = b.quizId ? await quizOf(b.quizId) : null;
  if (existing && existing.site_id !== site.id) throw notFound('Quiz não encontrado.');
  if (existing?.status === 'archived') throw conflict('archived', 'Este quiz está arquivado. Volte-o para rascunho antes de refazer.');
  const lpUrl = existing?.lp_url ?? b.lpUrl;
  if (!lpUrl) throw new HttpError(422, 'invalid_input', 'Informe a URL da LP.');
  const lp = lpOrThrow(lpUrl, site.hostname);
  if (!existing) await assertFreeLp(site.id, lp.path);
  const g = await generateQuiz(site.id, lp, b.notes);
  let qid: string;
  if (existing) {
    // refazer um quiz ativo muda o que está na Publeno: volta para "review"
    await q(`UPDATE arb_rewarded_quizzes SET config = $2, source = 'ai', skill_version = $3, ai_model = $4, ai_rationale = $5,
               status = CASE WHEN status = 'active' THEN 'review' ELSE status END, updated_at = now() WHERE id = $1`,
      [existing.id, JSON.stringify(g.config), g.skillVersion, g.model, g.rationale]);
    qid = existing.id;
  } else {
    const r = await one<{ id: string }>(`INSERT INTO arb_rewarded_quizzes (site_id, lp_url, lp_path, config, source, skill_version, ai_model, ai_rationale, created_by)
      VALUES ($1, $2, $3, $4, 'ai', $5, $6, $7, $8) RETURNING id::text`,
      [site.id, lp.url, lp.path, JSON.stringify(g.config), g.skillVersion, g.model, g.rationale, req.user!.id]);
    qid = r!.id;
  }
  res.status(existing ? 200 : 201).json(view(await quizOf(qid)));
});

rewardedRouter.put('/rewarded/:qid', superAdminOnly, async (req, res) => {
  const r = await quizOf(parse(id, req.params.qid));
  if (r.status === 'archived') throw conflict('archived', 'Quiz arquivado: volte-o para rascunho antes de editar.');
  const b = parse(z.object({ config: quizConfigSchema }), req.body);
  await q(`UPDATE arb_rewarded_quizzes SET config = $2, status = CASE WHEN status = 'active' THEN 'review' ELSE status END, updated_at = now() WHERE id = $1`,
    [r.id, JSON.stringify(b.config)]);
  res.json(view(await quizOf(r.id)));
});

const NEXT: Record<Row['status'], Row['status'][]> = {
  draft: ['review', 'archived'],
  review: ['draft', 'active', 'archived'],
  active: ['review', 'archived'],
  archived: ['draft'],
};
rewardedRouter.put('/rewarded/:qid/status', superAdminOnly, async (req, res) => {
  const r = await quizOf(parse(id, req.params.qid));
  const b = parse(z.object({ status: z.enum(['draft', 'review', 'active', 'archived']) }), req.body);
  if (b.status === r.status) { res.json(view(r)); return; }
  if (!NEXT[r.status].includes(b.status)) throw conflict('invalid_transition', `Não dá para passar de "${r.status}" para "${b.status}".`);
  if (b.status === 'review' || b.status === 'active') {
    const c = checkQuiz(quizConfigSchema.parse(r.config));
    if (c.errors.length) throw new HttpError(422, 'invalid_quiz', `Corrija o quiz antes: ${c.errors.join(' · ')}`);
  }
  if (b.status === 'draft' && r.status === 'archived') await assertFreeLp(r.site_id, r.lp_path, r.id);
  await q(`UPDATE arb_rewarded_quizzes SET status = $2,
             activated_by = CASE WHEN $2 = 'active' THEN $3::bigint ELSE activated_by END,
             activated_at = CASE WHEN $2 = 'active' THEN now() ELSE activated_at END,
             updated_at = now() WHERE id = $1`, [r.id, b.status, req.user!.id]);
  res.json(view(await quizOf(r.id)));
});

rewardedRouter.delete('/rewarded/:qid', superAdminOnly, async (req, res) => {
  const r = await quizOf(parse(id, req.params.qid));
  if (r.status !== 'draft' && r.status !== 'archived') throw conflict('in_use', 'Só rascunhos e arquivados podem ser apagados. Arquive o quiz antes.');
  await q(`DELETE FROM arb_rewarded_quizzes WHERE id = $1`, [r.id]);
  res.status(204).end();
});

/** id do domínio na Publeno: o ligado pela integração ou, se faltar, o de mesmo hostname na lista da Publeno. */
async function publenoDomainId(site: { hostname: string; publeno_domain_id: string | null }): Promise<number> {
  if (site.publeno_domain_id) return Number(site.publeno_domain_id);
  const list = await fetchPublenoDomains(await publenoToken());
  const found = list.find((d) => d.host === normHost(site.hostname));
  if (!found || !/^\d+$/.test(found.id)) throw new HttpError(404, 'publeno_domain', `O domínio ${site.hostname} não aparece na conta da Publeno.`);
  return Number(found.id);
}

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
rewardedRouter.post('/sites/:id/rewarded/metrics', async (req, res) => {
  const site = await siteOf(parse(id, req.params.id));
  const b = parse(z.object({ days: z.number().int().min(1).max(90).default(7) }), req.body ?? {});
  const end = new Date();
  const start = new Date(end.getTime() - (b.days - 1) * 86_400_000);
  let data: Awaited<ReturnType<typeof journeyArticles>>;
  try { data = await journeyArticles(await publenoDomainId(site), isoDay(start), isoDay(end)); } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, 'publeno_mcp', (e as Error).message);
  }
  const byPath = new Map(data.articles.map((a) => [normPath(a.path), a]));
  const rows = await q<{ id: string; lp_path: string }>(`SELECT id::text, lp_path FROM arb_rewarded_quizzes WHERE site_id = $1 AND status <> 'archived'`, [site.id]);
  let found = 0;
  for (const r of rows) {
    const a = byPath.get(r.lp_path);
    if (a) found++;
    const m = {
      period: { start: isoDay(start), end: isoDay(end) }, found: !!a, truncated: data.truncated,
      pageViews: a?.page_views ?? 0, visitors: a?.visitors ?? 0, rewardedCompletionPct: a?.rewarded_completion_pct ?? null,
      impressionsPerPv: a?.impressions_per_pv ?? null, avgScrollPct: a?.avg_scroll_pct ?? null,
    };
    await q(`UPDATE arb_rewarded_quizzes SET metrics = $2, metrics_at = now() WHERE id = $1`, [r.id, JSON.stringify(m)]);
  }
  res.json({ updated: rows.length, found, articles: data.articles.length, truncated: data.truncated });
});
