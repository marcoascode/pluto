/**
 * 0.18.26 · Agência Autônoma de Arbitragem — Fase 0.
 * Montado em /agency atrás de requireAgency (flag can_use_arbitrage_agency, atribuída só pelo SuperAdmin).
 * Ler: quem tem a flag. Cadastrar/alterar sites, credenciais e Skills: a flag E o papel SuperAdmin.
 *
 *  GET    /agency/options                       domínios, redes GAM e provedores de imagem para o cadastro
 *  GET    /agency/sites                         sites da Agência com o checklist da Fase 0
 *  POST   /agency/sites                         cadastra um site
 *  GET    /agency/sites/:id                     cadastro + checklist (segredos só como "salvo/não salvo")
 *  PUT    /agency/sites/:id                     altera o cadastro (segredo: string grava, null apaga, ausente mantém)
 *  PUT    /agency/sites/:id/status              setup | active | paused ("active" só com o checklist completo)
 *  POST   /agency/sites/:id/check               testa as conexões (WordPress, Meta, Google Ads, provedor de imagem, Claude)
 *  DELETE /agency/sites/:id                     remove o cadastro (não mexe no domínio)
 *  GET    /agency/skills                        Skills dos agentes: estratégias (0.18.88) com a versão atual de cada uma e a ativa
 *  POST   /agency/skills/:key/strategies        0.18.88 · "Criar Skill": estratégia nova do agente (versão 1)
 *  PUT    /agency/skills/:key/strategies/:sid   0.18.88 · renomeia / muda a descrição
 *  DELETE /agency/skills/:key/strategies/:sid   0.18.88 · apaga uma estratégia criada na tela (não a ativa)
 *  GET    /agency/skills/:key/strategies/:sid/versions  histórico de versões de uma estratégia
 *  POST   /agency/skills/:key/strategies/:sid/versions  salva uma versão nova
 *  POST   /agency/skills/:key/strategies/:sid/restore   restaura uma versão antiga (vira a versão mais nova)
 *  POST   /agency/skills/:key/strategies/:sid/activate  0.18.88 · usa a estratégia no agente ({ lpCycle } no Orquestrador, { campaigns } no Gestor de mídia)
 *  GET    /agency/lp-cycles                     0.18.88 · ciclos de LP por site e LPs existentes
 *  POST   /agency/lp-cycles/:cid/decide         0.18.88 · próximo ciclo: { choice: keep | new | existing, lpTestIds }
 *  POST   /agency/skills/:key/params/validate   0.18.33 · confere os Parâmetros (JSON) sem salvar → { errors }
 *  GET    /agency/costs?from&to                 0.18.31 · despesas de API por site (Claude), dia a dia e no mês contra o teto
 *  GET    /agency/costs/calls?siteId&from&to&limit&offset  0.18.37 · detalhamento: cada chamada de API dos agentes (paginado)
 *  POST   /agency/costs/sync                    0.18.31 · lê de novo o custo na Anthropic (job agency.costs)
 *  …/rewarded                                   0.18.35 · quiz do rewarded por LP (ver routes/agencyRewarded.ts)
 *  …/push                                       0.18.86 · boas-vindas e opt-in do web push (ver routes/agencyPush.ts)
 *  …/new-sites                                  0.18.96 · modelo de site do zero: decisões e escolha do nicho (ver routes/agencyNewSite.ts)
 *  GET    /agency/sites/:id/activity            0.18.39 · Atividade dos agentes: fila de tarefas, eventos, ações do Otimizador e jobs
 *  PUT    /agency/tasks/:tid                    0.18.39 · muda o status de uma tarefa (pending | in_progress | done | cancelled)
 *  GET    /agency/notifications                 0.18.44 · central de avisos (?unread=1 só os não lidos)
 *  POST   /agency/notifications/read            0.18.44 · marca avisos como lidos ({ ids } ou { all: true })
 *  POST   /agency/sites/:id/risk/release        0.18.44 · libera uma trava do Guardião de risco ({ kind })
 *  POST   /agency/tasks/:tid/publish-lp         0.18.45 · aprova a LP escrita e publica no WordPress (+ bloco rewarded em rascunho)
 *  POST   /agency/tasks/:tid/rewrite            0.18.45 · descarta a LP escrita e devolve à fila do Redator (com observações)
 *  POST   /agency/sites/:id/topics/request      0.18.48 · pede uma pesquisa de pauta agora ({ needed: 1 a 5 }), sem esperar o Orquestrador
 *  POST   /agency/agents/run                    0.18.39 · roda agora o Orquestrador, o Otimizador ou o Gestor de mídia
 *  POST   /agency/lp-tests/:tid/rewarded-ab    0.18.92 · gera e inicia o A/B do rewarded da LP na Publeno (SuperAdmin)
 *  POST   /agency/lp-tests/:tid/restart        0.18.63 · reinicia um teste de LP expirado (terminou sem gasto)
 *  POST   /agency/lp-tests/:tid/cancel         0.18.63 · cancela um teste de LP em andamento (sem campanhas novas)
 *  POST   /agency/tasks/:tid/publish            0.18.43 · aprova os anúncios escolhidos de um Novo teste e publica na Meta
 *  POST   /agency/tasks/:tid/regenerate         0.18.43 · reprova os anúncios gerados e devolve a tarefa à fila para gerar de novo
 */
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { one, q, tx } from '../db.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { addDays, today } from '../lib/dates.js';
import { conflict, HttpError, notFound, parse } from '../lib/http.js';
import { normCta } from '../services/lpCta.js';
import { checklist, IMAGE_PROVIDERS, runChecks, type CheckKey, type SiteRow } from '../services/agencyChecks.js';
import { publishLp } from '../services/agencyContent.js';
import { publishTask } from '../services/agencyMediaBuyer.js';
import { lpTestNumbers } from '../services/lpTests.js';
import { createLpAbNow, lpTestRuns } from '../services/rewardedAbTests.js';
import { graphGet } from '../services/metaGraph.js';
import { ensureSkills } from '../services/agencySkills.js';
import { activateStrategy } from '../services/agencyStrategies.js';
import { CYCLE_DEFAULTS, cycleOverview, decideCycle } from '../services/lpCycles.js';
import { skillParams } from '../services/agencyAgents.js';
import type { OrchestratorParams } from '../services/agencyOrchestrator.js';
import { adminClient } from '../services/agencyCosts.js';
import { PARAM_DOCS, validateSkillParams } from '../services/agencySkillParams.js';
import { requestRun } from '../services/sync/index.js';
import { rewardedRouter } from './agencyRewarded.js';
import { pushAssetsRouter } from './agencyPush.js';
import { newSiteRouter } from './agencyNewSite.js';

export const agencyRouter = Router();
/* 0.18.35 · quiz do rewarded por LP (rotas em agencyRewarded.ts) */
agencyRouter.use(rewardedRouter);
/* 0.18.86 · Fluxo de boas-vindas e Opt-in personalizado do web push (rotas em agencyPush.ts) */
agencyRouter.use(pushAssetsRouter);
/* 0.18.96 · modelo de site do zero (rotas em agencyNewSite.ts) */
agencyRouter.use(newSiteRouter);

const superAdminOnly = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.role === 'superadmin' ? next() : next(new HttpError(403, 'superadmin_only', 'Só o SuperAdmin pode alterar o cadastro da Agência e as Skills.'));

const id = z.string().regex(/^\d+$/, 'id inválido');
const digits = (min: number, max: number, label: string) =>
  z.string().transform((s) => s.trim().replace(/^act_/i, '').replace(/[\s-]/g, '')).pipe(z.string().regex(new RegExp(`^\\d{${min},${max}}$`), `${label} inválido`));
const nullable = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === '' ? null : v), t.nullable());
const secret = z.string().trim().min(4, 'valor muito curto').max(4000).nullable().optional();   // ausente = mantém; null = apaga

const siteInput = z.object({
  gamAccountId: nullable(id).optional(),
  niche: z.enum(['jobs', 'courses', 'games', 'other']).optional(),
  languages: z.array(z.enum(['en', 'es', 'pt'])).min(1, 'escolha ao menos um idioma').max(3).optional(),
  targetGeos: z.array(z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/, 'país: use o código de 2 letras')).min(1, 'informe ao menos um país').max(40).optional(),
  publenoConfirmed: z.boolean().optional(),
  wpUrl: nullable(z.string().trim().url('URL do WordPress inválida').max(300)).optional(),
  wpUsername: z.string().trim().min(1).max(60).optional(),
  wpAppPassword: secret,
  metaBusinessId: nullable(digits(5, 25, 'ID do BM')).optional(),
  metaSystemUserId: nullable(digits(5, 25, 'ID do System User')).optional(),
  metaSystemUserName: nullable(z.string().trim().max(120)).optional(),
  metaToken: secret,
  metaAdAccountId: nullable(digits(5, 25, 'ID da conta de anúncio')).optional(),
  metaPageId: nullable(digits(5, 25, 'ID da Página')).optional(),
  metaPixelId: nullable(digits(5, 25, 'ID do pixel')).optional(),
  metaDomainVerified: z.boolean().optional(),
  googleAdsCustomerId: nullable(digits(10, 10, 'Customer ID (10 dígitos)')).optional(),
  imageProvider: nullable(z.enum(['google', 'openai', 'flux', 'ideogram'])).optional(),
  imageApiKey: secret,
  anthropicApiKey: secret,
  aiMonthlyCapUsd: z.number().min(0).max(1_000_000).nullable().optional(),
  operationStartDate: nullable(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data inválida')).optional(),
  campaignStartTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'horário inválido (HH:MM)').optional(),
  minRoiPct: z.number().min(-100).max(1000).optional(),
  testBudgetBrl: z.number().positive().max(1_000_000).optional(),
  notes: nullable(z.string().max(4000)).optional(),
  /** 0.18.51: páginas de vagas para o "algo a mais" (URL do próprio site, conferida em saveSite) */
  extraPages: z.array(z.object({
    label: z.string().trim().min(1, 'informe o nome da área').max(80),
    url: z.string().trim().url('URL da página inválida').max(300).refine((u) => u.startsWith('https://'), 'use https://'),
    keywords: z.string().trim().max(400).default(''),
    general: z.boolean().default(false),
  })).max(30, 'no máximo 30 páginas')
    .refine((a) => a.filter((p) => p.general).length <= 1, 'marque no máximo uma página como geral')
    .refine((a) => new Set(a.map((p) => p.url)).size === a.length, 'há URLs repetidas').optional(),
  /** 0.18.52: botão do "algo a mais" */
  ctaStyle: z.object({
    model: z.enum(['pulse', 'shine', 'solid', 'outline', 'link']),
    color: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'cor: use o formato #RRGGBB'),
    fullWidth: z.boolean(),
    middle: z.boolean(),
  }).optional(),
});
type SiteInput = z.infer<typeof siteInput>;

/** campo da API → coluna; secret = grava cifrado; check = teste que deixa de valer quando o campo muda */
const COLS: Record<keyof SiteInput, { col: string; secret?: boolean; json?: boolean; check?: CheckKey }> = {
  gamAccountId: { col: 'gam_account_id' }, niche: { col: 'niche' }, languages: { col: 'languages', check: 'googleAds' }, targetGeos: { col: 'target_geos', check: 'googleAds' },
  publenoConfirmed: { col: 'publeno_confirmed' },
  wpUrl: { col: 'wp_url', check: 'wp' }, wpUsername: { col: 'wp_username', check: 'wp' }, wpAppPassword: { col: 'wp_app_password_enc', secret: true, check: 'wp' },
  metaBusinessId: { col: 'meta_business_id', check: 'meta' }, metaSystemUserId: { col: 'meta_system_user_id' }, metaSystemUserName: { col: 'meta_system_user_name' },
  metaToken: { col: 'meta_token_enc', secret: true, check: 'meta' }, metaAdAccountId: { col: 'meta_ad_account_id', check: 'meta' }, metaPageId: { col: 'meta_page_id', check: 'meta' },
  metaPixelId: { col: 'meta_pixel_id', check: 'meta' }, metaDomainVerified: { col: 'meta_domain_verified', check: 'meta' },
  googleAdsCustomerId: { col: 'google_ads_customer_id', check: 'googleAds' },
  imageProvider: { col: 'image_provider', check: 'image' }, imageApiKey: { col: 'image_api_key_enc', secret: true, check: 'image' },
  anthropicApiKey: { col: 'anthropic_api_key_enc', secret: true, check: 'claude' },
  aiMonthlyCapUsd: { col: 'ai_monthly_cap_usd' }, operationStartDate: { col: 'operation_start_date' }, campaignStartTime: { col: 'campaign_start_time' },
  minRoiPct: { col: 'min_roi_pct' }, testBudgetBrl: { col: 'test_budget_brl' }, notes: { col: 'notes' },
  extraPages: { col: 'extra_pages', json: true }, ctaStyle: { col: 'cta_style', json: true },
};

const SITE_SQL = `
  SELECT s.id::text, s.domain_id::text, d.hostname, s.gam_account_id::text, ga.name AS gam_account_name, s.niche, s.languages, s.target_geos,
         s.publeno_confirmed, s.wp_url, s.wp_username, s.wp_app_password_enc, s.meta_business_id, s.meta_system_user_id, s.meta_system_user_name,
         s.meta_token_enc, s.meta_ad_account_id, s.meta_page_id, s.meta_pixel_id, s.meta_domain_verified, s.google_ads_customer_id,
         s.image_provider, s.image_api_key_enc, s.anthropic_api_key_enc, s.anthropic_api_key_id, s.anthropic_api_key_name, s.ai_monthly_cap_usd, s.operation_start_date::text, to_char(s.campaign_start_time, 'HH24:MI') AS campaign_start_time,
         s.min_roi_pct, s.test_budget_brl, s.status, s.notes, s.checks, s.risk_holds, s.extra_pages, s.cta_style, s.created_at, s.updated_at,
         (SELECT x.rev_share FROM domain_rev_shares x WHERE x.domain_id = s.domain_id AND x.valid_from <= current_date ORDER BY x.valid_from DESC LIMIT 1) AS rev_share
    FROM arb_sites s JOIN domains d ON d.id = s.domain_id LEFT JOIN integration_accounts ga ON ga.id = s.gam_account_id`;
type Row = SiteRow & { risk_holds: Record<string, unknown> | null; gam_account_name: string | null; campaign_start_time: string; min_roi_pct: number; test_budget_brl: number; status: string; notes: string | null; created_at: Date; updated_at: Date; rev_share: number | null };

async function loadSite(siteId: string): Promise<Row> {
  const r = await one<Row>(`${SITE_SQL} WHERE s.id = $1`, [siteId]);
  if (!r) throw notFound('Site da Agência não encontrado.');
  return r;
}

async function toApi(r: Row) {
  const items = await checklist(r);
  return {
    id: r.id, domainId: r.domain_id, hostname: r.hostname, gamAccountId: r.gam_account_id, gamAccountName: r.gam_account_name,
    revSharePct: r.rev_share == null ? null : Math.round(r.rev_share * 10000) / 100,
    niche: r.niche, languages: r.languages, targetGeos: r.target_geos, publenoConfirmed: r.publeno_confirmed,
    wpUrl: r.wp_url, wpUsername: r.wp_username, hasWpAppPassword: !!r.wp_app_password_enc,
    metaBusinessId: r.meta_business_id, metaSystemUserId: r.meta_system_user_id, metaSystemUserName: r.meta_system_user_name, hasMetaToken: !!r.meta_token_enc,
    metaAdAccountId: r.meta_ad_account_id, metaPageId: r.meta_page_id, metaPixelId: r.meta_pixel_id, metaDomainVerified: r.meta_domain_verified,
    googleAdsCustomerId: r.google_ads_customer_id, imageProvider: r.image_provider, hasImageApiKey: !!r.image_api_key_enc,
    hasAnthropicApiKey: !!r.anthropic_api_key_enc, anthropicKeyId: r.anthropic_api_key_id, anthropicKeyName: r.anthropic_api_key_name,
    aiMonthlyCapUsd: r.ai_monthly_cap_usd, operationStartDate: r.operation_start_date, campaignStartTime: r.campaign_start_time,
    minRoiPct: r.min_roi_pct, testBudgetBrl: r.test_budget_brl, status: r.status, notes: r.notes,
    extraPages: r.extra_pages ?? [], ctaStyle: normCta(r.cta_style),
    riskHolds: r.risk_holds ?? {},
    checks: r.checks ?? {}, checklist: items, ready: items.every((i) => i.status === 'ok'),
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

/** UPDATE só com os campos enviados; segredos cifrados; testes afetados pelo campo deixam de valer. */
async function saveSite(siteId: string, b: SiteInput) {
  const sets: string[] = [];
  const params: unknown[] = [siteId];
  const stale = new Set<CheckKey>();
  for (const [k, v] of Object.entries(b) as [keyof SiteInput, unknown][]) {
    if (v === undefined) continue;
    const m = COLS[k];
    params.push(m.secret && typeof v === 'string' ? encrypt(v) : m.json ? JSON.stringify(v) : v);
    sets.push(`${m.col} = $${params.length}`);
    if (m.check) stale.add(m.check);
  }
  if (b.extraPages?.length) {
    // o "algo a mais" é sempre uma página do próprio site (com ou sem www)
    const d = await one<{ hostname: string }>(`SELECT d.hostname FROM arb_sites s JOIN domains d ON d.id = s.domain_id WHERE s.id = $1`, [siteId]);
    const bare = (h: string) => h.toLowerCase().replace(/^www\./, '');
    const off = b.extraPages.filter((p) => bare(new URL(p.url).hostname) !== bare(d?.hostname ?? ''));
    if (off.length) throw new HttpError(422, 'invalid_input', `As páginas do "algo a mais" precisam ser do próprio site (${d?.hostname}): ${off.map((p) => p.url).join(', ')}.`);
  }
  if (b.gamAccountId) {
    const g = await one(`SELECT 1 FROM integration_accounts WHERE id = $1 AND provider = 'gam'`, [b.gamAccountId]);
    if (!g) throw new HttpError(422, 'invalid_input', 'Rede GAM não encontrada.');
  }
  // chave do Claude trocada/apagada: o ID antigo deixa de valer até o próximo teste
  if (b.anthropicApiKey !== undefined) sets.push('anthropic_api_key_id = NULL', 'anthropic_api_key_name = NULL');
  if (!sets.length) return;
  if (stale.size) { params.push([...stale]); sets.push(`checks = checks - $${params.length}::text[]`); }
  await q(`UPDATE arb_sites SET ${[...sets, 'updated_at = now()'].join(', ')} WHERE id = $1`, params);
}

/* ---------------- opções do cadastro ---------------- */
agencyRouter.get('/options', async (_req, res) => {
  const domains = await q(`
    SELECT d.id::text, d.hostname, d.gam_account_id::text AS "gamAccountId", (s.id IS NOT NULL) AS "inAgency",
           (SELECT x.rev_share FROM domain_rev_shares x WHERE x.domain_id = d.id AND x.valid_from <= current_date ORDER BY x.valid_from DESC LIMIT 1) AS "revShare"
      FROM domains d LEFT JOIN arb_sites s ON s.domain_id = d.id
     WHERE NOT d.is_technical AND d.active ORDER BY d.hostname`);
  const gamAccounts = await q(`SELECT id::text, name, external_id AS "externalId", status FROM integration_accounts WHERE provider = 'gam' ORDER BY name`);
  res.json({ domains, gamAccounts, imageProviders: IMAGE_PROVIDERS });
});

/* ---------------- sites ---------------- */
agencyRouter.get('/sites', async (_req, res) => {
  const rows = await q<Row>(`${SITE_SQL} ORDER BY d.hostname`);
  res.json({ sites: await Promise.all(rows.map(toApi)) });
});

agencyRouter.get('/sites/:id', async (req, res) => {
  res.json(await toApi(await loadSite(parse(id, req.params.id))));
});

agencyRouter.post('/sites', superAdminOnly, async (req, res) => {
  const b = parse(siteInput.extend({ domainId: id }), req.body);
  const d = await one<{ id: string; gam_account_id: string | null; is_technical: boolean }>(`SELECT id::text, gam_account_id::text, is_technical FROM domains WHERE id = $1`, [b.domainId]);
  if (!d || d.is_technical) throw new HttpError(422, 'invalid_input', 'Domínio não encontrado.');
  if (await one(`SELECT 1 FROM arb_sites WHERE domain_id = $1`, [b.domainId])) throw conflict('duplicate', 'Este site já está na Agência.');
  const created = await one<{ id: string }>(`INSERT INTO arb_sites (domain_id, gam_account_id, created_by) VALUES ($1, $2, $3) RETURNING id::text`,
    [b.domainId, d.gam_account_id, req.user!.id]);
  const { domainId: _d, ...rest } = b;
  await saveSite(created!.id, rest);
  res.status(201).json(await toApi(await loadSite(created!.id)));
});

agencyRouter.put('/sites/:id', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  await loadSite(sid);
  await saveSite(sid, parse(siteInput, req.body));
  res.json(await toApi(await loadSite(sid)));
});

agencyRouter.put('/sites/:id/status', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  const b = parse(z.object({ status: z.enum(['setup', 'active', 'paused']) }), req.body);
  const site = await toApi(await loadSite(sid));
  if (b.status === 'active' && !site.ready) {
    const left = site.checklist.filter((i) => i.status !== 'ok').map((i) => i.label);
    throw conflict('checklist_incomplete', `Complete o checklist antes de colocar o site em operação. Pendente: ${left.join('; ')}.`);
  }
  await q(`UPDATE arb_sites SET status = $2, updated_at = now() WHERE id = $1`, [sid, b.status]);
  res.json(await toApi(await loadSite(sid)));
});

agencyRouter.post('/sites/:id/check', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  const b = parse(z.object({ only: z.array(z.enum(['wp', 'meta', 'googleAds', 'image', 'claude'])).optional() }), req.body ?? {});
  const site = await loadSite(sid);
  const { checks, systemUser, claudeKey } = await runChecks(site, b.only);
  const claudeTested = !b.only || b.only.includes('claude');
  await q(`UPDATE arb_sites SET checks = $2,
             meta_system_user_id = COALESCE(meta_system_user_id, $3), meta_system_user_name = COALESCE(meta_system_user_name, $4),
             anthropic_api_key_id = CASE WHEN $5 THEN $6 ELSE anthropic_api_key_id END,
             anthropic_api_key_name = CASE WHEN $5 THEN $7 ELSE anthropic_api_key_name END, updated_at = now()
           WHERE id = $1`, [sid, JSON.stringify(checks), systemUser?.id ?? null, systemUser?.name || null, claudeTested, claudeKey?.id ?? null, claudeKey?.name ?? null]);
  res.json(await toApi(await loadSite(sid)));
});

agencyRouter.delete('/sites/:id', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  const r = await q(`DELETE FROM arb_sites WHERE id = $1 RETURNING id`, [sid]);
  if (!r.length) throw notFound('Site da Agência não encontrado.');
  res.status(204).end();
});

/* ---------------- Skills ---------------- */
/* 0.18.88 · Cada Skill (agente) tem estratégias: conjuntos de dados (base, diretrizes, parâmetros) com histórico próprio.
   A estratégia ativa é a que os agentes leem; trocar de estratégia não apaga nada. */
const skillKey = z.string().regex(/^[a-z0-9-]{2,40}$/, 'skill inválida');
const VERSION_SQL = `
  SELECT v.version, v.base, v.guidelines, v.params, v.note, v.created_at AS "createdAt", u.name AS "createdBy"
    FROM arb_skill_versions v LEFT JOIN users u ON u.id = v.created_by`;

agencyRouter.get('/skills', async (_req, res) => {
  await ensureSkills();
  const skills = await q<{ key: string }>(`
    SELECT s.key, s.name, s.description, s.active_strategy_id::text AS "activeStrategyId", s.activated_at AS "activatedAt", ua.name AS "activatedBy",
           COALESCE((SELECT json_agg(x ORDER BY (x."seedKey" IS NOT DISTINCT FROM 'default') DESC, x."createdAt", x.id) FROM (
             SELECT st.id::text AS id, st.name, st.description, st.seed_key AS "seedKey", st.created_at AS "createdAt",
                    (SELECT count(*)::int FROM arb_skill_versions x WHERE x.strategy_id = st.id) AS "versionCount",
                    (SELECT row_to_json(c) FROM (${VERSION_SQL} WHERE v.strategy_id = st.id ORDER BY v.version DESC LIMIT 1) c) AS current
               FROM arb_skill_strategies st WHERE st.skill_key = s.key) x), '[]') AS strategies
      FROM arb_skills s LEFT JOIN users ua ON ua.id = s.activated_by ORDER BY s.sort, s.key`);
  res.json({ skills: skills.map((k) => ({ ...k, paramsDoc: PARAM_DOCS[k.key] ?? null })) });
});

/** Estratégia do agente (404 se não for dele). */
async function strategyOf(key: string, sid: string) {
  const s = await one<{ id: string; name: string; seed_key: string | null; active: boolean }>(`
    SELECT s.id::text, s.name, s.seed_key, (k.active_strategy_id = s.id) AS active FROM arb_skill_strategies s JOIN arb_skills k ON k.key = s.skill_key
     WHERE s.id = $1 AND s.skill_key = $2`, [sid, key]);
  if (!s) throw notFound('Estratégia não encontrada.');
  return s;
}

agencyRouter.get('/skills/:key/strategies/:sid/versions', async (req, res) => {
  const key = parse(skillKey, req.params.key), sid = String(parse(id, req.params.sid));
  await strategyOf(key, sid);
  res.json({ versions: await q(`${VERSION_SQL} WHERE v.strategy_id = $1 ORDER BY v.version DESC`, [sid]) });
});

/** 0.18.33: parâmetros fora do esquema da Skill → 422 com todos os problemas de uma vez. */
function assertParams(key: string, params: unknown) {
  const errors = validateSkillParams(key, params);
  if (errors.length) throw new HttpError(422, 'invalid_params', `Parâmetros inválidos: ${errors.join(' · ')}`);
}

agencyRouter.post('/skills/:key/params/validate', async (req, res) => {
  const key = parse(skillKey, req.params.key);
  res.json({ errors: validateSkillParams(key, (req.body ?? {}).params) });
});

/** Grava a versão nova da estratégia com o número seguinte (trava a estratégia para duas gravações simultâneas não colidirem). */
async function addVersion(key: string, sid: string, v: { base: string; guidelines: string; params: unknown; note: string | null }, userId: string) {
  return tx(async (c) => {
    const s = await one(`SELECT id FROM arb_skill_strategies WHERE id = $1 AND skill_key = $2 FOR UPDATE`, [sid, key], c);
    if (!s) throw notFound('Estratégia não encontrada.');
    const n = await one<{ n: number }>(`SELECT COALESCE(max(version), 0)::int + 1 AS n FROM arb_skill_versions WHERE strategy_id = $1`, [sid], c);
    await q(`INSERT INTO arb_skill_versions (skill_key, strategy_id, version, base, guidelines, params, note, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [key, sid, n!.n, v.base, v.guidelines, JSON.stringify(v.params ?? {}), v.note, userId], c);
    return n!.n;
  });
}

const versionBody = z.object({
  base: z.string().trim().min(1, 'a base não pode ficar vazia').max(60_000),
  guidelines: z.string().max(60_000).default(''),
  params: z.record(z.string(), z.unknown()).default({}),
  note: z.string().trim().min(3, 'descreva o motivo da alteração').max(500),
});
const strategyMeta = { name: z.string().trim().min(2, 'dê um nome à Skill').max(80, 'nome: máximo 80 caracteres'), description: z.string().trim().max(300).default('') };

/** 0.18.88 · "Criar Skill": estratégia nova do agente, com a versão 1. Não fica ativa sozinha. */
agencyRouter.post('/skills/:key/strategies', superAdminOnly, async (req, res) => {
  const key = parse(skillKey, req.params.key);
  const b = parse(versionBody.extend({ ...strategyMeta, note: z.string().trim().max(500).optional() }), req.body);
  assertParams(key, b.params);
  if (!(await one(`SELECT 1 FROM arb_skills WHERE key = $1`, [key]))) throw notFound('Skill não encontrada.');
  const sid = await tx(async (c) => {
    if (await one(`SELECT 1 FROM arb_skill_strategies WHERE skill_key = $1 AND lower(name) = lower($2)`, [key, b.name], c)) throw conflict('strategy_name', 'Já existe uma Skill com este nome neste agente.');
    const st = await one<{ id: string }>(`INSERT INTO arb_skill_strategies (skill_key, name, description, created_by) VALUES ($1, $2, $3, $4) RETURNING id::text`, [key, b.name, b.description, req.user!.id], c);
    await q(`INSERT INTO arb_skill_versions (skill_key, strategy_id, version, base, guidelines, params, note, created_by) VALUES ($1, $2, 1, $3, $4, $5, $6, $7)`,
      [key, st!.id, b.base, b.guidelines.trim(), JSON.stringify(b.params), b.note && b.note.length >= 3 ? b.note : 'Skill criada na tela de Skills', req.user!.id], c);
    return st!.id;
  });
  res.status(201).json({ id: sid, version: 1 });
});

agencyRouter.put('/skills/:key/strategies/:sid', superAdminOnly, async (req, res) => {
  const key = parse(skillKey, req.params.key), sid = String(parse(id, req.params.sid));
  const b = parse(z.object(strategyMeta), req.body);
  await strategyOf(key, sid);
  if (await one(`SELECT 1 FROM arb_skill_strategies WHERE skill_key = $1 AND lower(name) = lower($2) AND id <> $3`, [key, b.name, sid])) throw conflict('strategy_name', 'Já existe uma Skill com este nome neste agente.');
  await q(`UPDATE arb_skill_strategies SET name = $2, description = $3 WHERE id = $1`, [sid, b.name, b.description]);
  res.json({ ok: true });
});

/** Apaga uma Skill criada na tela (nunca a ativa nem as de fábrica do Pluto). */
agencyRouter.delete('/skills/:key/strategies/:sid', superAdminOnly, async (req, res) => {
  const key = parse(skillKey, req.params.key), sid = String(parse(id, req.params.sid));
  const s = await strategyOf(key, sid);
  if (s.active) throw conflict('strategy_active', 'Esta é a Skill ativa do agente: ative outra antes de apagar.');
  if (s.seed_key) throw conflict('strategy_seed', 'As Skills de fábrica do Pluto não podem ser apagadas.');
  await q(`DELETE FROM arb_skill_strategies WHERE id = $1`, [sid]);
  res.status(204).end();
});

agencyRouter.post('/skills/:key/strategies/:sid/versions', superAdminOnly, async (req, res) => {
  const key = parse(skillKey, req.params.key), sid = String(parse(id, req.params.sid));
  const b = parse(versionBody, req.body);
  assertParams(key, b.params);
  const version = await addVersion(key, sid, { base: b.base, guidelines: b.guidelines.trim(), params: b.params, note: b.note }, req.user!.id);
  res.status(201).json({ version });
});

agencyRouter.post('/skills/:key/strategies/:sid/restore', superAdminOnly, async (req, res) => {
  const key = parse(skillKey, req.params.key), sid = String(parse(id, req.params.sid));
  const b = parse(z.object({ version: z.number().int().positive() }), req.body);
  const old = await one<{ base: string; guidelines: string; params: unknown }>(`SELECT base, guidelines, params FROM arb_skill_versions WHERE strategy_id = $1 AND version = $2`, [sid, b.version]);
  if (!old) throw notFound('Versão não encontrada.');
  assertParams(key, old.params);   // versão antiga salva antes da validação pode ter parâmetro que hoje é recusado
  const version = await addVersion(key, sid, { ...old, note: `Restaurada a partir da versão ${b.version}` }, req.user!.id);
  res.status(201).json({ version });
});

/** 0.18.88 · Usa esta estratégia no agente (com as opções da troca: ciclo de LPs do Orquestrador, campanhas do Gestor de mídia). */
agencyRouter.post('/skills/:key/strategies/:sid/activate', superAdminOnly, async (req, res) => {
  const key = parse(skillKey, req.params.key), sid = String(parse(id, req.params.sid));
  const b = parse(z.object({
    lpCycle: z.object({
      start: z.enum(['now', 'later']),
      sites: z.array(z.object({ siteId: id.transform(String), lpTestIds: z.array(id.transform(String)).max(10), openCampaigns: z.boolean().default(true) })).max(100).optional(),
    }).optional(),
    campaigns: z.enum(['keep', 'pause']).optional(),
  }), req.body ?? {});
  if (key === 'media-buyer' && !b.campaigns) throw new HttpError(422, 'invalid_input', 'Escolha se as campanhas atuais ficam ativas ou são pausadas.');
  await strategyOf(key, sid);
  res.json(await activateStrategy(key, sid, req.user!.id, b));
});

/* ---------------- 0.18.88 · ciclos de LP (estratégia "4 LPs a cada 12 dias") ---------------- */

agencyRouter.get('/lp-cycles', async (_req, res) => {
  res.json({ sites: await cycleOverview() });
});

agencyRouter.post('/lp-cycles/:cid/decide', superAdminOnly, async (req, res) => {
  const cid = String(parse(id, req.params.cid));
  const b = parse(z.discriminatedUnion('choice', [
    z.object({ choice: z.literal('keep') }),
    z.object({ choice: z.literal('new') }),
    z.object({ choice: z.literal('existing'), lpTestIds: z.array(id.transform(String)).min(1, 'escolha pelo menos uma LP').max(10) }),
  ]), req.body);
  const { params } = await skillParams<OrchestratorParams>('orchestrator');
  const cfg = { lpsPerCycle: params.lpsPerCycle ?? CYCLE_DEFAULTS.lpsPerCycle, cycleDays: params.cycleDays ?? CYCLE_DEFAULTS.cycleDays, onCycleEnd: params.onCycleEnd ?? CYCLE_DEFAULTS.onCycleEnd };
  const next = await decideCycle(cid, b, req.user!.id, cfg);
  res.json({ id: next.id, seq: next.seq, startsOn: next.starts_on, endsOn: next.ends_on });
});

/* ---------------- 0.18.31 · despesas de API ---------------- */
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'data inválida');

agencyRouter.get('/costs', async (req, res) => {
  const b = parse(z.object({ from: day.optional(), to: day.optional() }), req.query);
  const range = await one<{ from: string; to: string }>(`SELECT COALESCE($1::date, date_trunc('month', current_date)::date)::text AS from, COALESCE($2::date, current_date)::text AS to`, [b.from ?? null, b.to ?? null]);
  if (range!.from > range!.to) throw new HttpError(422, 'invalid_input', 'A data inicial é depois da final.');
  if ((Date.parse(range!.to) - Date.parse(range!.from)) / 86_400_000 > 400) throw new HttpError(422, 'invalid_input', 'Período máximo: 400 dias.');
  const p = [range!.from, range!.to];
  const sites = await q(`
    SELECT s.id::text, d.hostname, s.status, s.ai_monthly_cap_usd::float AS "capUsd",
           s.anthropic_api_key_name AS "keyName", (s.anthropic_api_key_id IS NOT NULL) AS "keyLinked", (s.anthropic_api_key_enc IS NOT NULL) AS "hasKey",
           COALESCE((SELECT sum(c.amount_usd) FROM arb_api_costs c WHERE c.site_id = s.id AND c.date BETWEEN $1 AND $2), 0)::float AS "amountUsd",
           COALESCE((SELECT sum(c.list_amount_usd) FROM arb_api_costs c WHERE c.site_id = s.id AND c.date BETWEEN $1 AND $2), 0)::float AS "listAmountUsd",
           COALESCE((SELECT sum(c.requests) FROM arb_api_costs c WHERE c.site_id = s.id AND c.date BETWEEN $1 AND $2), 0)::int AS requests,
           COALESCE((SELECT sum(c.amount_usd) FROM arb_api_costs c WHERE c.site_id = s.id AND c.date >= date_trunc('month', current_date)), 0)::float AS "monthToDateUsd"
      FROM arb_sites s JOIN domains d ON d.id = s.domain_id ORDER BY d.hostname`, p);
  const byModel = await q(`
    SELECT c.site_id::text AS "siteId", c.provider, NULLIF(c.model, '') AS model, sum(c.amount_usd)::float AS "amountUsd", COALESCE(sum(c.requests), 0)::int AS requests
      FROM arb_api_costs c WHERE c.date BETWEEN $1 AND $2 AND c.site_id IS NOT NULL GROUP BY 1, 2, 3 ORDER BY 4 DESC`, p);
  const daily = await q(`
    SELECT c.date::text, c.site_id::text AS "siteId", sum(c.amount_usd)::float AS "amountUsd"
      FROM arb_api_costs c WHERE c.date BETWEEN $1 AND $2 AND c.site_id IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2`, p);
  const job = await one(`SELECT last_run_at AS "lastRunAt", last_status AS "lastStatus", next_run_at AS "nextRunAt", enabled,
      (SELECT message FROM sync_jobs j WHERE j.setting_id = s.id ORDER BY j.id DESC LIMIT 1) AS "lastMessage"
    FROM sync_settings s WHERE s.id = 'agency.costs'`);
  res.json({ from: range!.from, to: range!.to, adminConfigured: !!adminClient(), sync: job, sites, byModel, daily });
});

/** 0.18.37 · Detalhamento das despesas: uma linha por chamada de API (arb_api_calls), do mais recente para o mais antigo. */
agencyRouter.get('/costs/calls', async (req, res) => {
  const b = parse(z.object({
    siteId: z.string().regex(/^\d+$/).optional(), from: day, to: day,
    limit: z.coerce.number().int().refine((n) => [10, 20, 50, 100].includes(n), 'limite inválido').default(20),
    offset: z.coerce.number().int().min(0).default(0),
  }), req.query);
  if (b.from > b.to) throw new HttpError(422, 'invalid_input', 'A data inicial é depois da final.');
  // dias em UTC, como o relatório da Anthropic
  const where = `c.created_at >= $1::date AND c.created_at < $2::date + 1 AND ($3::bigint IS NULL OR c.site_id = $3::bigint)`;
  const p = [b.from, b.to, b.siteId ?? null];
  const tot = await one<{ total: number; inputTokens: number; outputTokens: number; estCostUsd: number }>(`
    SELECT count(*)::int AS total, COALESCE(sum(c.input_tokens + c.cache_read_tokens + c.cache_write_tokens), 0)::float AS "inputTokens",
           COALESCE(sum(c.output_tokens), 0)::float AS "outputTokens", COALESCE(sum(c.est_cost_usd), 0)::float AS "estCostUsd"
      FROM arb_api_calls c WHERE ${where}`, p);
  const rows = await q(`
    SELECT c.id::text, c.created_at AS "createdAt", c.site_id::text AS "siteId", d.hostname, c.agent, c.task, c.provider, c.api, c.model,
           c.input_tokens AS "inputTokens", c.output_tokens AS "outputTokens", c.cache_read_tokens AS "cacheReadTokens", c.cache_write_tokens AS "cacheWriteTokens",
           c.est_cost_usd::float AS "estCostUsd", u.name AS "userName"
      FROM arb_api_calls c
      LEFT JOIN arb_sites s ON s.id = c.site_id LEFT JOIN domains d ON d.id = s.domain_id LEFT JOIN users u ON u.id = c.user_id
     WHERE ${where} ORDER BY c.created_at DESC, c.id DESC LIMIT $4 OFFSET $5`, [...p, b.limit, b.offset]);
  res.json({ ...tot!, limit: b.limit, offset: b.offset, rows });
});

agencyRouter.post('/costs/sync', superAdminOnly, async (_req, res) => {
  if (!adminClient()) throw new HttpError(503, 'not_configured', 'Configure a ANTHROPIC_ADMIN_KEY no servidor para ler o custo na Anthropic.');
  res.status(202).json({ status: requestRun('agency.costs') });
});

/* ---------------- 0.18.39 · Atividade dos agentes ---------------- */
const AGENT_JOBS = ['agency.orchestrator', 'agency.content', 'agency.media-buyer', 'agency.optimizer', 'agency.risk-guardian'] as const;

/**
 * 0.18.54 · Imagem de um anúncio em revisão. A URL que a Meta devolve no upload fica no CDN dela (*.fbcdn.net), que o CSP
 * do Pluto não deixa o navegador carregar, e expira. Aqui o servidor busca a imagem na Meta e a repassa da memória (nada vai
 * para o disco); se a URL guardada expirou, pede uma nova pelo image_hash da biblioteca da conta.
 */
const isMetaCdn = (u: string) => { try { const x = new URL(u); return x.protocol === 'https:' && /(^|\.)(fbcdn\.net|facebook\.com)$/.test(x.hostname); } catch { return false; } };
async function metaImage(u: string | null): Promise<{ buf: Buffer; type: string } | null> {
  if (!u || !isMetaCdn(u)) return null;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(20_000), redirect: 'follow' });
    const type = r.headers.get('content-type') ?? '';
    if (!r.ok || !isMetaCdn(r.url || u) || !/^image\/(png|jpe?g|webp|gif)$/i.test(type.split(';')[0].trim())) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length > 0 && buf.length <= 15_000_000 ? { buf, type: type.split(';')[0].trim() } : null;
  } catch { return null; }
}

agencyRouter.get('/sites/:id/ad-drafts/:draftId/image', async (req, res) => {
  const sid = parse(id, req.params.id);
  const did = parse(id, req.params.draftId);
  const d = await one<{ image_hash: string | null; image_url: string | null }>(`SELECT image_hash, image_url FROM arb_ad_drafts WHERE id = $1 AND site_id = $2`, [did, sid]);
  if (!d?.image_hash) throw notFound('Imagem não encontrada.');
  let img = await metaImage(d.image_url);
  if (!img) {
    const site = await loadSite(sid);
    if (site.meta_token_enc && site.meta_ad_account_id) {
      const r = await graphGet<{ data?: { hash?: string; url?: string }[] }>(decrypt(site.meta_token_enc), `act_${site.meta_ad_account_id.replace(/^act_/, '')}/adimages`,
        { hashes: JSON.stringify([d.image_hash]), fields: 'hash,url' }).catch(() => null);
      const url = r?.data?.find((x) => x.hash === d.image_hash)?.url ?? null;
      img = await metaImage(url);
      if (img && url) await q(`UPDATE arb_ad_drafts SET image_url = $2 WHERE id = $1`, [did, url]);
    }
  }
  if (!img) throw notFound('A imagem não está disponível na biblioteca da conta de anúncio.');
  res.setHeader('Content-Type', img.type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.send(img.buf);
});

agencyRouter.get('/sites/:id/activity', async (req, res) => {
  const sid = parse(id, req.params.id);
  await loadSite(sid);
  const tasks = await q(`
    SELECT t.id::text, t.agent, t.kind, t.status, t.title, t.payload, t.result, t.error, t.created_by AS "createdBy", u.name AS "updatedByName",
           t.created_at AS "createdAt", t.updated_at AS "updatedAt", t.finished_at AS "finishedAt"
      FROM arb_tasks t LEFT JOIN users u ON u.id = t.updated_by
     WHERE t.site_id = $1
     ORDER BY (t.status IN ('pending', 'in_progress', 'review')) DESC, t.created_at DESC LIMIT 50`, [sid]);
  const drafts = await q<{ taskId: string }>(`
    SELECT d.id::text, d.task_id::text AS "taskId", d.seq, d.angle, d.headline, d.primary_text AS "primaryText", d.description, d.cta,
           CASE WHEN d.image_hash IS NOT NULL THEN '/api/agency/sites/' || d.site_id || '/ad-drafts/' || d.id || '/image' END AS "imageUrl",
           d.status, d.meta_ad_ids AS "metaAdIds", d.copy_variants AS "copyVariants"
      FROM arb_ad_drafts d WHERE d.task_id = ANY($1::bigint[]) ORDER BY d.task_id, d.seq`, [tasks.map((t) => t.id)]);
  const lps = await q<{ taskId: string }>(`
    SELECT DISTINCT ON (l.task_id) l.id::text, l.task_id::text AS "taskId", l.keyword, l.title, l.slug, l.meta_description AS "metaDescription", l.promise,
           l.extra_url AS "extraUrl", l.extra_label AS "extraLabel", l.angles, l.html, l.qa, l.status, l.wp_url AS "wpUrl"
      FROM arb_lp_drafts l WHERE l.task_id = ANY($1::bigint[]) ORDER BY l.task_id, l.id DESC`, [tasks.map((t) => t.id)]);
  for (const t of tasks as Record<string, unknown>[]) { t.drafts = drafts.filter((d) => d.taskId === t.id); t.lp = lps.find((l) => l.taskId === t.id) ?? null; }
  const events = await q(`
    SELECT e.id::text, e.agent, e.level, e.message, e.created_at AS "createdAt"
      FROM arb_agent_events e WHERE e.site_id = $1 OR (e.site_id IS NULL AND e.created_at > now() - interval '7 days')
     ORDER BY e.created_at DESC, e.id DESC LIMIT 100`, [sid]);
  const actions = await q(`
    SELECT x.id::text, x.action, x.mode, x.status, x.reason, x.metrics, x.error, x.meta_campaign_id AS "metaCampaignId", x.meta_ad_id AS "metaAdId", x.created_at AS "createdAt"
      FROM arb_optimizer_actions x WHERE x.site_id = $1 ORDER BY x.created_at DESC LIMIT 50`, [sid]);
  const jobs = await q(`
    SELECT s.id, s.label, s.enabled, s.every_minutes AS "everyMinutes", s.last_run_at AS "lastRunAt", s.last_status AS "lastStatus", s.next_run_at AS "nextRunAt",
           (SELECT message FROM sync_jobs j WHERE j.setting_id = s.id ORDER BY j.id DESC LIMIT 1) AS "lastMessage"
      FROM sync_settings s WHERE s.id = ANY($1) ORDER BY s.id DESC`, [AGENT_JOBS]);
  // 0.18.63 · testes de LP de uma semana: variantes (gatilho, página, bloco, campanha) e ROI até ontem
  const site = await loadSite(sid);
  const lpTests = await q<{ id: string; status: string; startedOn: string | null; endsOn: string | null; result: unknown; numbers?: unknown; ab?: unknown }>(`
    SELECT t.id::text, t.keyword, t.title, t.lp_url AS "lpUrl", t.status, t.test_days AS "testDays", t.started_on::text AS "startedOn", t.ends_on::text AS "endsOn",
           t.result, t.decided_at AS "decidedAt", t.created_at AS "createdAt",
           EXISTS (SELECT 1 FROM arb_lp_cycles c WHERE c.site_id = t.site_id AND c.status IN ('generating', 'running', 'awaiting_decision') AND t.id = ANY(c.lp_test_ids)) AS "inCycle",
           -- 0.18.93 · último aviso de A/B do rewarded que não saiu (agente ou botão), nas últimas 48 h
           (SELECT json_build_object('message', e.message, 'at', e.created_at) FROM arb_agent_events e
             WHERE e.site_id = t.site_id AND e.agent = 'content' AND e.level IN ('warn', 'error') AND e.created_at > now() - interval '48 hours'
               AND strpos(e.message, '"' || t.title || '"') > 0 AND e.message LIKE '%A/B%'
             ORDER BY e.created_at DESC LIMIT 1) AS "abError",
           COALESCE((SELECT json_agg(json_build_object('id', v.id::text, 'seq', v.seq, 'trigger', v.trigger, 'quizQuestions', v.quiz_questions, 'lpUrl', v.lp_url,
                    'status', v.status, 'error', v.error, 'blockId', v.block_id::text, 'blockStatus', b.status, 'taskId', v.task_id::text, 'taskStatus', k.status,
                    'metaCampaignId', k.result->>'metaCampaignId', 'launchedOn', v.launched_on::text, 'campaigns', v.campaigns,
                    'seoStatus', v.seo_status, 'seoNote', v.seo_note, 'retiredAt', v.retired_at) ORDER BY v.seq)
                FROM arb_lp_variants v LEFT JOIN arb_rewarded_blocks b ON b.id = v.block_id LEFT JOIN arb_tasks k ON k.id = v.task_id WHERE v.test_id = t.id), '[]') AS variants
      FROM arb_lp_tests t WHERE t.site_id = $1
     ORDER BY EXISTS (SELECT 1 FROM arb_lp_cycles c WHERE c.site_id = t.site_id AND c.status IN ('generating', 'running', 'awaiting_decision') AND t.id = ANY(c.lp_test_ids)) DESC,
              (t.status = 'testing') DESC, t.created_at DESC LIMIT 20`, [sid]);
  for (const t of lpTests) {
    t.ab = await lpTestRuns(t.id); // 0.18.81 · A/B da Publeno na LP (ciclo 1: teste de 7 dias; ciclo 2: LP aprovada)
    if (t.status === 'testing' && t.startedOn) t.numbers = await lpTestNumbers(site.domain_id, t.id, t.startedOn, addDays(today(), -1)).catch(() => null);
  }
  res.json({ tasks, events, actions, jobs, lpTests });
});

/** 0.18.92 · Gera e inicia já o A/B do rewarded de uma LP na Publeno, quando o agente não o criou. */
agencyRouter.post('/lp-tests/:tid/rewarded-ab', superAdminOnly, async (req, res) => {
  const tid = parse(id, req.params.tid);
  res.json(await createLpAbNow(tid));
});

/** 0.18.63 · Reinicia um teste de LP expirado (terminou sem gasto) ou cancela um em andamento. */
agencyRouter.post('/lp-tests/:tid/:action', superAdminOnly, async (req, res) => {
  const tid = parse(id, req.params.tid);
  const action = parse(z.enum(['restart', 'cancel']), req.params.action);
  const t = await one<{ id: string; site_id: string; status: string; title: string }>(`SELECT id::text, site_id::text, status, title FROM arb_lp_tests WHERE id = $1`, [tid]);
  if (!t) throw notFound('Teste de LP não encontrado.');
  if (action === 'restart' && t.status !== 'expired') throw conflict('lp_test_not_expired', 'Só um teste expirado (sem gasto) pode ser reiniciado.');
  if (action === 'cancel' && t.status !== 'testing') throw conflict('lp_test_closed', 'O teste já terminou.');
  await tx(async (c) => {
    if (action === 'restart') {
      await q(`UPDATE arb_lp_tests SET status = 'testing', started_on = NULL, ends_on = NULL, result = NULL, decided_at = NULL, updated_at = now() WHERE id = $1`, [tid], c);
      await q(`UPDATE arb_lp_variants SET status = CASE WHEN block_id IS NOT NULL AND lp_url IS NOT NULL THEN 'created' ELSE 'pending' END,
                 task_id = NULL, launched_on = NULL, campaigns = 0, attempts = 0, error = NULL, updated_at = now() WHERE test_id = $1`, [tid], c);
      // 0.18.81: o A/B da LP recomeça junto (experimento encerrado sem versão aplicada é refeito)
      await q(`DELETE FROM arb_rewarded_test_runs WHERE lp_test_id = $1 AND status IN ('stopped', 'failed')`, [tid], c);
    } else {
      await q(`UPDATE arb_lp_tests SET status = 'cancelled', decided_at = now(), updated_at = now() WHERE id = $1`, [tid], c);
      await q(`UPDATE arb_lp_variants SET status = 'skipped', updated_at = now() WHERE test_id = $1 AND status IN ('pending', 'created', 'failed')`, [tid], c);
    }
  });
  await q(`INSERT INTO arb_agent_events (site_id, agent, level, message) VALUES ($1, 'orchestrator', 'info', $2)`,
    [t.site_id, `Teste da LP "${t.title}" ${action === 'restart' ? 'reiniciado' : 'cancelado'} por ${req.user!.name ?? 'um SuperAdmin'}.`]);
  if (action === 'restart') requestRun('agency.orchestrator');
  res.json({ ok: true });
});

agencyRouter.put('/tasks/:tid', superAdminOnly, async (req, res) => {
  const tid = parse(id, req.params.tid);
  const b = parse(z.object({ status: z.enum(['pending', 'in_progress', 'done', 'cancelled']), note: z.string().trim().max(1000).optional() }), req.body);
  const t = await one<{ status: string }>(`SELECT status FROM arb_tasks WHERE id = $1`, [tid]);
  if (!t) throw notFound('Tarefa não encontrada.');
  if (['done', 'cancelled', 'failed'].includes(t.status) && ['pending', 'in_progress'].includes(b.status)) {
    throw conflict('task_closed', 'Esta tarefa já foi encerrada. O Orquestrador abre uma nova se ainda for necessária.');
  }
  await q(`UPDATE arb_tasks SET status = $2, updated_by = $3, updated_at = now(),
             finished_at = CASE WHEN $2 IN ('done', 'cancelled') THEN now() ELSE NULL END,
             result = CASE WHEN $4::text IS NULL THEN result ELSE jsonb_build_object('note', $4::text) END
           WHERE id = $1`, [tid, b.status, req.user!.id, b.note ?? null]);
  res.json({ ok: true });
});

agencyRouter.post('/tasks/:tid/publish', superAdminOnly, async (req, res) => {
  const tid = parse(id, req.params.tid);
  const b = parse(z.object({ approvedIds: z.array(id).min(1, 'aprove ao menos um anúncio').max(50) }), req.body);
  const own = await one<{ n: number }>(`SELECT count(*)::int AS n FROM arb_ad_drafts WHERE task_id = $1 AND id = ANY($2::bigint[])`, [tid, b.approvedIds]);
  if ((own?.n ?? 0) !== new Set(b.approvedIds).size) throw notFound('Anúncio não encontrado nesta tarefa.');
  res.json(await publishTask(String(tid), b.approvedIds.map(String), req.user!.id));
});

agencyRouter.post('/tasks/:tid/regenerate', superAdminOnly, async (req, res) => {
  const tid = parse(id, req.params.tid);
  const t = await one(`UPDATE arb_tasks SET status = 'pending', error = NULL, updated_by = $2, updated_at = now() WHERE id = $1 AND kind = 'new_test' AND status = 'review' RETURNING id`, [tid, req.user!.id]);
  if (!t) throw conflict('task_not_review', 'A tarefa não está aguardando revisão.');
  await q(`UPDATE arb_ad_drafts SET status = 'rejected' WHERE task_id = $1`, [tid]);
  requestRun('agency.media-buyer');
  res.json({ ok: true });
});

/**
 * 0.18.58 · "Rodar novamente": devolve à fila do agente uma tarefa encerrada sem entregar o resultado — falhou, foi
 * cancelada, ou foi concluída sem a campanha (Novo teste), sem a LP publicada (Nova LP) ou sem a pauta escolhida (Nova
 * pauta), por exemplo pelo botão "Concluir". A mesma tarefa volta a "Na fila" (o histórico fica nela) e o agente roda na
 * hora. No Novo teste, o início passa para o dia seguinte, no horário do cadastro.
 */
export const RERUN_OUTCOME: Record<string, string> = { new_test: 'metaCampaignId', new_lp: 'url', new_topic: 'chosen' };
agencyRouter.post('/tasks/:tid/rerun', superAdminOnly, async (req, res) => {
  const tid = parse(id, req.params.tid);
  const t = await one<{ id: string; site_id: string; kind: string; status: string; result: Record<string, unknown> | null; payload: Record<string, unknown>; dedupe_key: string | null }>(
    `SELECT id::text, site_id::text, kind, status, result, payload, dedupe_key FROM arb_tasks WHERE id = $1`, [tid]);
  if (!t) throw notFound('Tarefa não encontrada.');
  const outcome = RERUN_OUTCOME[t.kind];
  if (!outcome) throw conflict('task_not_rerunnable', 'Este tipo de tarefa não pode ser rodado de novo.');
  const delivered = t.status === 'done' && t.result != null && outcome in t.result;
  if (!['failed', 'cancelled', 'done'].includes(t.status) || delivered) {
    throw conflict('task_not_rerunnable', delivered ? 'Esta tarefa já entregou o resultado.' : 'A tarefa ainda está aberta.');
  }
  const site = await loadSite(t.site_id);
  if (site.status !== 'active') throw conflict('site_not_active', 'O site precisa estar "Em operação" para os agentes agirem nele.');
  if (t.dedupe_key) {
    const other = await one<{ id: string }>(`SELECT id::text FROM arb_tasks WHERE site_id = $1 AND dedupe_key = $2 AND id <> $3 AND status IN ('pending', 'in_progress', 'review') LIMIT 1`,
      [t.site_id, t.dedupe_key, tid]);
    if (other) throw conflict('task_duplicate', `Já existe a tarefa #${other.id} aberta para o mesmo item; acompanhe por ela.`);
  }
  const prev = t.payload.start as { time?: string } | undefined;
  const payload = t.kind === 'new_test' ? { ...t.payload, start: { date: addDays(today(), 1), time: prev?.time ?? site.campaign_start_time } } : t.payload;
  await tx(async (c) => {
    await q(`UPDATE arb_tasks SET status = 'pending', error = NULL, result = NULL, finished_at = NULL, payload = $2, updated_by = $3, updated_at = now() WHERE id = $1`,
      [tid, JSON.stringify(payload), req.user!.id], c);
    if (t.kind === 'new_test') await q(`UPDATE arb_ad_drafts SET status = 'rejected' WHERE task_id = $1 AND status IN ('draft', 'approved')`, [tid], c);
    if (t.kind === 'new_lp') await q(`UPDATE arb_lp_drafts SET status = 'rejected' WHERE task_id = $1 AND status = 'review'`, [tid], c);
  });
  const agent = t.kind === 'new_test' ? 'media-buyer' : 'content';
  await q(`INSERT INTO arb_agent_events (site_id, agent, level, message) VALUES ($1, $2, 'info', $3)`,
    [t.site_id, agent, `Tarefa #${tid} devolvida à fila por ${req.user!.name ?? 'um SuperAdmin'} (Rodar novamente; estava ${t.status === 'done' ? 'concluída sem resultado' : t.status === 'failed' ? 'com falha' : 'cancelada'}).`]);
  requestRun(t.kind === 'new_test' ? 'agency.media-buyer' : 'agency.content');
  res.json({ ok: true });
});

agencyRouter.get('/notifications', async (req, res) => {
  const unread = req.query.unread === '1';
  const items = await q(`
    SELECT n.id::text, n.site_id::text AS "siteId", d.hostname, n.source, n.severity, n.title, n.message, n.link, n.created_at AS "createdAt",
           n.read_at AS "readAt", u.name AS "readByName"
      FROM arb_notifications n LEFT JOIN arb_sites s ON s.id = n.site_id LEFT JOIN domains d ON d.id = s.domain_id LEFT JOIN users u ON u.id = n.read_by
     WHERE (n.user_id IS NULL OR n.user_id = $1) ${unread ? 'AND n.read_at IS NULL' : ''} ORDER BY n.created_at DESC, n.id DESC LIMIT 200`, [req.user!.id]);
  const c = await one<{ n: number; critical: number }>(`SELECT count(*)::int AS n, (count(*) FILTER (WHERE severity = 'critical'))::int AS critical FROM arb_notifications
     WHERE read_at IS NULL AND (user_id IS NULL OR user_id = $1)`, [req.user!.id]);
  res.json({ items, unread: c?.n ?? 0, unreadCritical: c?.critical ?? 0 });
});

agencyRouter.post('/notifications/read', async (req, res) => {
  const b = parse(z.union([z.object({ ids: z.array(id).min(1).max(500) }), z.object({ all: z.literal(true) })]), req.body);
  // 0.18.46: avisos de outra pessoa (com destinatário) não são marcados por quem não os vê
  if ('all' in b) await q(`UPDATE arb_notifications SET read_at = now(), read_by = $1 WHERE read_at IS NULL AND (user_id IS NULL OR user_id = $1)`, [req.user!.id]);
  else await q(`UPDATE arb_notifications SET read_at = now(), read_by = $1 WHERE read_at IS NULL AND id = ANY($2::bigint[]) AND (user_id IS NULL OR user_id = $1)`, [req.user!.id, b.ids]);
  res.json({ ok: true });
});

/** 0.18.44 · Libera uma trava do Guardião de risco. Na trava do GAM, os sinais até ontem ficam dados como conferidos. */
agencyRouter.post('/sites/:id/risk/release', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  const b = parse(z.object({ kind: z.enum(['account', 'spend', 'gam']) }), req.body);
  await loadSite(sid);
  await q(`UPDATE arb_sites SET risk_holds = risk_holds - $2::text,
             risk_gam_released_through = CASE WHEN $2 = 'gam' THEN $3::date ELSE risk_gam_released_through END
           WHERE id = $1`, [sid, b.kind, addDays(today(), -1)]);
  await q(`INSERT INTO arb_agent_events (site_id, agent, level, message) VALUES ($1, 'risk-guardian', 'info', $2)`,
    [sid, `Trava "${b.kind === 'gam' ? 'sinal do GAM' : b.kind === 'spend' ? 'teto de gasto' : 'conta de anúncio'}" liberada por ${req.user!.name ?? 'um SuperAdmin'}.`]);
  res.json({ ok: true });
});

agencyRouter.post('/tasks/:tid/publish-lp', superAdminOnly, async (req, res) => {
  const r = await publishLp(String(parse(id, req.params.tid)), req.user!.id);
  if (r.lpTestId) requestRun('agency.content');   // 0.18.63: prepara as variantes da LP na hora
  res.json(r);
});

agencyRouter.post('/tasks/:tid/rewrite', superAdminOnly, async (req, res) => {
  const tid = parse(id, req.params.tid);
  const b = parse(z.object({ notes: z.string().trim().max(1500).optional() }), req.body ?? {});
  const t = await one(`UPDATE arb_tasks SET status = 'pending', error = NULL, updated_by = $2, updated_at = now(),
                         payload = CASE WHEN $3::text IS NULL THEN payload - 'notes' ELSE payload || jsonb_build_object('notes', $3::text) END
                       WHERE id = $1 AND kind = 'new_lp' AND status = 'review' RETURNING id`, [tid, req.user!.id, b.notes || null]);
  if (!t) throw conflict('task_not_review', 'A LP não está aguardando revisão.');
  await q(`UPDATE arb_lp_drafts SET status = 'rejected' WHERE task_id = $1 AND status = 'review'`, [tid]);
  requestRun('agency.content');
  res.json({ ok: true });
});

/** 0.18.48 · Pesquisa de pauta sob demanda: abre a tarefa Nova pauta do site e roda a cadeia de conteúdo na hora. */
agencyRouter.post('/sites/:id/topics/request', superAdminOnly, async (req, res) => {
  const sid = parse(id, req.params.id);
  const b = parse(z.object({ needed: z.number().int().min(1).max(5).default(1) }), req.body ?? {});
  const site = await loadSite(sid);
  if (site.status !== 'active') throw conflict('site_not_active', 'O site precisa estar "Em operação" para os agentes agirem nele.');
  const t = await one<{ id: string }>(`
    INSERT INTO arb_tasks (site_id, agent, kind, title, payload, dedupe_key, created_by, updated_by) VALUES ($1, 'keyword-research', 'new_topic', $2, $3, 'topic', 'manual', $4)
    ON CONFLICT (site_id, dedupe_key) WHERE status IN ('pending', 'in_progress', 'review') DO NOTHING RETURNING id::text`,
    [sid, `Nova pauta para ${site.hostname}`, JSON.stringify({ niche: site.niche, languages: site.languages, countries: site.target_geos, needed: b.needed }), req.user!.id]);
  if (!t) throw conflict('topic_open', 'Já há uma pesquisa de pauta na fila deste site.');
  await q(`INSERT INTO arb_agent_events (site_id, agent, level, message) VALUES ($1, 'content', 'info', $2)`,
    [sid, `Pesquisa de pauta pedida por ${req.user!.name ?? 'um SuperAdmin'} (${b.needed} pauta(s)). Tarefa #${t.id}.`]);
  res.status(201).json({ taskId: t.id, run: requestRun('agency.content') });
});

agencyRouter.post('/agents/run', superAdminOnly, async (req, res) => {
  const b = parse(z.object({ job: z.enum(AGENT_JOBS) }), req.body);
  res.status(202).json({ status: requestRun(b.job) });
});
