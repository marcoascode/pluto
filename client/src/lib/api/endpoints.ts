/**
 * Um lugar só com TODAS as rotas que o servidor Node.js precisa expor.
 * A documentação completa (parâmetros e respostas) está em docs/API.md.
 */
import { api, API_BASE } from './client';
import type * as T from '@/types/api';
import type { Payout, PayoutMethod } from '@/lib/financeOps';

type P = T.PeriodQuery;

export const authApi = {
  me: () => api.get<{ user: T.User }>('/auth/me'),
  login: (b: T.LoginRequest) => api.post<T.LoginResponse>('/auth/login', b),
  logout: () => api.post<void>('/auth/logout'),
  forgot: (email: string) => api.post<void>('/auth/forgot-password', { email }),
  resetPassword: (token: string, newPassword: string) => api.post<void>('/auth/reset-password', { token, newPassword }),
  changePassword: (currentPassword: string | null, newPassword: string) => api.post<void>('/auth/change-password', { currentPassword, newPassword }),
  /* 0.18.18 · verificação em duas etapas (TOTP) */
  login2fa: (b: T.Login2faRequest) => api.post<{ user: T.User; recoveryLeft: number }>('/auth/login/2fa', b),
  mfa: () => api.get<T.MfaInfo>('/auth/2fa'),
  mfaSetup: () => api.post<T.MfaSetup>('/auth/2fa/setup'),
  mfaActivate: (code: string) => api.post<{ recoveryCodes: string[] }>('/auth/2fa/activate', { code }),
  mfaVerify: (b: { code?: string; recoveryCode?: string }) => api.post<T.MfaInfo>('/auth/2fa/verify', b),
  mfaDisable: (b: { code?: string; recoveryCode?: string }) => api.post<void>('/auth/2fa/disable', b),
};

export const meApi = {
  /** Domínios que o usuário pode ver (todos para Admin/SuperAdmin; os do Squad para Gestor). */
  domains: (company?: string) => api.get<{ domains: string[] }>('/me/domains', { company }),
  /** Empresas que o usuário vê (seletor do topo). */
  companies: () => api.get<{ companies: T.MyCompany[] }>('/me/companies'),
  /** 0.18.13: meio de recebimento da comissão (o próprio usuário edita). */
  payout: () => api.get<Payout>('/me/payout'),
  savePayout: (b: { method: PayoutMethod | null; methodOther: string | null; key: string | null }) => api.put<Payout>('/me/payout', b),
};

export const companiesApi = {
  overview: (id: string, q: P) => api.get<T.CompanyOverviewResponse>(`/companies/${encodeURIComponent(id)}/overview`, { ...q, company: undefined }),
};

export const searchApi = {
  search: (q: string) => api.get<{ results: T.SearchResult[] }>('/search', { q }),
};

export const prefsApi = {
  get: () => api.get<T.Preferences>('/me/preferences'),
  save: (p: T.Preferences) => api.put<T.Preferences>('/me/preferences', p),
};

export const dashboardApi = {
  get: (q: P) => api.get<T.DashboardResponse>('/dashboard', { ...q }),
};

export const domainsApi = {
  summary: (q: P) => api.get<{ domains: T.DomainSummary[] }>('/domains/summary', { ...q }),
  detail: (domain: string, q: P) => api.get<T.DomainDetailResponse>(`/domains/${encodeURIComponent(domain)}`, { ...q }),
};

export const campaignsApi = {
  list: (q: P & { platform: T.Platform; accountId?: string; includePaused?: boolean }) => api.get<T.CampaignsResponse>('/campaigns', { ...q }),
  children: (platform: T.Platform, id: string, q: P) => api.get<T.CampaignChildrenResponse>(`/campaigns/${platform}/${id}/children`, { ...q }),
  countries: (platform: T.Platform, id: string, q: P) => api.get<T.CampaignCountriesResponse>(`/campaigns/${platform}/${id}/countries`, { ...q }),
};

/** 0.18.20 · edição Google Ads (0.18.61: todo usuário com o módulo, sem flag; Gestor/Gerente: 2FA há menos de 15 min, senão 403 mfa_required) */
export const gadsApi = {
  /** CPA desejado (moeda da conta) ou ROAS desejado (razão) — vai para a campanha e todos os grupos ativos */
  setTarget: (campaignId: string, value: number) => api.put<T.GadsEditResponse>(`/google-ads/campaigns/${encodeURIComponent(campaignId)}/target`, { value }, { timeoutMs: 90_000 }),
  /** 0.18.21 · placements (escopo = a pesquisa da tela de Placements) */
  excludePlacements: (q: T.PlacementQuery, b: { placements: string[]; target: 'campaigns' | 'list'; campaignIds?: string[] }) => api.post<T.PlacementEditResult>('/google-ads/placements/exclude', b, { query: { ...q }, timeoutMs: 120_000 }),
  targetPlacements: (q: T.PlacementQuery, b: { placements: string[]; campaignId: string }) => api.post<T.PlacementEditResult>('/google-ads/placements/target', b, { query: { ...q }, timeoutMs: 120_000 }),
  removePlacements: (q: T.PlacementQuery, resources: string[]) => api.post<T.PlacementEditResult>('/google-ads/placements/remove', { resources }, { query: { ...q }, timeoutMs: 120_000 }),
  /** 0.18.24 · pausar/ativar e excluir campanha (excluir é definitivo; o servidor confere o nome digitado) */
  setStatus: (campaignId: string, status: 'ENABLED' | 'PAUSED') => api.put<{ status: 'ok' | 'validated'; campaignStatus: string | null; readError?: string | null }>(`/google-ads/campaigns/${encodeURIComponent(campaignId)}/status`, { status }, { timeoutMs: 90_000 }),
  removeCampaign: (campaignId: string, confirmName: string) => api.del<{ status: 'ok' | 'validated'; campaignStatus: string | null; readError?: string | null }>(`/google-ads/campaigns/${encodeURIComponent(campaignId)}`, { confirmName }),
  setBudget: (campaignId: string, amount: number) => api.put<T.GadsEditResponse>(`/google-ads/campaigns/${encodeURIComponent(campaignId)}/budget`, { amount }, { timeoutMs: 90_000 }),
};

/** 0.18.59 · Meta Ads: pausar/ativar/excluir campanha, conjunto e anúncio (0.18.61: todo usuário com o módulo, sem flag; Gestor/Gerente: 2FA há menos de 15 min; excluir confere o nome digitado) */
export type MetaLevel = 'campaign' | 'adset' | 'ad';
type MetaStatusResp = { status: 'ok'; metaStatus: string | null; readError?: string | null };
const metaPath = (level: MetaLevel, campaignId: string, id: string) =>
  `/meta-ads/campaigns/${encodeURIComponent(campaignId)}${level === 'campaign' ? '' : `/${level === 'adset' ? 'adsets' : 'ads'}/${encodeURIComponent(id)}`}`;
export const metaAdsApi = {
  setStatus: (level: MetaLevel, campaignId: string, id: string, status: 'ACTIVE' | 'PAUSED') => api.put<MetaStatusResp>(`${metaPath(level, campaignId, id)}/status`, { status }, { timeoutMs: 90_000 }),
  remove: (level: MetaLevel, campaignId: string, id: string, confirmName: string) => api.del<MetaStatusResp>(metaPath(level, campaignId, id), { confirmName }),
};

export const placementsApi = {
  /** Contas e campanhas Google Ads do domínio (seletores da tela). */
  filters: (domain: string, p?: { from: string; to: string }) => api.get<T.PlacementFiltersResponse>('/placements/filters', { domain, ...p }),
  list: (q: T.PlacementQuery) => api.get<T.PlacementsResponse>('/placements', { ...q }),
  /** Campanhas que gastaram no placement (level=root agrupa os subdomínios). */
  campaigns: (q: T.PlacementQuery & { placement: string; level: 'root' | 'host' }) => api.get<T.PlacementCampaignsResponse>('/placements/campaigns', { ...q }),
  /** 0.18.21: abas Excluídos / Segmentados (lidas ao vivo no Google Ads) */
  criteria: (q: T.PlacementQuery) => api.get<T.PlacementCriteriaResponse>('/placements/criteria', { ...q }),
};

export const urlsApi = {
  list: (q: P & { origin?: string }) => api.get<T.UrlsResponse>('/urls', { ...q }),
};

export const reportsApi = {
  /** Um dia por linha do mês pedido (YYYY-MM). */
  daily: (q: T.ReportQuery & { month: string }) => api.get<T.DailyReportResponse>('/reports/daily', { ...q }),
  /** Um mês por linha, os últimos `months` meses (inclui o mês atual). */
  monthly: (q: T.ReportQuery & { months: number }) => api.get<T.MonthlyReportResponse>('/reports/monthly', { ...q }),
};

export const gamApi = {
  summary: (q: P) => api.get<T.GamSummaryResponse>('/gam/summary', { ...q }),
};

export const attributionApi = {
  health: (q: P) => api.get<T.AttributionHealthResponse>('/attribution/health', { ...q }),
  templates: () => api.get<T.UtmTemplates>('/utm/templates'),
  debug: (url: string) => api.post<T.UtmDebugResponse>('/utm/debug', { url }),
};

export const fxApi = {
  latest: () => api.get<T.FxLatest>('/fx/latest'),
  history: (days = 10) => api.get<{ rows: T.FxHistoryRow[] }>('/fx/history', { days }),
};

/* ----- somente Admin/SuperAdmin (o servidor devolve 403 para Gestor; conectar e frequência só SuperAdmin) ----- */
export const integrationsApi = {
  status: () => api.get<T.IntegrationsResponse>('/admin/integrations'),
  startOAuth: (provider: 'google-ads' | 'meta' | 'gam') => api.post<T.OAuthStartResponse>(`/admin/integrations/${provider}/oauth/start`),
  setGoogleImport: (accountId: string, imported: boolean) => api.patch<void>(`/admin/integrations/google-ads/accounts/${accountId}`, { imported }),
  syncNow: (provider: 'google-ads' | 'meta' | 'gam' | 'publeno') => api.post<void>(`/admin/integrations/${provider}/sync`),
  /* CRUD das contas de cada integração */
  accounts: (p: T.Provider) => api.get<{ accounts: T.IntegrationAccount[] }>(`/admin/integrations/${p}/accounts`),
  createAccount: (p: T.Provider, b: T.IntegrationAccountInput) => api.post<T.IntegrationAccount>(`/admin/integrations/${p}/accounts`, b),
  updateAccount: (p: T.Provider, id: string, b: Partial<T.IntegrationAccountInput>) => api.patch<T.IntegrationAccount>(`/admin/integrations/${p}/accounts/${encodeURIComponent(id)}`, b),
  deleteAccount: (p: T.Provider, id: string) => api.del<void>(`/admin/integrations/${p}/accounts/${encodeURIComponent(id)}`),
  /* Frequência das sincronizações */
  syncSettings: () => api.get<{ settings: T.SyncSetting[] }>('/admin/sync-settings'),
  updateSyncSetting: (id: string, b: { everyMinutes?: number; enabled?: boolean; windowMode?: 'days' | 'incremental'; windowDays?: number; retentionDays?: number | null }) => api.patch<T.SyncSetting>(`/admin/sync-settings/${encodeURIComponent(id)}`, b),
};

/* 0.18.31 · Integrações → Publeno (token, moeda e fonte da receita: só SuperAdmin) */
export const publenoApi = {
  status: () => api.get<T.PublenoStatus>('/admin/publeno'),
  saveConnection: (b: { token?: string; currency: 'USD' | 'BRL' }) => api.put<{ ok: true }>('/admin/publeno/connection', b),
  disconnect: () => api.del<void>('/admin/publeno/connection'),
  test: () => api.post<T.PublenoTestResponse>('/admin/publeno/test'),
  pushes: () => api.get<{ pushes: T.PublenoPush[] }>('/admin/publeno/pushes'),
  sendPush: (b: T.PublenoPushInput) => api.post<{ push: T.PublenoPush }>('/admin/publeno/pushes', b),
  setDomain: (id: string, b: { revenueSource: T.RevenueSource; revenueFrom?: string | null }) => api.put<{ ok: true; reprocessing: boolean }>(`/admin/publeno/domains/${encodeURIComponent(id)}`, b),
};

export const adminApi = {
  domains: () => api.get<{ domains: T.Domain[] }>('/admin/domains'),
  metaTagAudit: (days = 7) => api.get<T.MetaTagAuditResponse>('/admin/utm-audit/meta', { days }),
  unmappedCampaigns: (platform: T.Platform = 'meta', days = 30) => api.get<T.UnmappedCampaignsResponse>('/admin/campaigns/unmapped', { platform, days }),
  setCampaignDomain: (a: { id: string; platform: T.Platform; domain: string | null }) => api.patch<T.SetCampaignDomainResponse>(`/admin/campaigns/${encodeURIComponent(a.id)}`, { platform: a.platform, domain: a.domain }),
  createDomain: (a: string | { hostname: string; squadId?: string | null }) => api.post<T.Domain>('/admin/domains', typeof a === 'string' ? { hostname: a } : a),
  updateDomain: (hostname: string, patch: T.DomainInput) => api.patch<T.Domain>(`/admin/domains/${encodeURIComponent(hostname)}`, patch),
  /** 0.17: mostra a senha do WordPress (cada leitura fica registrada no servidor) */
  revealWpPassword: (hostname: string) => api.post<{ user: string | null; password: string }>(`/admin/domains/${encodeURIComponent(hostname)}/wp-password`, {}),
  deleteDomain: (hostname: string) => api.del<void>(`/admin/domains/${encodeURIComponent(hostname)}`),
  squads: () => api.get<{ squads: T.Squad[] }>('/admin/squads'),
  saveSquad: (s: { id?: string; name: string; domains: string[]; companyId?: string | null }) => (s.id ? api.put<T.Squad>(`/admin/squads/${s.id}`, s) : api.post<T.Squad>('/admin/squads', s)),
  deleteSquad: (id: string) => api.del<void>(`/admin/squads/${id}`),
  users: () => api.get<{ users: T.User[] }>('/admin/users'),
  createUser: (b: T.CreateUserRequest) => api.post<T.CreateUserResponse>('/admin/users', b),
  /** 0.18: só SuperAdmin (Admin recebe 403). */
  setMetaCampaigns: (a: { id: string; enabled: boolean }) => api.put<T.User>(`/admin/users/${a.id}/meta-campaigns`, { enabled: a.enabled }),
  setCashflow: (a: { id: string; enabled: boolean }) => api.put<T.User>(`/admin/users/${a.id}/cashflow`, { enabled: a.enabled }),
  /** 0.18.18: edição de campanhas Google Ads — só SuperAdmin (Admin recebe 403). */
  /** 0.18.18: "Resetar 2FA" de quem perdeu o celular (Admin/SuperAdmin). */
  /** 0.18.26: Agência Autônoma — só SuperAdmin (Admin recebe 403). */
  setAgency: (a: { id: string; enabled: boolean }) => api.put<T.User>(`/admin/users/${a.id}/agency`, { enabled: a.enabled }),
  resetMfa: (id: string) => api.post<T.User>(`/admin/users/${id}/2fa/reset`),
  /** 0.18.22 · Registro de alterações (Google Ads) e eventos de segurança */
  gadsLog: (q: { user?: string; kind?: string; account?: string; before?: string }) => api.get<T.GadsLogResponse>('/admin/gads-log', q),
  gadsLogFilters: () => api.get<T.GadsLogFilters>('/admin/gads-log/filters'),
  securityLog: (q: { user?: string; before?: string }) => api.get<T.SecurityLogResponse>('/admin/security-log', q),
  updateUser: (id: string, b: T.UpdateUserRequest) => api.patch<T.User>(`/admin/users/${id}`, b),
  deleteUser: (id: string) => api.del<void>(`/admin/users/${id}`),
  resendInvite: (id: string) => api.post<{ inviteSent: boolean }>(`/admin/users/${id}/resend-invite`),
  permissions: () => api.get<T.PermissionsResponse>('/admin/permissions'),
  savePermissions: (b: { gestor?: T.Capability[]; gerente?: T.Capability[] }) => api.put<T.PermissionsResponse>('/admin/permissions', b),
  companies: () => api.get<{ companies: T.Company[] }>('/admin/companies'),
  saveCompany: (c: T.CompanyInput & { id?: string }) => (c.id ? api.put<T.Company>(`/admin/companies/${c.id}`, c) : api.post<T.Company>('/admin/companies', c)),
  deleteCompany: (id: string) => api.del<void>(`/admin/companies/${id}`),
  fxDiscount: () => api.get<T.FxDiscountResponse>('/admin/fx-discount'),
  saveFxDiscount: (b: { amount: number; validFrom?: string }) => api.put<T.FxDiscountResponse>('/admin/fx-discount', b),
  /** Força buscar a cotação agora na API de câmbio (o servidor também faz isso sozinho). */
  refreshFx: () => api.post<T.FxLatest>('/admin/fx/refresh'),
  /** 0.18.6 · cotação travada por mês (YYYY-MM) para o ROI. */
  lockFx: (b: { month: string; rate: number; note?: string | null }) => api.put<{ locks: T.FxMonthLock[] }>(`/admin/fx-locks/${b.month}`, { rate: b.rate, note: b.note ?? null }),
  unlockFx: (month: string) => api.del<{ locks: T.FxMonthLock[] }>(`/admin/fx-locks/${month}`),
  /** 0.18.6 · Administração → Relatórios (Meta Ads, Google Ads, Ad Manager). */
  reportAccounts: (p: T.AdminReportPlatform) => api.get<T.AdminReportAccountsResponse>(`/admin/reports/${p}/accounts`),
  report: (p: T.AdminReportPlatform, q: { mode: 'account' | 'period'; from: string; to: string; accounts?: string }) => api.get<T.AdminReportResponse>(`/admin/reports/${p}`, { ...q }),
};

export const financeApi = {
  overview: (q: { company?: string; from?: string; to?: string; currency: T.Currency }) => api.get<T.FinanceOverview>('/finance/overview', q),
  costs: (q: { company?: string; month: string; currency: T.Currency }) => api.get<T.FinanceCostsResponse>('/finance/costs', q),
  saveCost: (c: T.FinanceCostInput & { id?: string }) => (c.id ? api.put<T.FinanceCost>(`/finance/costs/${c.id}`, c) : api.post<T.FinanceCost>('/finance/costs', c)),
  deleteCost: (id: string) => api.del<void>(`/finance/costs/${id}`),
  addCash: (c: T.CashInput) => api.post<{ id: string }>('/finance/cash', c),
  deleteCash: (id: string) => api.del<void>(`/finance/cash/${id}`),
};

/* ----- 0.18 · campanhas Meta automatizadas (só com a flag can_create_meta_campaigns; o servidor responde 403 sem ela) ----- */
const MIN = 60_000;
export const metaCampaignsApi = {
  profiles: () => api.get<{ profiles: T.MetaProfile[]; required: string[] }>('/meta/profiles'),
  /** URL do Facebook Login (OAuth). rerequest = conectar Perfil · reauthenticate = pede a senha do Perfil logado. */
  oauthUrl: (a: { mode?: 'rerequest' | 'reauthenticate'; profileId?: string } = {}) =>
    api.get<{ url: string }>('/meta/oauth/url', { mode: a.mode ?? 'rerequest', ...(a.profileId ? { profileId: a.profileId } : {}) }),
  deleteProfile: (id: string) => api.del<void>(`/meta/profiles/${id}`),
  /** Confere o token na Meta e re-sincroniza BMs, contas, Páginas e Pixels/Datasets. */
  syncProfile: (id: string) => api.post<T.MetaProfileSync>(`/meta/profiles/${id}/sync`, undefined, { timeoutMs: 3 * MIN }),
  adAccounts: (id: string) => api.get<{ adAccounts: T.MetaAdAccount[]; hiddenCount: number }>(`/meta/profiles/${id}/ad-accounts`),
  pages: (id: string) => api.get<{ pages: T.MetaPage[] }>(`/meta/profiles/${id}/pages`),
  /** Pixels/Datasets sincronizados: os dos BMs + os da conta de anúncios. */
  datasets: (id: string, adAccountId: string) => api.get<{ datasets: T.MetaDataset[] }>(`/meta/profiles/${id}/datasets`, { adAccountId }),
  pixels: (id: string, adAccountId: string) => api.get<{ pixels: T.MetaDataset[] }>(`/meta/profiles/${id}/pixels`, { adAccountId }),
  suggestion: (site: string) => api.get<T.MetaSuggestion>('/meta/campaign-suggestion', { site }),
  trackedUrl: (site: string, url: string) => api.post<T.MetaTrackedUrl>('/meta/tracked-url', { site, url }),
  generateCopies: (b: T.MetaCopyRequest) => api.post<T.MetaCopyResponse>('/meta/copies/generate', b, { timeoutMs: 2 * MIN }),
  /** Os arquivos vão do navegador (memória) direto para a API → Meta; nada é salvo em disco. */
  uploadCreatives: (profileId: string, adAccountId: string, files: File[]) => {
    const fd = new FormData();
    for (const f of files) fd.append('images', f, f.name);
    return api.post<T.MetaUploadResponse>(`/meta/profiles/${profileId}/creatives`, fd, { query: { adAccountId }, timeoutMs: 5 * MIN });
  },
  publish: (profileId: string, b: T.MetaPublishRequest) => api.post<{ run: T.MetaRun }>(`/meta/profiles/${profileId}/campaigns/publish`, b, { timeoutMs: 10 * MIN }),
  /** Conversões personalizadas da conta + eventos personalizados recebidos pelo Pixel (para "Evento do Pixel"). */
  conversionEvents: (profileId: string, adAccountId: string, datasetId: string) =>
    api.get<T.MetaConversionEvents>(`/meta/profiles/${profileId}/conversion-events`, { adAccountId, datasetId }),
  /* campanhas pendentes de envio */
  drafts: () => api.get<{ drafts: T.MetaDraft[] }>('/meta/campaigns/drafts'),
  draft: (id: string) => api.get<{ draft: T.MetaDraft & { state: Record<string, unknown> } }>(`/meta/campaigns/drafts/${id}`),
  createDraft: (b: T.MetaDraftSave) => api.post<{ draft: T.MetaDraft }>('/meta/campaigns/drafts', b),
  updateDraft: (id: string, b: T.MetaDraftSave) => api.put<{ draft: T.MetaDraft }>(`/meta/campaigns/drafts/${id}`, b),
  deleteDraft: (id: string) => api.del<void>(`/meta/campaigns/drafts/${id}`),
};

/* ----- 0.18.15 · Fluxo de caixa (só com a flag can_use_cashflow; o servidor responde 403 sem ela) ----- */
export const cashflowApi = {
  cards: () => api.get<{ cards: T.CashflowCard[] }>('/cashflow/cards'),
  addCard: (c: T.CashflowCardInput) => api.post<T.CashflowCard>('/cashflow/cards', c),
  updateCard: (a: { id: string } & T.CashflowCardInput) => api.put<T.CashflowCard>(`/cashflow/cards/${a.id}`, { issuer: a.issuer, nickname: a.nickname, last4: a.last4 }),
  deleteCard: (id: string) => api.del<void>(`/cashflow/cards/${id}`),
  entries: (month: string, card?: string) => api.get<T.CashflowMonthEntries>('/cashflow/entries', { month, ...(card ? { card } : {}) }),
  addEntry: (e: T.CashflowEntryInput) => api.post<T.CashflowEntry>('/cashflow/entries', e),
  updateEntry: (a: { id: string } & T.CashflowEntryInput) => { const { id, ...b } = a; return api.put<T.CashflowEntry>(`/cashflow/entries/${id}`, b); },
  deleteEntry: (id: string) => api.del<void>(`/cashflow/entries/${id}`),
  months: (to: string, n = 12) => api.get<{ months: T.CashflowMonthTotal[] }>('/cashflow/months', { to, n }),
  /* 0.18.16 · faturas em PDF: o arquivo vai do navegador para a API em memória (nada em disco); a leitura pela IA leva até ~2 min */
  statements: () => api.get<{ statements: T.CashflowStatement[] }>('/cashflow/statements'),
  statement: (id: string) => api.get<T.CashflowStatementDetail>(`/cashflow/statements/${id}`),
  uploadStatement: (a: { file: File; password?: string; retentionDays: string; cardId?: string }) => {
    const fd = new FormData();
    fd.append('retentionDays', a.retentionDays);
    if (a.password) fd.append('password', a.password);
    if (a.cardId) fd.append('cardId', a.cardId);
    fd.append('pdf', a.file, a.file.name);   // o arquivo por último: os campos chegam antes dele no multipart
    return api.post<T.CashflowStatementDetail>('/cashflow/statements', fd, { timeoutMs: 5 * MIN });
  },
  confirmStatement: (a: { id: string; cardId: string | null; items: T.CashflowConfirmItem[] }) =>
    api.post<{ inserted: number; duplicates: number; statement: T.CashflowStatement }>(`/cashflow/statements/${a.id}/confirm`, { cardId: a.cardId, items: a.items }),
  setRetention: (a: { id: string; retentionDays: T.CashflowRetention }) => api.put<T.CashflowStatement>(`/cashflow/statements/${a.id}/retention`, { retentionDays: a.retentionDays }),
  deleteStatementPdf: (id: string) => api.del<void>(`/cashflow/statements/${id}/pdf`),
  deleteStatement: (id: string) => api.del<void>(`/cashflow/statements/${id}`),
  /** Abre o PDF guardado (mesma origem, cookie da sessão). */
  pdfUrl: (id: string) => `${API_BASE}/cashflow/statements/${id}/pdf`,
  /* 0.18.17 · soma mensal por origem e regras */
  origins: (month: string, card?: string) => api.get<T.CashflowOrigins>('/cashflow/origins', { month, ...(card ? { card } : {}) }),
  rules: () => api.get<{ rules: T.CashflowRule[] }>('/cashflow/rules'),
  addRule: (r: T.CashflowRuleInput) => api.post<T.CashflowRule>('/cashflow/rules', r),
  updateRule: (a: { id: string } & T.CashflowRuleInput) => { const { id, ...b } = a; return api.put<T.CashflowRule>(`/cashflow/rules/${id}`, b); },
  deleteRule: (id: string) => api.del<void>(`/cashflow/rules/${id}`),
};

/* ----- 0.18.26 · Agência Autônoma (só com a flag can_use_arbitrage_agency; alterar exige SuperAdmin) ----- */
export const agencyApi = {
  options: () => api.get<T.ArbOptions>('/agency/options'),
  sites: () => api.get<{ sites: T.ArbSite[] }>('/agency/sites'),
  site: (id: string) => api.get<T.ArbSite>(`/agency/sites/${id}`),
  createSite: (b: T.ArbSiteInput & { domainId: string }) => api.post<T.ArbSite>('/agency/sites', b),
  updateSite: (a: { id: string; body: T.ArbSiteInput }) => api.put<T.ArbSite>(`/agency/sites/${a.id}`, a.body),
  setStatus: (a: { id: string; status: T.ArbSiteStatus }) => api.put<T.ArbSite>(`/agency/sites/${a.id}/status`, { status: a.status }),
  check: (a: { id: string; only?: T.ArbCheckKey[] }) => api.post<T.ArbSite>(`/agency/sites/${a.id}/check`, a.only ? { only: a.only } : {}, { timeoutMs: 120_000 }),
  deleteSite: (id: string) => api.del<void>(`/agency/sites/${id}`),
  skills: () => api.get<{ skills: T.ArbSkill[] }>('/agency/skills'),
  /* 0.18.88 · estratégias (Skills) de cada agente */
  skillVersions: (key: string, sid: string) => api.get<{ versions: T.ArbSkillVersion[] }>(`/agency/skills/${key}/strategies/${sid}/versions`),
  saveSkill: (a: { key: string; sid: string; base: string; guidelines: string; params: Record<string, unknown>; note: string }) => { const { key, sid, ...b } = a; return api.post<{ version: number }>(`/agency/skills/${key}/strategies/${sid}/versions`, b); },
  validateSkillParams: (a: { key: string; params: Record<string, unknown> }) => api.post<{ errors: string[] }>(`/agency/skills/${a.key}/params/validate`, { params: a.params }),
  restoreSkill: (a: { key: string; sid: string; version: number }) => api.post<{ version: number }>(`/agency/skills/${a.key}/strategies/${a.sid}/restore`, { version: a.version }),
  createStrategy: (a: { key: string; name: string; description: string; base: string; guidelines: string; params: Record<string, unknown>; note?: string }) => { const { key, ...b } = a; return api.post<{ id: string; version: number }>(`/agency/skills/${key}/strategies`, b); },
  updateStrategy: (a: { key: string; sid: string; name: string; description: string }) => api.put<{ ok: true }>(`/agency/skills/${a.key}/strategies/${a.sid}`, { name: a.name, description: a.description }),
  deleteStrategy: (a: { key: string; sid: string }) => api.del<void>(`/agency/skills/${a.key}/strategies/${a.sid}`),
  activateStrategy: (a: { key: string; sid: string } & T.ArbActivateOptions) => { const { key, sid, ...b } = a; return api.post<{ notes: string[] }>(`/agency/skills/${key}/strategies/${sid}/activate`, b, { timeoutMs: 300_000 }); },
  lpCycles: () => api.get<{ sites: T.ArbCycleSite[] }>('/agency/lp-cycles'),
  decideCycle: (a: { id: string; choice: 'keep' | 'new' | 'existing'; lpTestIds?: string[] }) => { const { id, ...b } = a; return api.post<{ id: string; seq: number; startsOn: string; endsOn: string }>(`/agency/lp-cycles/${id}/decide`, b); },
  costs: (p: { from?: string; to?: string }) => api.get<T.ArbCosts>('/agency/costs', p),
  costCalls: (p: { siteId?: string; from: string; to: string; limit: number; offset: number }) => api.get<T.ArbApiCalls>('/agency/costs/calls', p),
  syncCosts: () => api.post<{ status: 'started' | 'queued' }>('/agency/costs/sync', {}),
  /* 0.18.39 · Atividade dos agentes */
  activity: (siteId: string) => api.get<T.ArbActivity>(`/agency/sites/${siteId}/activity`),
  notifications: (unread = false) => api.get<T.ArbNotifications>('/agency/notifications', unread ? { unread: '1' } : {}),
  readNotifications: (b: { ids: string[] } | { all: true }) => api.post<{ ok: true }>('/agency/notifications/read', b),
  releaseRisk: (a: { siteId: string; kind: T.ArbRiskKind }) => api.post<{ ok: true }>(`/agency/sites/${a.siteId}/risk/release`, { kind: a.kind }),
  setTaskStatus: (a: { id: string; status: Exclude<T.ArbTaskStatus, 'failed' | 'review'>; note?: string }) => { const { id, ...b } = a; return api.put<{ ok: true }>(`/agency/tasks/${id}`, b); },
  publishTask: (a: { id: string; approvedIds: string[] }) => api.post<{ metaCampaignId: string; adsetIds: string[]; adIds: string[]; startTime: string }>(`/agency/tasks/${a.id}/publish`, { approvedIds: a.approvedIds }),
  requestTopic: (a: { siteId: string; needed: number }) => api.post<{ taskId: string }>(`/agency/sites/${a.siteId}/topics/request`, { needed: a.needed }),
  publishLp: (id: string) => api.post<{ url: string; wpPageId: number; lpTestId: string | null; variants: number; testError: string | null }>(`/agency/tasks/${id}/publish-lp`, {}, { timeoutMs: 120_000 }),
  lpTestAction: (a: { id: string; action: 'restart' | 'cancel' }) => api.post<{ ok: true }>(`/agency/lp-tests/${a.id}/${a.action}`, {}),
  /** 0.18.92 · gera e inicia o A/B do rewarded da LP na Publeno */
  lpRewardedAb: (id: string) => api.post<{ experimentId: number | null; arms: string[]; warning: string | null }>(`/agency/lp-tests/${id}/rewarded-ab`, {}, { timeoutMs: 600_000 }),
  rewriteLp: (a: { id: string; notes?: string }) => api.post<{ ok: true }>(`/agency/tasks/${a.id}/rewrite`, { notes: a.notes }),
  regenerateTask: (id: string) => api.post<{ ok: true }>(`/agency/tasks/${id}/regenerate`, {}),
  /** 0.18.58 · devolve à fila uma tarefa encerrada sem resultado */
  rerunTask: (id: string) => api.post<{ ok: true }>(`/agency/tasks/${id}/rerun`, {}),
  runAgent: (job: T.ArbAgentJob['id']) => api.post<{ status: 'started' | 'queued' }>('/agency/agents/run', { job }),
  /* 0.18.86 · Fluxo de boas-vindas e Opt-in personalizado do web push (publicação manual na Publeno) */
  /* 0.18.96 · Site do zero */
  newSites: () => api.get<{ projects: (T.ArbNewSite & { chosenNiche: string | null; candidates: number })[]; options: T.ArbNewSiteOptions }>('/agency/new-sites'),
  newSite: (id: string) => api.get<T.ArbNewSite & { candidates: T.ArbNicheCandidate[] }>(`/agency/new-sites/${id}`),
  createNewSite: (b: { name: string }) => api.post<T.ArbNewSite>('/agency/new-sites', b),
  updateNewSite: (a: { id: string; body: T.ArbNewSiteInput }) => api.put<T.ArbNewSite>(`/agency/new-sites/${a.id}`, a.body),
  startNicheResearch: (id: string) => api.post<T.ArbNewSite>(`/agency/new-sites/${id}/niche-research`, {}),
  chooseNiche: (a: { id: string; candidateId: string }) => api.post<T.ArbNewSite>(`/agency/new-sites/${a.id}/choose-niche`, { candidateId: a.candidateId }),
  deleteNewSite: (id: string) => api.del<void>(`/agency/new-sites/${id}`),
  pushAssets: (siteId: string) => api.get<{ assets: T.ArbPushAsset[]; linkExclusions: string[] }>(`/agency/sites/${siteId}/push`),
  savePushSettings: (a: { siteId: string; linkExclusions: string[] }) => api.put<{ linkExclusions: string[] }>(`/agency/sites/${a.siteId}/push/settings`, { linkExclusions: a.linkExclusions }),
  createPushAsset: (a: { siteId: string; kind: T.ArbPushKind }) => api.post<T.ArbPushAsset>(`/agency/sites/${a.siteId}/push`, { kind: a.kind }),
  generatePushAsset: (a: { siteId: string; kind: T.ArbPushKind; url?: string; notes?: string; messages?: number }) => { const { siteId, ...b } = a; return api.post<T.ArbPushAsset>(`/agency/sites/${siteId}/push/generate`, b, { timeoutMs: 180_000 }); },
  savePushAsset: (a: { id: string; name: string; config: T.ArbWelcomeConfig | T.ArbOptinConfig }) => api.put<T.ArbPushAsset>(`/agency/push/${a.id}`, { name: a.name, config: a.config }),
  setPushAssetStatus: (a: { id: string; status: T.ArbPushStatus }) => api.put<T.ArbPushAsset>(`/agency/push/${a.id}/status`, { status: a.status }),
  deletePushAsset: (id: string) => api.del<void>(`/agency/push/${id}`),
  /* 0.18.35 · 0.18.36 · rewarded por LP e testes de gatilho por nicho */
  rewarded: (siteId: string) => api.get<T.ArbRewardedList>(`/agency/sites/${siteId}/rewarded`),
  createBlock: (a: { siteId: string; lpUrl: string; trigger?: T.ArbTrigger }) => { const { siteId, ...b } = a; return api.post<T.ArbRewardedBlock>(`/agency/sites/${siteId}/rewarded`, b); },
  generateBlock: (a: { siteId: string; lpUrl?: string; trigger?: T.ArbTrigger; notes?: string; quizId?: string }) => { const { siteId, ...b } = a; return api.post<T.ArbRewardedBlock>(`/agency/sites/${siteId}/rewarded/generate`, b, { timeoutMs: 180_000 }); },
  rewardedMetrics: (siteId: string) => api.post<{ updated: number; found: number; articles: number; truncated: boolean }>(`/agency/sites/${siteId}/rewarded/metrics`, {}, { timeoutMs: 120_000 }),
  saveBlock: (a: { id: string; config: T.ArbBlockConfig }) => api.put<T.ArbRewardedBlock>(`/agency/rewarded/${a.id}`, { config: a.config }),
  setBlockStatus: (a: { id: string; status: T.ArbQuizStatus; manual?: boolean }) => api.put<T.ArbRewardedBlock>(`/agency/rewarded/${a.id}/status`, { status: a.status, manual: a.manual }),
  deleteBlock: (id: string) => api.del<void>(`/agency/rewarded/${id}`),
  rewardedTests: () => api.get<T.ArbRewardedTests>('/agency/rewarded-tests'),
  createTest: (b: { niche: T.ArbNiche; siteId?: string | null; name?: string; arms?: T.ArbTrigger[]; splitMethod?: T.ArbSplitMethod; minDays?: number; minSessionsPerArm?: number; minLiftPct?: number; maxPagesPerSessionDropPct?: number; maxDays?: number; minConfidence?: number; notes?: string }) =>
    api.post<T.ArbRewardedTest>('/agency/rewarded-tests', b),
  updateTest: (a: { id: string; body: { name?: string; arms?: T.ArbTrigger[]; splitMethod?: T.ArbSplitMethod; notes?: string | null; results?: Partial<Record<T.ArbTrigger, T.ArbArmResult>>; minDays?: number; minSessionsPerArm?: number; minLiftPct?: number; maxPagesPerSessionDropPct?: number } }) =>
    api.put<T.ArbRewardedTest>(`/agency/rewarded-tests/${a.id}`, a.body),
  setTestStatus: (a: { id: string; status: 'running' | 'cancelled' }) => api.put<T.ArbRewardedTest>(`/agency/rewarded-tests/${a.id}/status`, { status: a.status }),
  decideTest: (a: { id: string; winner: T.ArbTrigger; note: string; override?: boolean }) => { const { id, ...b } = a; return api.post<T.ArbRewardedTest>(`/agency/rewarded-tests/${id}/decide`, b); },
  deleteTest: (id: string) => api.del<void>(`/agency/rewarded-tests/${id}`),
  /** 0.18.90 · reabre o torneio de modelos do card do site */
  resetCardTheme: (siteId: string) => api.del<void>(`/agency/rewarded-card-themes/${siteId}`),
};
