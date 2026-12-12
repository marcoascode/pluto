/**
 * 0.18.26 · Agência Autônoma — Fase 0: testes de conexão e checklist de cada site.
 * Os testes só LEEM (nenhuma escrita em WordPress, Meta, Google Ads ou provedor de imagem).
 * Segredos são decifrados só aqui, usados no cabeçalho da requisição e nunca logados nem devolvidos.
 */
import { config } from '../config.js';
import { one } from '../db.js';
import { decrypt } from '../lib/crypto.js';
import { getPermissions, graphGet, toHttpError } from './metaGraph.js';
import { ctx as googleAdsCtx, gaql } from './sync/googleAds.js';
import { requestJson, SyncError } from './sync/http.js';
import { checkClaudeKey, type ClaudeKeyCheck } from './agencyCosts.js';

export type CheckKey = 'wp' | 'meta' | 'googleAds' | 'image' | 'claude';
export interface CheckResult { ok: boolean; at: string; message: string; details?: Record<string, unknown> }
export type Checks = Partial<Record<CheckKey, CheckResult | null>>;

/** Linha de arb_sites com o hostname do domínio (como sai de SITE_SQL em routes/agency.ts). */
export interface SiteRow {
  id: string; domain_id: string; hostname: string; gam_account_id: string | null; niche: string; languages: string[]; target_geos: string[];
  publeno_confirmed: boolean; wp_url: string | null; wp_username: string; wp_app_password_enc: Buffer | null;
  meta_business_id: string | null; meta_system_user_id: string | null; meta_system_user_name: string | null; meta_token_enc: Buffer | null;
  meta_ad_account_id: string | null; meta_page_id: string | null; meta_pixel_id: string | null; meta_domain_verified: boolean;
  google_ads_customer_id: string | null; image_provider: string | null; image_api_key_enc: Buffer | null; ai_monthly_cap_usd: number | null;
  operation_start_date: string | null; checks: Checks;
  /** 0.18.31: chave da API do Claude do site (custo separado por site) */
  anthropic_api_key_enc: Buffer | null; anthropic_api_key_id: string | null; anthropic_api_key_name: string | null;
  /** 0.18.51: páginas de vagas do site para o "algo a mais" das LPs */
  extra_pages: ExtraPage[];
  /** 0.18.52: modelo e cor do botão do "algo a mais" (lido com normCta) */
  cta_style: unknown;
}

/** 0.18.51 · Página do site que entrega o "algo a mais" de uma área (ou a geral, quando nenhuma área combina). */
export interface ExtraPage { label: string; url: string; keywords: string; general: boolean }

const now = () => new Date().toISOString();
const ok = (message: string, details?: Record<string, unknown>): CheckResult => ({ ok: true, at: now(), message, details });
const fail = (message: string, details?: Record<string, unknown>): CheckResult => ({ ok: false, at: now(), message, details });
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const bare = (h: string) => h.toLowerCase().replace(/^www\./, '');

/* ---------------- WordPress ---------------- */
/** URL base do WordPress: a cadastrada ou https://<domínio>. Só https e só o próprio domínio do site (nunca outro host). */
export function wpBase(site: Pick<SiteRow, 'wp_url' | 'hostname'>): string {
  const raw = (site.wp_url || `https://${site.hostname}`).trim().replace(/\/+$/, '');
  const u = new URL(raw);
  if (u.protocol !== 'https:') throw new Error('A URL do WordPress precisa começar com https://.');
  if (bare(u.hostname) !== bare(site.hostname)) throw new Error(`A URL do WordPress precisa ser do próprio site (${site.hostname}).`);
  return `${u.origin}${u.pathname === '/' ? '' : u.pathname}`;
}

async function checkWp(site: SiteRow): Promise<CheckResult> {
  if (!site.wp_app_password_enc) return fail('Informe a Application Password do usuário pluto-agent.');
  let base: string;
  try { base = wpBase(site); } catch (e) { return fail(errText(e)); }
  const auth = Buffer.from(`${site.wp_username}:${decrypt(site.wp_app_password_enc)}`).toString('base64');
  try {
    // redirect manual: a credencial nunca segue para outro endereço
    const r = await fetch(`${base}/wp-json/wp/v2/users/me?context=edit`, { headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(20_000) });
    if (r.status >= 300 && r.status < 400) return fail(`O WordPress redirecionou para ${r.headers.get('location') ?? 'outro endereço'}. Ajuste a URL do WordPress no cadastro.`);
    const text = await r.text();
    let j: any = null;
    try { j = JSON.parse(text); } catch { /* resposta não-JSON */ }
    if (r.status === 401 || r.status === 403) return fail(`O WordPress recusou o login (${j?.code ?? `HTTP ${r.status}`}). Confira o usuário e a Application Password e se algum plugin de segurança bloqueia a REST API.`);
    if (!r.ok || !j) return fail(`A REST API do WordPress não respondeu como esperado (HTTP ${r.status}). Confira se /wp-json está acessível.`);
    const roles: string[] = Array.isArray(j.roles) ? j.roles : [];
    const details = { user: j.username ?? j.slug ?? null, name: j.name ?? null, roles };
    if (!roles.some((x) => x === 'editor' || x === 'administrator')) return fail(`Login aceito, mas o usuário tem o perfil ${roles.join(', ') || 'desconhecido'}. Ele precisa ser Editor (ou Administrador) para publicar.`, details);
    return ok(`Login aceito como ${j.name ?? site.wp_username} (${roles.join(', ')}).`, details);
  } catch (e) {
    return fail(`Não foi possível acessar o WordPress: ${errText(e)}`);
  }
}

/* ---------------- Meta (System User) ---------------- */
/** 0.18.29: pages_manage_ads saiu (serve a lead ads; anunciar pela Página exige só ads_management + a Página atribuída ao System User).
 *  Recomendadas a mais e não exigidas: pages_show_list. Não marcar pages_manage_posts: a Agência não publica no feed da Página. */
const META_SCOPES = ['ads_management', 'ads_read', 'business_management', 'pages_read_engagement'] as const;
const ACCOUNT_STATUS: Record<number, string> = { 1: 'ativa', 2: 'desativada', 3: 'com pagamento pendente', 7: 'em análise de risco', 8: 'com acerto pendente', 9: 'em período de carência', 100: 'aguardando encerramento', 101: 'encerrada' };

async function checkMeta(site: SiteRow): Promise<{ result: CheckResult; systemUser?: { id: string; name: string } }> {
  if (!site.meta_token_enc) return { result: fail('Informe o token do System User.') };
  const missing = [!site.meta_ad_account_id && 'conta de anúncio', !site.meta_page_id && 'Página', !site.meta_pixel_id && 'pixel/conjunto de dados'].filter(Boolean);
  const token = decrypt(site.meta_token_enc);
  const problems: string[] = [];
  const details: Record<string, unknown> = {};
  let systemUser: { id: string; name: string } | undefined;
  try {
    const me = await graphGet<{ id: string; name?: string }>(token, 'me', { fields: 'id,name' });
    systemUser = { id: String(me.id), name: me.name ?? '' };
    details.systemUser = systemUser;
  } catch (e) {
    return { result: fail(`Token recusado pela Meta: ${toHttpError(e).message}`) };
  }
  try {
    const p = await getPermissions(token);
    const lack = META_SCOPES.filter((s) => !p.granted.includes(s));
    details.scopes = p.granted;
    if (lack.length) problems.push(`Faltam permissões no token: ${lack.join(', ')}. Gere o token do System User marcando todas.`);
  } catch { /* alguns tokens não expõem /me/permissions: as leituras abaixo confirmam o acesso */ }
  if (site.meta_ad_account_id) {
    try {
      const a = await graphGet<any>(token, `act_${site.meta_ad_account_id}`, { fields: 'name,account_status,currency,timezone_name,business{id},user_tasks' });
      details.adAccount = { name: a.name ?? null, status: a.account_status ?? null, currency: a.currency ?? null, timezone: a.timezone_name ?? null };
      if (a.account_status !== 1) problems.push(`A conta de anúncio está ${ACCOUNT_STATUS[a.account_status] ?? `com status ${a.account_status}`}.`);
      const tasks: string[] | null = Array.isArray(a.user_tasks) ? a.user_tasks : null;
      if (tasks && tasks.length && !tasks.includes('ADVERTISE') && !tasks.includes('MANAGE')) problems.push('O System User não tem acesso para anunciar na conta (atribua "Gerenciar campanhas" ou controle total).');
      if (site.meta_business_id && a.business?.id && String(a.business.id) !== site.meta_business_id) problems.push(`A conta de anúncio pertence a outro BM (${a.business.id}).`);
    } catch (e) { problems.push(`Conta de anúncio: ${toHttpError(e).message}`); }
  }
  if (site.meta_page_id) {
    try { const pg = await graphGet<any>(token, site.meta_page_id, { fields: 'id,name' }); details.page = { id: String(pg.id), name: pg.name ?? null }; }
    catch (e) { problems.push(`Página: ${toHttpError(e).message}`); }
  }
  if (site.meta_pixel_id) {
    try { const px = await graphGet<any>(token, site.meta_pixel_id, { fields: 'id,name,last_fired_time' }); details.pixel = { id: String(px.id), name: px.name ?? null, lastFiredAt: px.last_fired_time ?? null }; }
    catch (e) { problems.push(`Pixel: ${toHttpError(e).message}`); }
  }
  if (missing.length) problems.push(`Falta informar: ${missing.join(', ')}.`);
  if (!site.meta_domain_verified) problems.push(`Confirme a verificação do domínio ${site.hostname} no BM.`);
  const result = problems.length ? fail(problems.join(' '), details) : ok(`System User ${systemUser?.name || systemUser?.id} com acesso à conta, à Página e ao pixel.`, details);
  return { result, systemUser };
}

/* ---------------- Google Ads (Keyword Planner) ---------------- */
export const GEO: Record<string, number> = { US: 2840, CA: 2124, GB: 2826, IE: 2372, ES: 2724, MX: 2484, DE: 2276, FR: 2250, IT: 2380, PT: 2620, AU: 2036, AR: 2032, CO: 2170, CL: 2152,
  /* 0.18.96 · países do modelo de site do zero */ BR: 2076, NZ: 2554, PE: 2604, ZA: 2710, IN: 2356, PH: 2608 };
export const LANG_ID: Record<string, number> = { en: 1000, es: 1003, pt: 1014, fr: 1002, de: 1001, it: 1004 };
const SEED: Record<string, Record<string, string>> = {
  jobs: { en: 'remote jobs', es: 'ofertas de empleo' }, courses: { en: 'online courses', es: 'cursos online' },
  games: { en: 'online games', es: 'juegos online' }, other: { en: 'how to', es: 'como' },
};

async function checkGoogleAds(site: SiteRow): Promise<CheckResult> {
  const cid = site.google_ads_customer_id;
  if (!cid) return fail('Informe o customer ID (10 dígitos) de uma conta sob a MCC.');
  try {
    const c = await googleAdsCtx();
    const [row] = await gaql<any>(c, cid, 'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.manager FROM customer LIMIT 1');
    const cust = row?.customer ?? {};
    const lang = site.languages[0] ?? 'en';
    const geo = site.target_geos.find((g) => GEO[g]) ?? 'US';
    const seed = SEED[site.niche]?.[lang] ?? SEED[site.niche]?.en ?? 'remote jobs';
    const url = `${config.api.googleAds}/${config.oauth.googleAdsApiVersion}/customers/${cid}:generateKeywordIdeas`;
    const headers = { Authorization: `Bearer ${c.token}`, 'developer-token': config.oauth.googleAdsDeveloperToken!, 'login-customer-id': c.mcc };
    const j = await requestJson<{ results?: any[] }>(url, { method: 'POST', headers, retries: 1, timeoutMs: 60_000, body: {
      language: `languageConstants/${LANG_ID[lang] ?? 1000}`, geoTargetConstants: [`geoTargetConstants/${GEO[geo]}`],
      keywordPlanNetwork: 'GOOGLE_SEARCH', keywordSeed: { keywords: [seed] }, pageSize: 20,
    } });
    const micros = (v: unknown) => (v == null ? null : Math.round(Number(v) / 10_000) / 100);
    const sample = (j.results ?? []).map((r) => ({ keyword: String(r.text ?? ''), searches: r.keywordIdeaMetrics?.avgMonthlySearches != null ? Number(r.keywordIdeaMetrics.avgMonthlySearches) : null,
      bidLow: micros(r.keywordIdeaMetrics?.lowTopOfPageBidMicros), bidHigh: micros(r.keywordIdeaMetrics?.highTopOfPageBidMicros) }))
      .sort((a, b) => (b.bidHigh ?? 0) - (a.bidHigh ?? 0)).slice(0, 5);
    const details = { customer: { id: String(cust.id ?? cid), name: cust.descriptiveName ?? null, currency: cust.currencyCode ?? null, manager: !!cust.manager }, seed, geo, language: lang, sample };
    if (!sample.length) return fail(`A conta respondeu, mas o Keyword Planner não devolveu ideias para "${seed}" (${geo}).`, details);
    return ok(`Keyword Planner respondeu: ${sample.length} ideias para "${seed}" (${geo}/${lang}).`, details);
  } catch (e) {
    const msg = e instanceof SyncError && e.code === 'not_configured' ? e.message : `Google Ads: ${errText(e)}`;
    return fail(msg);
  }
}

/* ---------------- provedor de imagem ---------------- */
export const IMAGE_PROVIDERS = [
  { key: 'google', label: 'Google — Imagen 4 / Gemini (Gemini API)', testable: true },
  { key: 'openai', label: 'OpenAI — gpt-image-1', testable: true },
  { key: 'flux', label: 'FLUX — Black Forest Labs', testable: false },
  { key: 'ideogram', label: 'Ideogram', testable: false },
] as const;

async function checkImage(site: SiteRow): Promise<CheckResult> {
  if (!site.image_provider) return fail('Escolha o provedor de imagem.');
  if (!site.image_api_key_enc) return fail('Informe a chave de API do provedor de imagem.');
  const key = decrypt(site.image_api_key_enc);
  try {
    if (site.image_provider === 'google') {
      await requestJson('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { headers: { 'x-goog-api-key': key }, retries: 1, timeoutMs: 20_000 });
      return ok('Chave aceita pela Gemini API.');
    }
    if (site.image_provider === 'openai') {
      await requestJson('https://api.openai.com/v1/models', { headers: { Authorization: `Bearer ${key}` }, retries: 1, timeoutMs: 20_000 });
      return ok('Chave aceita pela API da OpenAI.');
    }
    return ok('Chave salva. Este provedor não tem teste sem gerar imagem: a chave é validada na primeira geração (Fase 4).', { untested: true });
  } catch (e) {
    return fail(`O provedor recusou a chave: ${errText(e)}`);
  }
}

/** Roda os testes pedidos (ou todos) e devolve os resultados; quem chama grava em arb_sites.checks. */
export async function runChecks(site: SiteRow, only?: CheckKey[]): Promise<{ checks: Checks; systemUser?: { id: string; name: string }; claudeKey?: ClaudeKeyCheck['key'] }> {
  const want = (k: CheckKey) => !only || only.includes(k);
  const [wp, meta, googleAds, image, claude] = await Promise.all([
    want('wp') ? checkWp(site) : null,
    want('meta') ? checkMeta(site) : null,
    want('googleAds') ? checkGoogleAds(site) : null,
    want('image') ? checkImage(site) : null,
    want('claude') ? checkClaudeKey(site.id, site.anthropic_api_key_enc) : null,
  ]);
  const checks: Checks = { ...site.checks };
  if (wp) checks.wp = wp;
  if (meta) checks.meta = meta.result;
  if (googleAds) checks.googleAds = googleAds;
  if (image) checks.image = image;
  if (claude) checks.claude = claude.ok ? ok(claude.message, { keyId: claude.key?.id, keyName: claude.key?.name, workspaceId: claude.key?.workspaceId }) : fail(claude.message);
  return { checks, systemUser: meta?.systemUser, claudeKey: claude?.key };
}

/* ---------------- checklist ---------------- */
export type ItemStatus = 'ok' | 'pending' | 'error';
export interface ChecklistItem { key: string; label: string; status: ItemStatus; message: string }

const fromCheck = (c: CheckResult | null | undefined, filled: boolean, pendingMsg: string): Pick<ChecklistItem, 'status' | 'message'> =>
  !filled ? { status: 'pending', message: pendingMsg }
    : !c ? { status: 'pending', message: 'Dados salvos. Clique em "Testar conexões".' }
      : { status: c.ok ? 'ok' : 'error', message: c.message };

/**
 * 0.18.38: 'warn' = a rede sincronizou, mas descartou ou estimou linhas. Os avisos valem para a rede inteira (que pode ter
 * outros sites, de gestores), então só bloqueiam a Agência quando citam o próprio site; nos demais casos o item fica ok
 * e a mensagem mostra os avisos.
 */
function gamItem(gam: { name: string; status: string; message: string | null } | null, hostname: string): Pick<ChecklistItem, 'status' | 'message'> {
  if (!gam) return { status: 'pending', message: 'Escolha a rede do Google Ad Manager do site.' };
  if (gam.status === 'ok') return { status: 'ok', message: gam.name };
  if (gam.status === 'warn' && !(gam.message ?? '').toLowerCase().includes(hostname.toLowerCase())) {
    return { status: 'ok', message: `${gam.name}: sincronizada, com avisos da rede que não envolvem este site (${gam.message ?? 'sem detalhe'})` };
  }
  return { status: 'error', message: `${gam.name}: ${gam.message ?? gam.status}` };
}

export async function checklist(site: SiteRow): Promise<ChecklistItem[]> {
  const gam = site.gam_account_id
    ? await one<{ name: string; status: string; message: string | null }>(`SELECT name, status, message FROM integration_accounts WHERE id = $1`, [site.gam_account_id])
    : null;
  // 0.18.28: a Agência exige o rastreador v1.3 (só ele alimenta tracker_hourly: sessões, hora, formatos e funil do rewarded)
  const trk = await one<{ pv: number | null; ss: number | null }>(`SELECT sum(pageviews)::bigint AS pv, sum(sessions)::bigint AS ss FROM tracker_hourly WHERE domain_id = $1 AND hour >= now() - interval '3 days'`, [site.domain_id]);
  const old = await one<{ pv: number | null }>(`SELECT sum(pageviews)::bigint AS pv FROM tracker_daily WHERE domain_id = $1 AND date >= current_date - 3`, [site.domain_id]);
  const c = site.checks ?? {};
  const pv = Number(trk?.pv ?? 0), sessions = Number(trk?.ss ?? 0), oldPv = Number(old?.pv ?? 0);
  const tracker = pv > 0
    ? { status: 'ok' as const, message: `Rastreador v1.3: ${sessions.toLocaleString('pt-BR')} visitas e ${pv.toLocaleString('pt-BR')} pageviews nos últimos 3 dias.` }
    : oldPv > 0
      ? { status: 'error' as const, message: 'O site ainda usa o rastreador antigo (v1.2). Troque pelo código v1.3 em Diagnóstico da atribuição → "Código do rastreador".' }
      : { status: 'pending' as const, message: 'Nenhum dado nos últimos 3 dias: instale o rastreador v1.3 no cabeçalho do site, acima da tag do GTM.' };
  return [
    { key: 'gam', label: 'Rede GAM', ...gamItem(gam, site.hostname) },
    { key: 'publeno', label: 'Scripts da Publeno (key-values, rewarded com recusa, CMP)', status: site.publeno_confirmed ? 'ok' : 'pending', message: site.publeno_confirmed ? 'Confirmado no site.' : 'Confirme que os scripts da Publeno estão ativos no GTM do site.' },
    { key: 'tracker', label: 'Rastreador do Pluto v1.3 recebendo dados', ...tracker },
    { key: 'wp', label: 'WordPress (pluto-agent + Application Password)', ...fromCheck(c.wp, !!site.wp_app_password_enc, 'Informe a Application Password do usuário pluto-agent.') },
    { key: 'meta', label: 'Meta (System User, conta, Página, pixel e domínio verificado)', ...fromCheck(c.meta, !!(site.meta_token_enc && site.meta_ad_account_id && site.meta_page_id && site.meta_pixel_id), 'Informe o token do System User, a conta de anúncio, a Página e o pixel.') },
    { key: 'googleAds', label: 'Google Ads (Keyword Planner)', ...fromCheck(c.googleAds, !!site.google_ads_customer_id, 'Informe o customer ID sob a MCC.') },
    { key: 'image', label: 'Provedor de imagem', ...fromCheck(c.image, !!(site.image_provider && site.image_api_key_enc), 'Escolha o provedor e informe a chave de API.') },
    { key: 'claude', label: 'Claude (API) — chave exclusiva do site', ...fromCheck(c.claude, !!site.anthropic_api_key_enc, 'Crie uma chave na Claude Console só para este site e informe-a.') },
    { key: 'aiCap', label: 'Teto mensal de IA', status: site.ai_monthly_cap_usd != null && site.ai_monthly_cap_usd > 0 ? 'ok' : 'pending', message: site.ai_monthly_cap_usd ? `US$ ${Number(site.ai_monthly_cap_usd).toFixed(2)} por mês.` : 'Defina o teto mensal de gasto com IA.' },
    { key: 'start', label: 'Data de início da operação', status: site.operation_start_date ? 'ok' : 'pending', message: site.operation_start_date ? `A partir de ${site.operation_start_date.split('-').reverse().join('/')}.` : 'Defina a data de início.' },
  ];
}
