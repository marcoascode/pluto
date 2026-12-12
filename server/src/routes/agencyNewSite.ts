/**
 * 0.18.96 · Agência Autônoma → Site do zero (/agencia/site-do-zero).
 * Decisões do projeto (países, idiomas, domínios, verbas, limites de blocos, critérios de sucesso) e a Etapa 1: escolha do nicho.
 * Ler: quem tem a flag da Agência. Criar, alterar, rodar a escolha do nicho e escolher: só o SuperAdmin.
 *
 *  GET    /agency/new-sites                       projetos + listas fixas (países, idiomas, nichos fora de questão, métricas)
 *  POST   /agency/new-sites                       cria um projeto com os valores sugeridos do plano ({ name })
 *  GET    /agency/new-sites/:id                   projeto + relatório de nichos
 *  PUT    /agency/new-sites/:id                   salva as decisões (não durante a pesquisa)
 *  POST   /agency/new-sites/:id/niche-research    confere o formulário e roda a Etapa 1 em segundo plano
 *  POST   /agency/new-sites/:id/choose-niche      escolhe o nicho do relatório ({ candidateId })
 *  DELETE /agency/new-sites/:id                   apaga o projeto
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { one, q } from '../db.js';
import { conflict, HttpError, notFound, parse } from '../lib/http.js';
import {
  combos, credSite, NS_COUNTRIES, NS_DEFAULT_CRITERIA, NS_DEFAULT_LIMITS, NS_EXCLUDED, NS_LANGS, NS_METRICS, releaseStuck, startNicheResearch,
  type BlockLimits, type Criterion,
} from '../services/newSiteModel.js';

export const newSiteRouter = Router();

const superAdminOnly = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.role === 'superadmin' ? next() : next(new HttpError(403, 'superadmin_only', 'Só o SuperAdmin pode alterar os projetos de site do zero.'));
const id = z.string().regex(/^\d+$/, 'id inválido');

const hostname = z.string().trim().toLowerCase().transform((s) => s.replace(/^https?:\/\//, '').replace(/\/.*$/, ''))
  .pipe(z.string().regex(/^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/, 'domínio inválido (ex.: exemplo.com ou teste.exemplo.com)'));
const money = z.number().positive('informe um valor maior que zero').max(10_000_000);
const nul = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === '' ? null : v), t.nullable());

const limits = z.object({
  displayPerPage: z.number().int().min(1, 'ao menos 1 display').max(10),
  paragraphsBetween: z.number().int().min(1).max(20),
  displayAboveFold: z.boolean(),
  interstitialEveryPages: z.number().int().min(1).max(20),
  interstitialPerSession: z.number().int().min(0).max(20),
  interstitialMinSeconds: z.number().int().min(0).max(3600),
});
const criterion = z.object({
  milestone: z.string().trim().min(1, 'informe o marco').max(80),
  metric: z.enum(Object.keys(NS_METRICS) as [string, ...string[]]),
  op: z.enum(['>=', '<=']),
  target: z.number().min(-1000).max(1_000_000),
  onFail: z.string().trim().max(200),
  approver: z.enum(['manual', 'agent']),
});

const planInput = z.object({
  name: z.string().trim().min(1, 'informe o nome').max(120),
  countries: z.array(z.enum(Object.keys(NS_COUNTRIES) as [string, ...string[]])).max(4, 'no máximo 4 países'),
  languages: z.array(z.enum(Object.keys(NS_LANGS) as [string, ...string[]])).max(4),
  pilotDomain: nul(hostname),
  validationDomain: nul(hostname),
  credSiteId: nul(id),
  validationDailyBrl: nul(money), validationTotalBrl: nul(money),
  pilotDailyBrl: nul(money), pilotTotalBrl: nul(money),
  blockLimits: limits,
  criteria: z.array(criterion).max(30),
  extraExcluded: z.array(z.string().trim().min(2).max(60)).max(30),
}).partial();

interface Row {
  id: string; name: string; countries: string[]; languages: string[]; pilot_domain: string | null; validation_domain: string | null; cred_site_id: string | null;
  cred_hostname: string | null; validation_daily_brl: string | null; validation_total_brl: string | null; pilot_daily_brl: string | null; pilot_total_brl: string | null;
  block_limits: Partial<BlockLimits>; criteria: Criterion[]; extra_excluded: string[]; legal_review: string; status: string; research_error: string | null;
  research_started_at: string | null; research_finished_at: string | null; chosen_niche_id: string | null; created_by_name: string | null; created_at: string; updated_at: string;
}
const ROW_SQL = `
  SELECT n.id::text, n.name, n.countries, n.languages, n.pilot_domain, n.validation_domain, n.cred_site_id::text, d.hostname AS cred_hostname,
         n.validation_daily_brl, n.validation_total_brl, n.pilot_daily_brl, n.pilot_total_brl, n.block_limits, n.criteria, n.extra_excluded, n.legal_review,
         n.status, n.research_error, n.research_started_at, n.research_finished_at, n.chosen_niche_id::text, u.name AS created_by_name, n.created_at, n.updated_at
    FROM arb_new_sites n LEFT JOIN arb_sites s ON s.id = n.cred_site_id LEFT JOIN domains d ON d.id = s.domain_id LEFT JOIN users u ON u.id = n.created_by`;

const num = (v: string | null) => (v == null ? null : Number(v));
function view(r: Row) {
  return {
    id: r.id, name: r.name, countries: r.countries, languages: r.languages, pilotDomain: r.pilot_domain, validationDomain: r.validation_domain,
    credSiteId: r.cred_site_id, credHostname: r.cred_hostname,
    validationDailyBrl: num(r.validation_daily_brl), validationTotalBrl: num(r.validation_total_brl), pilotDailyBrl: num(r.pilot_daily_brl), pilotTotalBrl: num(r.pilot_total_brl),
    blockLimits: { ...NS_DEFAULT_LIMITS, ...r.block_limits }, criteria: r.criteria, extraExcluded: r.extra_excluded, legalReview: r.legal_review,
    status: r.status, researchError: r.research_error, researchStartedAt: r.research_started_at, researchFinishedAt: r.research_finished_at,
    chosenNicheId: r.chosen_niche_id, createdByName: r.created_by_name, createdAt: r.created_at, updatedAt: r.updated_at,
    missing: missing(r),
  };
}

/** O que falta no formulário para rodar a escolha do nicho (todas as decisões em aberto respondidas). */
function missing(r: Row): string[] {
  const m: string[] = [];
  if (!r.countries.length) m.push('país');
  if (!r.languages.length) m.push('idioma');
  if (r.countries.length && r.languages.length) {
    const ok = combos(r.countries, r.languages);
    const orphan = r.countries.filter((c) => !ok.some((x) => x.country === c));
    if (!ok.length) m.push('um idioma falado em algum dos países');
    else if (orphan.length) m.push(`um idioma falado em ${orphan.map((c) => NS_COUNTRIES[c]?.name ?? c).join(', ')}`);
  }
  if (!r.pilot_domain) m.push('domínio do piloto');
  if (!r.validation_domain) m.push('domínio do teste de validação');
  if (!r.cred_site_id) m.push('site das credenciais');
  if (r.validation_daily_brl == null || r.validation_total_brl == null) m.push('verba do teste de validação');
  if (r.pilot_daily_brl == null || r.pilot_total_brl == null) m.push('verba do piloto');
  if (r.validation_daily_brl != null && r.validation_total_brl != null && Number(r.validation_total_brl) < Number(r.validation_daily_brl)) m.push('verba total da validação maior ou igual à diária');
  if (r.pilot_daily_brl != null && r.pilot_total_brl != null && Number(r.pilot_total_brl) < Number(r.pilot_daily_brl)) m.push('verba total do piloto maior ou igual à diária');
  if (!r.criteria.length) m.push('ao menos um critério de sucesso');
  return m;
}

async function load(pid: string): Promise<Row> {
  const r = await one<Row>(`${ROW_SQL} WHERE n.id = $1`, [pid]);
  if (!r) throw notFound('Projeto não encontrado.');
  return r;
}

newSiteRouter.get('/new-sites', async (_req, res) => {
  await releaseStuck().catch(() => {});
  const rows = await q<Row & { chosen_niche: string | null; candidates: number }>(`
    SELECT x.*, c.niche AS chosen_niche, (SELECT count(*)::int FROM arb_niche_candidates k WHERE k.new_site_id = x.id::bigint AND NOT k.excluded) AS candidates
      FROM (${ROW_SQL}) x LEFT JOIN arb_niche_candidates c ON c.id = x.chosen_niche_id::bigint ORDER BY x.created_at DESC`);
  res.json({
    projects: rows.map((r) => ({ ...view(r), chosenNiche: r.chosen_niche, candidates: r.candidates })),
    options: {
      countries: Object.entries(NS_COUNTRIES).map(([code, c]) => ({ code, name: c.name, langs: c.langs })),
      languages: Object.entries(NS_LANGS).map(([code, name]) => ({ code, name })),
      excluded: NS_EXCLUDED.map((e) => ({ key: e.key, label: e.label, why: e.why })),
      metrics: Object.entries(NS_METRICS).map(([key, label]) => ({ key, label })),
      defaultCriteria: NS_DEFAULT_CRITERIA, defaultLimits: NS_DEFAULT_LIMITS,
    },
  });
});

newSiteRouter.post('/new-sites', superAdminOnly, async (req, res) => {
  const b = parse(z.object({ name: z.string().trim().min(1, 'informe o nome').max(120) }), req.body);
  const r = await one<{ id: string }>(`INSERT INTO arb_new_sites (name, block_limits, criteria, created_by) VALUES ($1, $2, $3, $4) RETURNING id::text`,
    [b.name, JSON.stringify(NS_DEFAULT_LIMITS), JSON.stringify(NS_DEFAULT_CRITERIA), req.user!.id]);
  res.status(201).json(view(await load(r!.id)));
});

newSiteRouter.get('/new-sites/:id', async (req, res) => {
  const pid = parse(id, req.params.id);
  await releaseStuck().catch(() => {});
  const r = await load(pid);
  const cands = await q<{
    id: string; country: string; language: string; niche: string; description: string | null; seeds: string[]; searches: string | null; bid_high: string | null;
    currency: string | null; trend_pct: string | null; seasonality: string | null; fb_interest: string | null; fb_audience: string | null; fb_audience_scope: string | null;
    special_category: string | null; flags: string[]; score: string | null; excluded: boolean; rank: number | null;
  }>(`SELECT id::text, country, language, niche, description, seeds, searches, bid_high, currency, trend_pct, seasonality, fb_interest, fb_audience, fb_audience_scope,
             special_category, flags, score, excluded, rank
        FROM arb_niche_candidates WHERE new_site_id = $1 ORDER BY country, language, excluded, rank NULLS LAST`, [pid]);
  res.json({
    ...view(r),
    candidates: cands.map((c) => ({
      id: c.id, country: c.country, language: c.language, niche: c.niche, description: c.description, seeds: c.seeds, searches: num(c.searches), bidHigh: num(c.bid_high),
      currency: c.currency, trendPct: num(c.trend_pct), seasonality: num(c.seasonality), fbInterest: c.fb_interest, fbAudience: num(c.fb_audience),
      fbAudienceScope: c.fb_audience_scope, specialCategory: c.special_category, flags: c.flags, score: num(c.score), excluded: c.excluded, rank: c.rank,
    })),
  });
});

const COLS: Record<string, string> = {
  name: 'name', countries: 'countries', languages: 'languages', pilotDomain: 'pilot_domain', validationDomain: 'validation_domain', credSiteId: 'cred_site_id',
  validationDailyBrl: 'validation_daily_brl', validationTotalBrl: 'validation_total_brl', pilotDailyBrl: 'pilot_daily_brl', pilotTotalBrl: 'pilot_total_brl',
  blockLimits: 'block_limits', criteria: 'criteria', extraExcluded: 'extra_excluded',
};

newSiteRouter.put('/new-sites/:id', superAdminOnly, async (req, res) => {
  const pid = parse(id, req.params.id);
  const b = parse(planInput, req.body);
  const cur = await load(pid);
  if (cur.status === 'niche_research') throw conflict('busy', 'A escolha do nicho está rodando. Espere terminar para alterar o projeto.');
  if (b.credSiteId) {
    const s = await credSite(b.credSiteId);
    if (!s) throw new HttpError(422, 'invalid_input', 'credSiteId: site da Agência não encontrado');
  }
  const sets: string[] = [], vals: unknown[] = [pid];
  for (const [k, v] of Object.entries(b)) {
    if (v === undefined || !COLS[k]) continue;
    vals.push(k === 'blockLimits' || k === 'criteria' ? JSON.stringify(v) : v);
    sets.push(`${COLS[k]} = $${vals.length}`);
  }
  if (sets.length) await q(`UPDATE arb_new_sites SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, vals);
  res.json(view(await load(pid)));
});

newSiteRouter.post('/new-sites/:id/niche-research', superAdminOnly, async (req, res) => {
  const pid = parse(id, req.params.id);
  const r = await load(pid);
  if (r.status === 'niche_research') throw conflict('busy', 'A escolha do nicho já está rodando.');
  const m = missing(r);
  if (m.length) throw new HttpError(422, 'incomplete', `Preencha antes: ${m.join(', ')}.`);
  const s = await credSite(r.cred_site_id);
  if (!s?.anthropic_api_key_enc) throw new HttpError(422, 'incomplete', `O site ${s?.hostname ?? 'das credenciais'} não tem a chave do Claude cadastrada.`);
  if (!s.google_ads_customer_id) throw new HttpError(422, 'incomplete', `O site ${s.hostname} não tem o customer ID do Google Ads (Keyword Planner).`);
  const upd = await one(`UPDATE arb_new_sites SET status = 'niche_research', research_error = NULL, research_started_at = now(), research_finished_at = NULL,
                                chosen_niche_id = NULL, updated_at = now()
                          WHERE id = $1 AND status <> 'niche_research' RETURNING id`, [pid]);
  if (!upd) throw conflict('busy', 'A escolha do nicho já está rodando.');
  startNicheResearch(pid);
  res.status(202).json(view(await load(pid)));
});

newSiteRouter.post('/new-sites/:id/choose-niche', superAdminOnly, async (req, res) => {
  const pid = parse(id, req.params.id);
  const b = parse(z.object({ candidateId: id }), req.body);
  const r = await load(pid);
  if (r.status !== 'niche_report' && r.status !== 'niche_chosen') throw conflict('busy', 'Rode a escolha do nicho antes.');
  const c = await one<{ excluded: boolean }>(`SELECT excluded FROM arb_niche_candidates WHERE id = $1 AND new_site_id = $2`, [b.candidateId, pid]);
  if (!c) throw notFound('Nicho não encontrado no relatório.');
  if (c.excluded) throw new HttpError(422, 'excluded', 'Esse nicho está fora de questão.');
  await q(`UPDATE arb_new_sites SET status = 'niche_chosen', chosen_niche_id = $2, updated_at = now() WHERE id = $1`, [pid, b.candidateId]);
  res.json(view(await load(pid)));
});

newSiteRouter.delete('/new-sites/:id', superAdminOnly, async (req, res) => {
  const pid = parse(id, req.params.id);
  const r = await load(pid);
  if (r.status === 'niche_research') throw conflict('busy', 'A escolha do nicho está rodando. Espere terminar para apagar.');
  await q(`DELETE FROM arb_new_sites WHERE id = $1`, [pid]);
  res.status(204).end();
});
