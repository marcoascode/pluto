/**
 * 0.18.35 · 0.18.36 · Agência Autônoma — bloco rewarded por LP (quiz, card ou elemento próprio) e testes de gatilho por nicho.
 * Montado dentro de /agency. Ler: quem tem a flag da Agência. Criar, gerar, editar, mudar situação e decidir: também SuperAdmin.
 *
 *  GET    /agency/sites/:id/rewarded               blocos do site, gatilho padrão e teste em andamento
 *  POST   /agency/sites/:id/rewarded               rascunho em branco { lpUrl, trigger? } (sem trigger = o padrão)
 *  POST   /agency/sites/:id/rewarded/generate      rascunho pela IA { lpUrl, trigger?, notes?, quizId? } (quizId = refazer)
 *  POST   /agency/sites/:id/rewarded/metrics       funil das LPs no Journey 360 da Publeno (MCP, só leitura)
 *  PUT    /agency/rewarded/:qid                    salva a configuração { config } (bloco ativo volta para "review")
 *  PUT    /agency/rewarded/:qid/status             draft | review | active | archived { status, manual? }
 *                                                  0.18.77 (publenoSync "auto"): active envia o bloco à Publeno pela API
 *                                                  e liga; archived desliga lá; manual: true só marca (configurado à mão)
 *  DELETE /agency/rewarded/:qid                    apaga um rascunho ou um arquivado
 *
 *  GET    /agency/rewarded-tests                   testes, gatilhos padrão por nicho/site e padrões da Skill
 *  POST   /agency/rewarded-tests                   cria um teste planejado { niche, siteId?, name?, arms?, travas? }
 *  PUT    /agency/rewarded-tests/:tid              altera o teste (versões e travas só enquanto planejado) e os resultados
 *  PUT    /agency/rewarded-tests/:tid/status       running (inicia) | cancelled
 *  POST   /agency/rewarded-tests/:tid/decide       { winner, note } → decidido; o vencedor vira o gatilho padrão do escopo
 *  DELETE /agency/rewarded-tests/:tid              apaga um teste planejado ou cancelado
 *
 * 0.18.79 (test.publenoAb "auto"): teste no A/B da Publeno roda sozinho (rewardedAbTests.ts): resultados não são lançados
 * à mão, só quiz × card, e decidir ou cancelar na tela encerra os experimentos na Publeno. Blocos de uma LP em
 * experimento ficam travados (sem edição, mudança de situação, refazer ou apagar).
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { conflict, HttpError, notFound, parse } from '../lib/http.js';
import { blankConfig, blockConfigSchema, checkBlock, lpOf, normPath, ownElementHtml, parseConfig, pasteSheet, QUIZ_LIMITS, TRIGGERS, type Trigger } from '../services/rewardedBlock.js';
import { generateBlock, modalDefaults } from '../services/rewardedBlockAi.js';
import { AB_TRIGGERS, defaultTrigger, evaluateTest, recordDecision, testDefaults, type TestRow } from '../services/rewardedTests.js';
import { abTestsMode, closeTestRuns, testRuns, themeStandings } from '../services/rewardedAbTests.js';
import { rewardedSkill } from '../services/rewardedBlockAi.js';
import { themeLabel } from '../services/rewardedBlock.js';
import { themeSettings } from '../services/rewardedCardThemes.js';
import { journeyArticles, publenoDomainId } from '../services/sync/publenoMcp.js';
import { markActive, publenoSyncMode, pushBlock } from '../services/publenoRewarded.js';

export const rewardedRouter = Router();

const superAdminOnly = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.role === 'superadmin' ? next() : next(new HttpError(403, 'superadmin_only', 'Só o SuperAdmin pode alterar o rewarded e os testes.'));
const id = z.string().regex(/^\d+$/, 'id inválido');
const trigger = z.enum(TRIGGERS);
const NICHES = ['jobs', 'courses', 'games', 'other'] as const;

/* ======================= blocos por LP ======================= */
interface Row {
  id: string; site_id: string; lp_url: string; lp_path: string; trigger: Trigger; config: unknown; status: 'draft' | 'review' | 'active' | 'archived';
  source: 'manual' | 'ai'; skill_version: number | null; ai_model: string | null; ai_rationale: string | null;
  metrics: unknown; metrics_at: string | null; activated_at: string | null; activated_by_name: string | null; created_at: string; updated_at: string;
  publeno_config_id: string | null; publeno_state: 'on' | 'off' | null; publeno_synced_at: string | null; publeno_sync_error: string | null; publeno_sync_attempts: number;
  ab_test_id: string | null; ab_test_name: string | null;
}
const ROW_SQL = `
  SELECT r.id::text, r.site_id::text, r.lp_url, r.lp_path, r.trigger, r.config, r.status, r.source, r.skill_version, r.ai_model, r.ai_rationale,
         r.metrics, r.metrics_at, r.activated_at, u.name AS activated_by_name, r.created_at, r.updated_at,
         r.publeno_config_id::text, r.publeno_state, r.publeno_synced_at, r.publeno_sync_error, r.publeno_sync_attempts,
         ab.test_id AS ab_test_id, ab.name AS ab_test_name
    FROM arb_rewarded_blocks r LEFT JOIN users u ON u.id = r.activated_by
    LEFT JOIN LATERAL (SELECT x.test_id::text, t.name FROM arb_rewarded_test_runs x JOIN arb_rewarded_tests t ON t.id = x.test_id
                        WHERE x.status IN ('preparing', 'running') AND x.site_id = r.site_id AND x.lp_path = r.lp_path AND r.status <> 'archived'
                        LIMIT 1) ab ON true`;

const rawPath = (url: string) => { try { return new URL(url).pathname || '/'; } catch { return '/'; } };
function view(r: Row) {
  const cfg = parseConfig(r.config);
  return {
    id: r.id, siteId: r.site_id, lpUrl: r.lp_url, lpPath: r.lp_path, trigger: r.trigger, status: r.status, source: r.source,
    config: cfg, check: checkBlock(cfg), sheet: pasteSheet(cfg, rawPath(r.lp_url)),
    ownElementHtml: cfg.trigger === 'element_custom_user' ? ownElementHtml(cfg) : null,
    skillVersion: r.skill_version, aiModel: r.ai_model, aiRationale: r.ai_rationale,
    metrics: r.metrics, metricsAt: r.metrics_at, activatedAt: r.activated_at, activatedBy: r.activated_by_name, createdAt: r.created_at, updatedAt: r.updated_at,
    publeno: { configId: r.publeno_config_id, state: r.publeno_state, syncedAt: r.publeno_synced_at, error: r.publeno_sync_error, attempts: r.publeno_sync_attempts },
    abTest: r.ab_test_id ? { id: r.ab_test_id, name: r.ab_test_name } : null,
  };
}

async function siteOf(siteId: string) {
  const s = await one<{ id: string; hostname: string; niche: string; languages: string[]; publeno_domain_id: string | null }>(
    `SELECT s.id::text, d.hostname, s.niche, s.languages, d.publeno_domain_id::text FROM arb_sites s JOIN domains d ON d.id = s.domain_id WHERE s.id = $1`, [siteId]);
  if (!s) throw notFound('Site da Agência não encontrado.');
  return s;
}
async function blockOf(qid: string) {
  const r = await one<Row>(`${ROW_SQL} WHERE r.id = $1`, [qid]);
  if (!r) throw notFound('Bloco não encontrado.');
  return r;
}
/** 0.18.79 · LP em experimento do A/B da Publeno: os blocos dela não mudam até o fim do teste. */
function assertUnlocked(r: Row) {
  if (r.ab_test_id) throw conflict('ab_locked', `Este bloco está no teste de gatilho "${r.ab_test_name}" (A/B da Publeno). Ele fica travado até o teste terminar; para liberar, cancele o teste.`);
}
function lpOrThrow(url: string, hostname: string) {
  try { return lpOf(url, hostname); } catch (e) { throw new HttpError(422, 'invalid_lp', (e as Error).message); }
}
/** A LP já tem um bloco deste gatilho em uso (o índice único parcial também garante). */
async function assertFreeLp(siteId: string, path: string, t: Trigger, exceptId?: string) {
  const other = await one(`SELECT id FROM arb_rewarded_blocks WHERE site_id = $1 AND lp_path = $2 AND trigger = $3 AND status <> 'archived' AND ($4::bigint IS NULL OR id <> $4::bigint)`,
    [siteId, path, t, exceptId ?? null]);
  if (other) throw conflict('duplicate_lp', 'Esta LP já tem um bloco deste gatilho em uso. Edite o existente ou arquive-o antes.');
}

/** Teste em andamento que vale para o site (do próprio site ou do nicho inteiro). */
async function runningTestFor(site: { id: string; niche: string }) {
  return one<{ id: string; name: string; arms: Trigger[]; site_id: string | null }>(
    `SELECT id::text, name, arms, site_id::text FROM arb_rewarded_tests WHERE status = 'running' AND niche = $1 AND (site_id = $2 OR site_id IS NULL)
      ORDER BY site_id NULLS LAST LIMIT 1`, [site.niche, site.id]);
}

rewardedRouter.get('/sites/:id/rewarded', async (req, res) => {
  const site = await siteOf(parse(id, req.params.id));
  const rows = await q<Row>(`${ROW_SQL} WHERE r.site_id = $1 ORDER BY (r.status = 'archived'), r.lp_path, r.trigger`, [site.id]);
  res.json({
    hostname: site.hostname, niche: site.niche, limits: QUIZ_LIMITS, publenoSync: await publenoSyncMode(),
    defaultTrigger: await defaultTrigger(site.id, site.niche), runningTest: await runningTestFor(site),
    blocks: rows.map(view),
  });
});

rewardedRouter.post('/sites/:id/rewarded', superAdminOnly, async (req, res) => {
  const site = await siteOf(parse(id, req.params.id));
  const b = parse(z.object({ lpUrl: z.string().trim().min(8).max(2000), trigger: trigger.optional() }), req.body);
  const t = b.trigger ?? (await defaultTrigger(site.id, site.niche)).trigger;
  const lp = lpOrThrow(b.lpUrl, site.hostname);
  await assertFreeLp(site.id, lp.path, t);
  const r = await one<{ id: string }>(`INSERT INTO arb_rewarded_blocks (site_id, lp_url, lp_path, trigger, config, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text`,
    [site.id, lp.url, lp.path, t, JSON.stringify(t === 'element_custom_user' ? blankConfig(t, lp.rawPath) : { ...blankConfig(t, lp.rawPath), ...(await modalDefaults(site.id, site.languages[0])) }), req.user!.id]);
  res.status(201).json(view(await blockOf(r!.id)));
});

rewardedRouter.post('/sites/:id/rewarded/generate', superAdminOnly, async (req, res) => {
  const site = await siteOf(parse(id, req.params.id));
  const b = parse(z.object({ lpUrl: z.string().trim().min(8).max(2000).optional(), trigger: trigger.optional(), notes: z.string().max(1000).optional(), quizId: id.optional() }), req.body);
  const existing = b.quizId ? await blockOf(b.quizId) : null;
  if (existing && existing.site_id !== site.id) throw notFound('Bloco não encontrado.');
  if (existing) assertUnlocked(existing);
  if (existing?.status === 'archived') throw conflict('archived', 'Este bloco está arquivado. Volte-o para rascunho antes de refazer.');
  const lpUrl = existing?.lp_url ?? b.lpUrl;
  if (!lpUrl) throw new HttpError(422, 'invalid_input', 'Informe a URL da LP.');
  const t = existing?.trigger ?? b.trigger ?? (await defaultTrigger(site.id, site.niche)).trigger;
  const lp = lpOrThrow(lpUrl, site.hostname);
  if (!existing) await assertFreeLp(site.id, lp.path, t);
  const g = await generateBlock(site.id, lp, t, b.notes, req.user!.id);
  let qid: string;
  if (existing) {
    // refazer um bloco ativo muda o que está na Publeno: volta para "review"
    await q(`UPDATE arb_rewarded_blocks SET config = $2, source = 'ai', skill_version = $3, ai_model = $4, ai_rationale = $5,
               status = CASE WHEN status = 'active' THEN 'review' ELSE status END, updated_at = now() WHERE id = $1`,
      [existing.id, JSON.stringify(g.config), g.skillVersion, g.model, g.rationale]);
    qid = existing.id;
  } else {
    const r = await one<{ id: string }>(`INSERT INTO arb_rewarded_blocks (site_id, lp_url, lp_path, trigger, config, source, skill_version, ai_model, ai_rationale, created_by)
      VALUES ($1, $2, $3, $4, $5, 'ai', $6, $7, $8, $9) RETURNING id::text`,
      [site.id, lp.url, lp.path, t, JSON.stringify(g.config), g.skillVersion, g.model, g.rationale, req.user!.id]);
    qid = r!.id;
  }
  res.status(existing ? 200 : 201).json(view(await blockOf(qid)));
});

rewardedRouter.put('/rewarded/:qid', superAdminOnly, async (req, res) => {
  const r = await blockOf(parse(id, req.params.qid));
  assertUnlocked(r);
  if (r.status === 'archived') throw conflict('archived', 'Bloco arquivado: volte-o para rascunho antes de editar.');
  const b = parse(z.object({ config: blockConfigSchema }), req.body);
  if (b.config.trigger !== r.trigger) throw new HttpError(422, 'invalid_input', 'O gatilho de um bloco não muda: crie um bloco do outro gatilho para a LP.');
  await q(`UPDATE arb_rewarded_blocks SET config = $2, status = CASE WHEN status = 'active' THEN 'review' ELSE status END, updated_at = now() WHERE id = $1`,
    [r.id, JSON.stringify(b.config)]);
  res.json(view(await blockOf(r.id)));
});

const NEXT: Record<Row['status'], Row['status'][]> = {
  draft: ['review', 'archived'],
  review: ['draft', 'active', 'archived'],
  active: ['review', 'archived'],
  archived: ['draft'],
};
rewardedRouter.put('/rewarded/:qid/status', superAdminOnly, async (req, res) => {
  const r = await blockOf(parse(id, req.params.qid));
  const b = parse(z.object({ status: z.enum(['draft', 'review', 'active', 'archived']), manual: z.boolean().optional() }), req.body);
  if (b.status === r.status) { res.json(view(r)); return; }
  assertUnlocked(r);
  if (!NEXT[r.status].includes(b.status)) throw conflict('invalid_transition', `Não dá para passar de "${r.status}" para "${b.status}".`);
  if (b.status === 'review' || b.status === 'active') {
    const c = checkBlock(parseConfig(r.config));
    if (c.errors.length) throw new HttpError(422, 'invalid_block', `Corrija o bloco antes: ${c.errors.join(' · ')}`);
  }
  if (b.status === 'draft' && r.status === 'archived') await assertFreeLp(r.site_id, r.lp_path, r.trigger, r.id);
  // 0.18.77 · envio automático: ativar = criar/atualizar e ligar na Publeno; arquivar = desligar lá (sem apagar)
  const auto = (await publenoSyncMode()) === 'auto' && !b.manual;
  let warning: string | null = null;
  if (auto && b.status === 'active') {
    try {
      const p = await pushBlock(r.id, true);
      if (p.warnings.length) warning = `Ligado na Publeno com ressalvas: ${p.warnings.join('; ')}.`;
    } catch (e) {
      throw new HttpError(502, 'publeno_sync', `A Publeno não aceitou o bloco: ${(e as Error).message}. Corrija e tente de novo, ou configure à mão pelo roteiro e confirme como configurado à mão.`);
    }
    await markActive(r.id, req.user!.id);
    res.json({ ...view(await blockOf(r.id)), warning });
    return;
  }
  if (auto && b.status === 'archived' && (r.publeno_state === 'on' || (r.publeno_state == null && r.activated_at && !r.publeno_synced_at))) {
    // falha aqui não impede o arquivamento: o job agency.content tenta desligar de novo
    await pushBlock(r.id, false).catch((e) => { warning = `Arquivado, mas a Publeno não desligou o bloco agora (${(e as Error).message}): o Pluto tenta de novo nos próximos minutos.`; });
  }
  await q(`UPDATE arb_rewarded_blocks SET status = $2,
             activated_by = CASE WHEN $2 = 'active' THEN $3::bigint ELSE activated_by END,
             activated_at = CASE WHEN $2 = 'active' THEN now() ELSE activated_at END,
             updated_at = now() WHERE id = $1`, [r.id, b.status, req.user!.id]);
  // 0.18.46: bloco confirmado (ou arquivado) encerra os avisos de "adicione o bloco na Publeno" dele
  if (b.status === 'active' || b.status === 'archived')
    await q(`UPDATE arb_notifications SET read_at = now(), read_by = $2 WHERE read_at IS NULL AND link LIKE $1`, [`%/rewarded?bloco=${r.id}`, req.user!.id]);
  res.json({ ...view(await blockOf(r.id)), warning });
});

rewardedRouter.delete('/rewarded/:qid', superAdminOnly, async (req, res) => {
  const r = await blockOf(parse(id, req.params.qid));
  assertUnlocked(r);
  if (r.status !== 'draft' && r.status !== 'archived') throw conflict('in_use', 'Só rascunhos e arquivados podem ser apagados. Arquive o bloco antes.');
  if (r.publeno_state === 'on') throw conflict('publeno_on', 'O bloco ainda está ligado na Publeno: espere o Pluto desligá-lo (ou desligue no painel) antes de apagar.');
  await q(`DELETE FROM arb_rewarded_blocks WHERE id = $1`, [r.id]);
  res.status(204).end();
});

const isoDay = (d: Date) => d.toISOString().slice(0, 10);
rewardedRouter.post('/sites/:id/rewarded/metrics', async (req, res) => {
  const site = await siteOf(parse(id, req.params.id));
  const b = parse(z.object({ days: z.number().int().min(1).max(90).default(7) }), req.body ?? {});
  const end = new Date();
  const start = new Date(end.getTime() - (b.days - 1) * 86_400_000);
  let data: Awaited<ReturnType<typeof journeyArticles>>;
  try {
    const pid = await publenoDomainId(site);
    if (pid == null) throw new HttpError(404, 'publeno_domain', `O domínio ${site.hostname} não aparece na conta da Publeno.`);
    data = await journeyArticles(pid, isoDay(start), isoDay(end));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, 'publeno_mcp', (e as Error).message);
  }
  const byPath = new Map(data.articles.map((a) => [normPath(a.path), a]));
  const rows = await q<{ id: string; lp_path: string }>(`SELECT id::text, lp_path FROM arb_rewarded_blocks WHERE site_id = $1 AND status <> 'archived'`, [site.id]);
  let found = 0;
  for (const r of rows) {
    const a = byPath.get(r.lp_path);
    if (a) found++;
    // métricas da PÁGINA (somam todos os gatilhos ativos nela); a divisão por versão vem dos resultados do teste
    const m = {
      period: { start: isoDay(start), end: isoDay(end) }, found: !!a, truncated: data.truncated,
      pageViews: a?.page_views ?? 0, visitors: a?.visitors ?? 0, rewardedCompletionPct: a?.rewarded_completion_pct ?? null,
      impressionsPerPv: a?.impressions_per_pv ?? null, avgScrollPct: a?.avg_scroll_pct ?? null,
    };
    await q(`UPDATE arb_rewarded_blocks SET metrics = $2, metrics_at = now() WHERE id = $1`, [r.id, JSON.stringify(m)]);
  }
  res.json({ updated: rows.length, found, articles: data.articles.length, truncated: data.truncated });
});

/* ======================= testes de gatilho por nicho ======================= */
interface TestDbRow extends TestRow {
  id: string; niche: string; site_id: string | null; hostname: string | null; name: string; split_method: string; status: string;
  winner: Trigger | null; decision_note: string | null; notes: string | null; decided_by_name: string | null; created_at: string; updated_at: string;
  max_days: number; auto: boolean;
}
const TEST_SQL = `
  SELECT t.id::text, t.niche, t.site_id::text, d.hostname, t.name, t.arms, t.split_method, t.status, t.min_days, t.min_sessions_per_arm,
         t.min_lift_pct::float, t.max_pps_drop_pct::float, t.min_confidence::float, t.max_days, t.auto, t.results, t.winner, t.decision_note, t.notes, t.started_at, t.ended_at,
         u.name AS decided_by_name, t.created_at, t.updated_at
    FROM arb_rewarded_tests t LEFT JOIN arb_sites s ON s.id = t.site_id LEFT JOIN domains d ON d.id = s.domain_id LEFT JOIN users u ON u.id = t.decided_by`;

/** Cobertura: LPs do escopo e quantas têm um bloco ATIVO de cada versão do teste. */
async function coverage(t: TestDbRow) {
  const rows = await q<{ lp: string; triggers: Trigger[] }>(`
    SELECT b.site_id::text || ':' || b.lp_path AS lp, array_agg(DISTINCT b.trigger) FILTER (WHERE b.status = 'active') AS triggers
      FROM arb_rewarded_blocks b JOIN arb_sites s ON s.id = b.site_id
     WHERE b.status <> 'archived' AND s.niche = $1 AND ($2::bigint IS NULL OR b.site_id = $2::bigint)
     GROUP BY 1`, [t.niche, t.site_id]);
  const complete = rows.filter((r) => t.arms.every((a) => (r.triggers ?? []).includes(a))).length;
  return { lps: rows.length, complete };
}
async function testView(t: TestDbRow) {
  return {
    id: t.id, niche: t.niche, siteId: t.site_id, hostname: t.hostname, name: t.name, arms: t.arms, splitMethod: t.split_method, status: t.status,
    minDays: t.min_days, minSessionsPerArm: t.min_sessions_per_arm, minLiftPct: Number(t.min_lift_pct), maxPagesPerSessionDropPct: Number(t.max_pps_drop_pct),
    results: t.results ?? {}, winner: t.winner, decisionNote: t.decision_note, notes: t.notes, startedAt: t.started_at, endedAt: t.ended_at,
    decidedBy: t.decided_by_name, createdAt: t.created_at, updatedAt: t.updated_at,
    maxDays: t.max_days, minConfidence: Number(t.min_confidence), auto: t.auto,
    evaluation: evaluateTest(t), coverage: await coverage(t), runs: await testRuns(t.id),
  };
}
async function testOf(tid: string) {
  const t = await one<TestDbRow>(`${TEST_SQL} WHERE t.id = $1`, [tid]);
  if (!t) throw notFound('Teste não encontrado.');
  return t;
}

rewardedRouter.get('/rewarded-tests', async (_req, res) => {
  const tests = await q<TestDbRow>(`${TEST_SQL} ORDER BY (t.status = 'running') DESC, (t.status = 'planned') DESC, t.updated_at DESC`);
  const defaults = await q(`
    SELECT r.niche, r.site_id::text AS "siteId", d.hostname, r.trigger, r.test_id::text AS "testId", u.name AS "decidedBy", r.decided_at AS "decidedAt"
      FROM arb_rewarded_defaults r LEFT JOIN arb_sites s ON s.id = r.site_id LEFT JOIN domains d ON d.id = s.domain_id LEFT JOIN users u ON u.id = r.decided_by
     ORDER BY r.niche, d.hostname NULLS FIRST`);
  const sites = await q<{ id: string; hostname: string; niche: string }>(`SELECT s.id::text, d.hostname, s.niche FROM arb_sites s JOIN domains d ON d.id = s.domain_id ORDER BY d.hostname`);
  res.json({ tests: await Promise.all(tests.map(testView)), defaults, sites, skillDefaults: await testDefaults(), abMode: await abTestsMode(), cardThemes: await cardThemeView(sites) });
});

/** 0.18.90 · Modelo do Card da Publeno por site: decisão do torneio (ou andamento) e os números de cada modelo. */
async function cardThemeView(sites: { id: string; hostname: string; niche: string }[]) {
  const p = (await rewardedSkill()).params;
  const decisions = await q<{ site_id: string; status: string; card_theme: string; note: string; decided_at: string; decided_by: string | null }>(`
    SELECT c.site_id::text, c.status, c.card_theme, c.note, c.decided_at, u.name AS decided_by FROM arb_card_theme_decisions c LEFT JOIN users u ON u.id = c.decided_by`);
  const out = [];
  for (const s of sites) {
    const ts = themeSettings(p, s.niche);
    const d = decisions.find((x) => x.site_id === s.id);
    const { standings, since } = await themeStandings(s.id);
    if (!d && !standings.length) continue;
    out.push({
      siteId: s.id, hostname: s.hostname, niche: s.niche, mode: ts.mode, base: ts.base, baseLabel: themeLabel(ts.base),
      candidates: ts.candidates.map((t) => ({ theme: t, label: themeLabel(t) })), since,
      decision: d ? { status: d.status, theme: d.card_theme, label: themeLabel(d.card_theme), note: d.note, decidedAt: d.decided_at, decidedBy: d.decided_by } : null,
      standings,
    });
  }
  return out;
}

/** 0.18.90 · Reabre o torneio de modelos do card de um site (apaga a decisão). */
rewardedRouter.delete('/rewarded-card-themes/:siteId', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.siteId);
  await q(`DELETE FROM arb_card_theme_decisions WHERE site_id = $1`, [sid]);
  res.json({ ok: true });
});

const armsSchema = z.array(trigger).min(2, 'um teste compara pelo menos 2 gatilhos').max(3).refine((a) => new Set(a).size === a.length, 'gatilho repetido');
const gatesSchema = {
  minDays: z.number().int().min(1).max(120).optional(),
  minSessionsPerArm: z.number().int().min(100).max(10_000_000).optional(),
  minLiftPct: z.number().min(0).max(500).optional(),
  maxPagesPerSessionDropPct: z.number().min(0).max(100).optional(),
  maxDays: z.number().int().min(1).max(90).optional(),
  minConfidence: z.number().min(0.8).max(0.99).optional(),
};
/** No A/B da Publeno automático só entram os gatilhos que ela troca numa versão (quiz × card). */
async function assertAbArms(split: string, arms: Trigger[]) {
  if (split === 'publeno_ab' && (await abTestsMode()) === 'auto' && arms.some((a) => !AB_TRIGGERS.includes(a)))
    throw new HttpError(422, 'invalid_input', 'O A/B da Publeno troca só quiz e card (Elemento Customizado): o Elemento próprio depende do HTML da LP. Tire-o das versões ou use outra divisão de tráfego.');
}

rewardedRouter.post('/rewarded-tests', superAdminOnly, async (req, res) => {
  const b = parse(z.object({
    niche: z.enum(NICHES), siteId: id.nullable().optional(), name: z.string().trim().max(120).optional(), arms: armsSchema.optional(),
    splitMethod: z.enum(['publeno_ab', 'pluto_tracker', 'manual']).optional(), notes: z.string().max(2000).optional(), ...gatesSchema,
  }), req.body);
  if (b.siteId) {
    const s = await siteOf(b.siteId);
    if (s.niche !== b.niche) throw new HttpError(422, 'invalid_input', `O site ${s.hostname} é do nicho "${s.niche}".`);
  }
  const d = await testDefaults();
  const split = b.splitMethod ?? 'publeno_ab';
  const arms = b.arms ?? (split === 'publeno_ab' && (await abTestsMode()) === 'auto' ? d.arms.filter((a) => AB_TRIGGERS.includes(a)) : d.arms);
  if (arms.length < 2) throw new HttpError(422, 'invalid_input', 'Escolha pelo menos 2 gatilhos.');
  await assertAbArms(split, arms);
  const r = await one<{ id: string }>(`
    INSERT INTO arb_rewarded_tests (niche, site_id, name, arms, split_method, min_days, min_sessions_per_arm, min_lift_pct, max_pps_drop_pct, max_days, min_confidence, notes, created_by)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id::text`,
    [b.niche, b.siteId ?? null, b.name?.trim() || `Gatilho do rewarded · ${b.niche} · ${arms.join(' × ')}`, arms, split,
      b.minDays ?? d.minDays, b.minSessionsPerArm ?? d.minSessionsPerArm, b.minLiftPct ?? d.minLiftPct, b.maxPagesPerSessionDropPct ?? d.maxPagesPerSessionDropPct,
      b.maxDays ?? d.maxDays, b.minConfidence ?? d.minConfidence, b.notes ?? null, req.user!.id]);
  res.status(201).json(await testView(await testOf(r!.id)));
});

const armResult = z.object({
  sessions: z.number().int().min(0).max(1e10), revenueUsd: z.number().min(0).max(1e9), pageViews: z.number().int().min(0).max(1e11),
  rewards: z.number().int().min(0).max(1e10).nullable().optional(), source: z.string().max(200).nullable().optional(),
});
rewardedRouter.put('/rewarded-tests/:tid', superAdminOnly, async (req, res) => {
  const t = await testOf(parse(id, req.params.tid));
  const b = parse(z.object({
    name: z.string().trim().min(1).max(120).optional(), arms: armsSchema.optional(), splitMethod: z.enum(['publeno_ab', 'pluto_tracker', 'manual']).optional(),
    notes: z.string().max(2000).nullable().optional(), results: z.record(trigger, armResult).optional(), ...gatesSchema,
  }), req.body);
  if (t.status === 'decided' || t.status === 'cancelled') throw conflict('closed', 'Teste encerrado: crie um teste novo.');
  if (t.status === 'running' && (b.arms || b.minDays != null || b.minSessionsPerArm != null || b.minLiftPct != null || b.maxPagesPerSessionDropPct != null || b.splitMethod || b.maxDays != null || b.minConfidence != null))
    throw conflict('running', 'Com o teste em andamento só mudam o nome, as notas e os resultados (mudar versões ou travas invalidaria a comparação).');
  const arms = b.arms ?? t.arms;
  if (b.results && t.split_method === 'publeno_ab' && (await abTestsMode()) === 'auto')
    throw conflict('auto_results', 'Os resultados deste teste vêm do A/B da Publeno: não são lançados à mão.');
  if (b.arms || b.splitMethod) await assertAbArms(b.splitMethod ?? t.split_method, arms);
  if (b.results && Object.keys(b.results).some((k) => !arms.includes(k as Trigger))) throw new HttpError(422, 'invalid_input', 'Resultado de um gatilho que não está no teste.');
  const now = new Date().toISOString();
  const results = b.results ? Object.fromEntries(Object.entries(b.results).map(([k, v]) => [k, { ...v, updatedAt: now }])) : t.results;
  await q(`UPDATE arb_rewarded_tests SET name = $2, arms = $3, split_method = $4, notes = $5, results = $6, min_days = $7, min_sessions_per_arm = $8,
             min_lift_pct = $9, max_pps_drop_pct = $10, max_days = $11, min_confidence = $12, updated_at = now() WHERE id = $1`,
    [t.id, b.name ?? t.name, arms, b.splitMethod ?? t.split_method, b.notes === undefined ? t.notes : b.notes, JSON.stringify(results),
      b.minDays ?? t.min_days, b.minSessionsPerArm ?? t.min_sessions_per_arm, b.minLiftPct ?? t.min_lift_pct, b.maxPagesPerSessionDropPct ?? t.max_pps_drop_pct,
      b.maxDays ?? t.max_days, b.minConfidence ?? t.min_confidence]);
  res.json(await testView(await testOf(t.id)));
});

rewardedRouter.put('/rewarded-tests/:tid/status', superAdminOnly, async (req, res) => {
  const t = await testOf(parse(id, req.params.tid));
  const b = parse(z.object({ status: z.enum(['running', 'cancelled']) }), req.body);
  if (b.status === 'running') {
    if (t.status !== 'planned') throw conflict('invalid_transition', 'Só um teste planejado pode ser iniciado.');
    const other = await one(`SELECT id FROM arb_rewarded_tests WHERE status = 'running' AND niche = $1 AND COALESCE(site_id, 0) = COALESCE($2::bigint, 0)`, [t.niche, t.site_id]);
    if (other) throw conflict('running', 'Já há um teste em andamento neste nicho/site. Decida ou cancele o outro antes.');
    await q(`UPDATE arb_rewarded_tests SET status = 'running', started_at = now(), updated_at = now() WHERE id = $1`, [t.id]);
  } else {
    if (t.status !== 'planned' && t.status !== 'running') throw conflict('invalid_transition', 'Este teste já foi encerrado.');
    await q(`UPDATE arb_rewarded_tests SET status = 'cancelled', ended_at = CASE WHEN started_at IS NULL THEN NULL ELSE now() END, updated_at = now() WHERE id = $1`, [t.id]);
    // 0.18.79 · para os experimentos na Publeno (fica o controle); o que falhar, o job agency.content repete
    await closeTestRuns(t.id).catch((e) => console.error('[rewarded-tests] encerrar experimentos', (e as Error).message));
  }
  res.json(await testView(await testOf(t.id)));
});

rewardedRouter.post('/rewarded-tests/:tid/decide', superAdminOnly, async (req, res) => {
  const t = await testOf(parse(id, req.params.tid));
  const b = parse(z.object({ winner: trigger, note: z.string().trim().min(3, 'registre o motivo da decisão').max(2000), override: z.boolean().optional() }), req.body);
  if (t.status !== 'running') throw conflict('invalid_transition', 'Só um teste em andamento pode ser decidido.');
  if (!t.arms.includes(b.winner)) throw new HttpError(422, 'invalid_input', 'O vencedor precisa ser uma das versões do teste.');
  const ev = evaluateTest(t);
  // decidir contra as travas (ou contra a líder) é possível, mas tem de ser explícito e fica registrado na nota
  if (!b.override && (!ev.ready || ev.suggestedWinner !== b.winner))
    throw new HttpError(422, 'gates_not_met', ev.ready ? `As travas indicam ${ev.suggestedWinner}. Para escolher outro, confirme a decisão manual.` : `Travas ainda não cumpridas: ${ev.gates.filter((g) => !g.ok).map((g) => `${g.label} (${g.detail})`).join(' · ')}.`);
  await recordDecision(t, b.winner, b.override ? `[decisão manual] ${b.note}` : b.note, req.user!.id);
  // 0.18.79 · aplica o vencedor na Publeno em cada LP do teste; o que falhar, o job agency.content repete
  await closeTestRuns(t.id).catch((e) => console.error('[rewarded-tests] aplicar vencedor', (e as Error).message));
  res.json(await testView(await testOf(t.id)));
});

rewardedRouter.delete('/rewarded-tests/:tid', superAdminOnly, async (req, res) => {
  const t = await testOf(parse(id, req.params.tid));
  if (t.status !== 'planned' && t.status !== 'cancelled') throw conflict('in_use', 'Só testes planejados ou cancelados podem ser apagados.');
  await q(`DELETE FROM arb_rewarded_tests WHERE id = $1`, [t.id]);
  res.status(204).end();
});
