/**
 * Contrato entre o front (React + Vite) e o servidor Node.js.
 * Moedas (0.18.6): nada é convertido nos relatórios. Receita do Ad Manager e derivados (eCPM, RPS, CPC ADX…) em USD;
 * despesas (Google Ads + Meta Ads + IVA), ROI em R$ (profit) e custos por ação em BRL.
 * ROI (R$) = Receita (US$) × cotação USD/BRL (travada no mês ou a atual c/ deságio) − Despesas (R$).
 * Percentuais vêm em pontos (ex.: 38.7 = 38,7%). Campos sem dado vêm como null.
 * Datas no formato YYYY-MM-DD, já normalizadas para o timezone da organização.
 */

export type Currency = 'USD' | 'BRL' | 'EUR';
export type Platform = 'google' | 'meta';
/** gestor: os domínios dele, só as campanhas das contas dele · gerente: vários Squads, sem administração ·
 *  admin: tudo menos conectar integrações/sync · superadmin: tudo */
export type Role = 'gestor' | 'gerente' | 'admin' | 'superadmin';

/* ---------- filtros comuns ---------- */
export interface PeriodQuery {
  from: string; // YYYY-MM-DD
  to: string; // YYYY-MM-DD (inclusive)
  domain?: string; // hostname; vazio = todos os domínios do usuário
  company?: string; // id da Empresa (seletor do topo); vazio = todas as Empresas que o usuário vê
}

/* ---------- métricas ---------- */
export interface Metrics {
  revenue: number; // USD · receita líquida = receita bruta do Ad Manager × (1 − revShare do domínio). É a que aparece nas telas.
  revenueBrl: number; // receita em R$ pela cotação do ROI (travada no mês ou atual c/ deságio)
  fxRate: number | null; // cotação média usada no ROI (revenueBrl ÷ revenue)
  grossRevenue: number; // receita bruta do Ad Manager (uso interno; não aparece nos relatórios)
  spend: number; // BRL · despesa total = googleSpend + metaSpend + iva
  googleSpend: number;
  metaSpend: number; // sem IVA
  iva: number; // IVA sobre a Meta = metaSpend × 13,83%
  googleShare: number | null; // googleSpend / spend × 100
  metaShare: number | null; // metaSpend / spend × 100
  profit: number; // BRL · ROI (R$) = revenueBrl − spend
  roi: number | null; // Profit / Spend × 100
  margin: number | null; // Profit / revenueBrl × 100
  rps: number | null; // Receita / Sessões
  sessionRpm: number | null; // RPM de Sessão = Receita / Sessões × 1000
  ecpm: number | null;
  impressions: number; // impressões de anúncio (GAM)
  adRequests: number;
  responsesServed: number; // GAM "Responses served" (Total code served)
  dropOffRate: number | null; // (responsesServed − impressions) / responsesServed × 100
  fillRate: number | null;
  ctr: number | null; // CTR de anúncio (GAM)
  adClicks: number;
  viewability: number | null;
  sessions: number; // tracking próprio
  trafficClicks: number; // cliques de Google/Meta
  trafficImpressions: number;
  trafficCtr: number | null;
  cpc: number | null;
  attributedRevenue: number;
  unattributedRevenue: number;
  /** 0.15 · receita com utm_source de retenção: total, Push (pushalert / …push) e WhatsApp (…wpp / …whatsapp) */
  retentionRevenue?: number; pushRevenue?: number; whatsappRevenue?: number;
  attributionRate: number | null;
  cpcAdx: number | null; // Receita / cliques ADX
  // Meta Ads (actions): impressões, cliques no link, conversas iniciadas, leads e custo por ação (custo Meta sem IVA ÷ ação)
  metaImpressions: number;
  metaLinkClicks: number;
  cpcLink: number | null;
  metaResults: number;
  cpr: number | null;
  metaLeads: number;
  cpl: number | null;
}

export interface DailyPoint {
  date: string;
  partial: boolean; // true = dia em andamento
  metrics: Metrics;
}

export interface Comparison {
  from: string;
  to: string;
  metrics: Metrics;
}

/* ---------- auth ---------- */
export type CommissionMode = 'progressive' | 'fixed';
/** Faixa da comissão progressiva: a partir de `from` (ROI do mês), `pct`%. */
export interface CommissionTier { from: number; pct: number }
export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  squadIds: string[]; // Gerente: Squads que ele vê
  companyIds: string[]; // Empresas em que é sócio (sócio vê a Empresa inteira)
  domains: DomainLink[]; // Gestor: domínio + contas que ele usa ali
  status: 'active' | 'invited' | 'disabled';
  mustChangePassword: boolean;
  isMainAdmin?: boolean;
  /** 0.18: criação automatizada de campanhas Meta. Só o SuperAdmin atribui. */
  canCreateMetaCampaigns?: boolean;
  /** 0.18.14: Fluxo de caixa (faturas de cartão). Só o SuperAdmin atribui. */
  canUseCashflow?: boolean;
  /** 0.18.26: Agência Autônoma de Arbitragem (/agencia). Só o SuperAdmin atribui. */
  canUseAgency?: boolean;
  /** 0.18.18: verificação em duas etapas (Google Authenticator) ativa. */
  mfaEnabled?: boolean;
  /** 0.18.19: 2FA obrigatório (0.18.61: todo Gestor e Gerente; Admin e SuperAdmin nunca). */
  mfaRequired?: boolean;
  /** 0.18.18: precisa ativar o 2FA antes de usar o dash. */
  mfaSetupRequired?: boolean;
  /** 0.18.8: Gestor — comissão progressiva (faixas do painel de Comissões) ou fixa (commissionPct %). */
  commissionMode?: CommissionMode;
  commissionPct?: number | null;
  /** 0.18.10: faixas da progressiva do próprio gestor (na moeda commissionTierCurrency) */
  commissionTiers?: CommissionTier[] | null;
  commissionTierCurrency?: Currency;
  /** Módulos que o usuário pode abrir (ver Capability). SuperAdmin recebe todos. */
  permissions?: Capability[];
}

/* ---------- permissões ---------- */
/** Módulos de visualização (podem ser ligados/desligados para Gestor) e de administração (Admin; conectar/frequência só SuperAdmin). */
export type Capability =
  | 'reports.view' | 'urls.view' | 'campaigns.google.view' | 'campaigns.meta.view' | 'gam.view' | 'attribution.view' | 'utm.debug'
  | 'admin.integrations' | 'admin.integrations.connect' | 'admin.users' | 'admin.domains' | 'admin.utms' | 'admin.currency';
export interface CapabilityDef {
  key: Capability;
  label: string;
  group: 'Visualização' | 'Administração';
  /** true = não pode ser dado ao Gestor (segurança) */
  adminOnly: boolean;
  /** true = só SuperAdmin (conectar integrações e mudar a frequência do sync) */
  superAdminOnly: boolean;
}
export interface PermissionsResponse {
  capabilities: CapabilityDef[];
  roles: Record<Role, Capability[]>; // gestor e gerente configuráveis · superadmin todas · admin todas menos superAdminOnly
}
/** Gestor: um domínio que ele gere e as contas Google Ads / Meta Ads que usa nesse domínio (ids de IntegrationAccount). */
export interface DomainLink { domain: string; googleAccounts: string[]; metaAccounts: string[] }

/* ---------- Empresas (sociedades) ---------- */
export interface CompanyPartner { id: string; name: string; role: Role }
/** Seletor "Empresa" do topo. Só os domínios que o usuário vê. */
export interface MyCompany {
  id: string;
  name: string;
  partners: CompanyPartner[];
  squads: { id: string; name: string; domains: string[] }[];
  domains: string[];
}
export interface CompanyOverviewResponse {
  company: { id: string; name: string; partners: CompanyPartner[] };
  period: { from: string; to: string };
  comparison: Comparison | null;
  totals: Metrics;
  daily: DailyPoint[];
  squads: { id: string; name: string; metrics: Metrics; domains: { domain: string; metrics: Metrics; gestores: { id: string; name: string }[] }[] }[];
}
/** Admin → Empresas */
export interface Company { id: string; name: string; partnerIds: string[]; squadIds: string[] }
export type CompanyInput = Omit<Company, 'id'>;

export interface LoginRequest {
  email: string;
  password: string;
}
/** 0.18.18: com 2FA ativo, a senha certa devolve { mfaRequired: true } e a sessão sai em POST /auth/login/2fa. */
export interface LoginResponse {
  user?: User;
  mfaRequired?: boolean;
}
export interface Login2faRequest { code?: string; recoveryCode?: string }
export interface MfaInfo {
  enabled: boolean;
  /** obrigado a ter 2FA (pode editar campanhas Google Ads) */
  required: boolean;
  recoveryLeft: number;
  /** até quando vale a "sessão de edição" (código conferido nesta sessão); null = pedir o código antes de editar */
  freshUntil: string | null;
}
export interface MfaSetup { secret: string; otpauthUrl: string; qrDataUrl: string }

export interface Preferences {
  metrics?: Record<string, string[]>; // seletor de métricas por tela
  dailyMetric?: string;
  domainSort?: 'revenue' | 'roi' | 'spend' | 'profit';
  dense?: boolean;
  sideMini?: boolean;
  currency?: Currency;
}

/* ---------- dashboard / domínios ---------- */
export interface DomainSummary {
  domain: string;
  metrics: Metrics;
}
export interface DashboardResponse {
  period: { from: string; to: string };
  comparison: Comparison | null; // null quando o período é só o dia em andamento
  metrics: Metrics;
  daily: DailyPoint[];
  domains: DomainSummary[];
  lastSyncAt: string | null; // ISO · null = nunca sincronizou
}
export interface DomainDetailResponse {
  domain: string;
  comparison: Comparison | null;
  metrics: Metrics; // domínio inteiro, inclui receita não atribuída
  campaignTotals: Metrics; // soma só das campanhas
  campaignTotalsRoiDays: RoiDays;
  campaigns: CampaignRow[];
}

/* ---------- campanhas ---------- */
export interface RoiDays {
  today: number | null;
  d1: number | null;
  d2: number | null;
  d3: number | null;
}
export interface CampaignRow {
  id: string; // ID da plataforma
  platform: Platform;
  name: string;
  domain: string;
  /** Sem domínio: o custo está no domínio técnico "Sem domínio" (só Admin vê) → mostrar o seletor de domínio. */
  noDomain?: boolean;
  /** Domínio definido à mão (PATCH /admin/campaigns/:id); o sync não troca. */
  domainManual?: boolean;
  accountId: string;
  accountName: string;
  /** 0.18.24: REMOVED = excluída (só aparece se teve gasto/receita no período) */
  status: 'ENABLED' | 'PAUSED' | 'REMOVED';
  /** 0.18.70 · Meta: anúncios ativos em regra de manutenção (keep) ou escala (scale) do Otimizador */
  optimizer?: { keep: number; scale: number };
  metrics: Metrics;
  roiDays: RoiDays;
  /** 0.18.20 · só Google Ads: Custo/Conv, CPA/ROAS desejado e orçamento (moeda da conta). null = ainda não lido. */
  gads?: GadsColumns | null;
}
/** 0.18.20 · colunas de edição da tela Google Ads. Valores na moeda da conta (sem conversão). */
export interface GadsColumns {
  currency: string;
  /** unidades da moeda da conta por 1 USD (2ª linha em dólar); null sem cotação */
  usdRate: number | null;
  conversions: number;
  costPerConv: number | null;
  /** kind cpa: value na moeda da conta · kind roas: value é razão (3.5 = 350%) */
  target: { kind: 'cpa' | 'roas' | null; value: number | null; editable: boolean; reason: string | null };
  budget: { value: number | null; editable: boolean; reason: string | null; shared: boolean; sharedWith: string[] };
  syncedAt: string | null;
}
export interface GadsEditResponse {
  /** ok · partial (Geração de demanda: só na campanha) · validated (modo teste: o Google só validou) */
  status: 'ok' | 'partial' | 'validated';
  note: string | null;
  /** valor relido no Google Ads depois de salvar */
  value: number | null;
  typed: number;
  groups: number;
  readError: string | null;
  gads: GadsColumns | null;
}
/** GET /admin/campaigns/unmapped: campanhas sem domínio (custo em "Sem domínio" nos últimos N dias, ou ativas sem domínio). */
export interface UnmappedCampaign {
  id: string; name: string; platform: Platform; status: string; accountId: string; accountName: string;
  spend: number; clicks: number; rows: number; firstDate: string | null; lastDate: string | null;
}
export interface UnmappedCampaignsResponse { platform: Platform; days: number; campaigns: UnmappedCampaign[]; totals: { spend: number; rows: number } }
/** 0.18 · auditoria do sufixo de UTM dos anúncios Meta (GET /admin/utm-audit/meta). */
export type MetaTagStatus = 'ok' | 'missing' | 'different' | 'unread';
export interface MetaTagAuditAd {
  id: string; name: string; status: MetaTagStatus; params: Record<string, string>; attributable: boolean;
  urlTags: string | null; adset: string; campaignId: string; campaignName: string;
  accountId: string; accountName: string; managers: string | null; domain: string | null; spend: number;
}
export interface MetaTagAuditResponse {
  template: string; days: number;
  totals: Record<MetaTagStatus, number> & { spendAtRisk: number };
  ads: MetaTagAuditAd[];
}
export interface SetCampaignDomainResponse {
  campaign: { id: string; platform: Platform; name: string; domain: string | null; domainManual: boolean };
  movedRows: number;
  resync: 'started' | 'queued' | null;
}
export interface CampaignsResponse {
  comparison: Comparison | null;
  totals: Metrics;
  totalsRoiDays: RoiDays;
  campaigns: CampaignRow[];
  accounts: { id: string; name: string }[];
}
export interface ChildRow {
  id: string;
  name: string;
  metrics: Metrics;
  roiDays: RoiDays;
  /** 0.18.20 · Google: meta do grupo (CPA na moeda da conta; ROAS em razão) */
  gadsTarget?: { cpa: number | null; roas: number | null };
  /** 0.18.59 · Meta: effective_status do conjunto/anúncio (ACTIVE, PAUSED, CAMPAIGN_PAUSED, ADSET_PAUSED, DELETED…) */
  status?: string | null;
  /** 0.18.70 · Meta: regras de manutenção ou escala do Otimizador aplicadas ao anúncio ativo */
  markers?: AdMarker[];
}
export interface AdMarker { kind: 'keep' | 'scale'; label: string; detail: string }
export interface CampaignChildrenResponse {
  groups: (ChildRow & { ads: ChildRow[] })[]; // Google: Ad Group → Ad | Meta: Ad Set → Ad
}
export interface CountryRow {
  country: string; // ISO-2
  name: string;
  metrics: Metrics;
}
export interface CampaignCountriesResponse {
  campaign: Pick<CampaignRow, 'id' | 'name' | 'platform' | 'domain'>;
  totals: Metrics;
  countries: CountryRow[];
}

/* ---------- placements (Google Ads × Ad Manager) ---------- */
/** website: site (host sem www) · app: mobileapp::… · youtube: vídeos/canais · google: produtos do Google (Gmail…) */
export type PlacementType = 'website' | 'app' | 'youtube' | 'google' | 'other';
export interface PlacementFiltersResponse {
  domain: string;
  accounts: { id: string; name: string; externalId: string; campaigns: number }[];
  /** só Google Ads do domínio, da maior para a menor despesa no período (0.18.24; spend em R$) */
  campaigns: { id: string; name: string; accountId: string; status: 'ENABLED' | 'PAUSED'; spend: number }[];
}
export interface PlacementQuery extends PeriodQuery {
  domain: string; // obrigatório
  accounts?: string; // ids separados por vírgula · vazio = todas as contas do domínio
  campaigns?: string; // IDs das campanhas separados por vírgula · vazio = todas
}
export interface PlacementRow {
  key: string; // host (lp.site.com), "youtube.com" ou "mobileapp::…"
  label: string;
  type: PlacementType;
  metrics: Metrics;
  roiDays: RoiDays;
  recent: [number, number][]; // [spend, revenue] de hoje, D-1, D-2, D-3 (soma do ROI D-x quando a lista é filtrada)
  /** 0.15: receita do domínio principal distribuída pelo custo (o Ad Manager não informou o subdomínio) */
  estimated?: boolean;
}
export interface PlacementGroup extends PlacementRow {
  children: PlacementRow[]; // subdomínios agrupados no domínio principal (inclui o próprio domínio)
}
/** 0.18.21 · exclusões e segmentações vigentes no Google Ads (lidas ao vivo) */
export interface PlacementCriterion {
  resource: string; key: string; label: string;
  /** campaign: exclusão na campanha · list: lista "Pluto · exclusões" da conta · adgroup: segmentação no grupo (Display) */
  level: 'campaign' | 'list' | 'adgroup';
  accountId: string; accountName: string; campaignId: string | null; campaignName: string | null; adGroupName: string | null;
  /** quem fez pelo dash (null = feito fora do dash) */
  by: string | null; at: string | null; viaDash: boolean;
}
export interface PlacementCriteriaResponse {
  excluded: PlacementCriterion[];
  targeted: PlacementCriterion[];
  lists: { accountId: string; accountName: string; exists: boolean; criteria: number; campaigns: number; eligible: number }[];
  errors: string[];
  campaigns: { id: string; name: string; accountId: string; channel: string | null; canTarget: boolean; canList: boolean }[];
  canEdit: boolean;
  /** lista de exclusão da conta: Gerente, Admin e SuperAdmin */
  canList: boolean;
}
export interface PlacementEditResult {
  status: 'ok' | 'partial' | 'error' | 'validated';
  ok: number;
  /** já estava excluído/adicionado */
  already: number;
  failed: { placement: string; campaign: string | null; error: string }[];
  skipped: { raw: string; error: string }[];
}
/** 0.18.22 · Registro de alterações (Admin/SuperAdmin) */
export interface GadsLogRow {
  kind: string; status: 'ok' | 'partial' | 'error' | 'validated'; error: string | null;
  campaignId: string | null; campaignName: string | null; accountName: string;
  placement: string | null; before: number | null; typed: number | null; after: number | null; groups: number | null; pct: number | null;
  /** 0.18.24: pausar/ativar/excluir campanha */
  statusBefore: string | null; statusAfter: string | null;
}
/** Uma ação na tela (um lote de placements vira um item com várias linhas). */
export interface GadsLogItem {
  id: string; at: string; userId: string | null; userName: string; ip: string | null;
  kind: string; group: 'target' | 'budget' | 'placement' | 'status'; status: GadsLogRow['status'];
  accounts: string[]; currency: string | null; rows: GadsLogRow[];
}
export interface GadsLogResponse { items: GadsLogItem[]; next: string | null }
export interface GadsLogFilters { users: { id: string; name: string }[]; accounts: { id: string; name: string }[]; kinds: { id: string; label: string }[] }
export interface SecurityLogItem { id: string; at: string; event: string; userName: string | null; actorName: string | null; ip: string | null; detail: unknown }
export interface SecurityLogResponse { items: SecurityLogItem[]; next: string | null }
export interface PlacementsResponse {
  domain: string;
  selection: { accounts: number; accountsTotal: number; campaigns: number; campaignsTotal: number }; // accounts 0 = todas
  comparison: Comparison | null;
  totals: Metrics;
  totalsRoiDays: RoiDays;
  groups: PlacementGroup[];
}
export interface PlacementCampaignsResponse {
  placement: string;
  level: 'root' | 'host';
  totals: Metrics;
  hosts: { key: string; metrics: Metrics; estimated?: boolean }[]; // só no nível root
  campaigns: { id: string; name: string; accountName: string; status: 'ENABLED' | 'PAUSED'; metrics: Metrics }[];
}

/* ---------- URLs / Ad Manager ---------- */
export interface UrlRow {
  domain: string;
  path: string;
  metrics: Metrics;
}
/** Origem da receita (utm_source): Google Ads / Meta Ads (campanha atribuída), retenção manual (push, whatsapp…) ou Sem origem. */
export interface UrlOrigin { key: string; label: string; kind: 'google' | 'meta' | 'retention' | 'none'; metrics: Metrics }
export interface UrlsResponse {
  urls: UrlRow[];
  origins: UrlOrigin[];
  origin: string | null; // filtro aplicado (?origin=)
}
export interface GamSummaryResponse {
  network: { name: string; code: string; currency: Currency };
  metrics: Metrics;
  domains: DomainSummary[];
}

/* ---------- relatórios (dia e mês) ---------- */
export interface ReportQuery {
  domain?: string;
  company?: string;
}
export interface ReportRow {
  key: string; // dia: YYYY-MM-DD · mês: YYYY-MM
  partial: boolean; // contém hoje ou D-1 a D-3 (ainda pode mudar)
  metrics: Metrics;
}
export interface DailyReportResponse {
  month: string; // YYYY-MM
  total: Metrics; // total do mês
  days: ReportRow[]; // mais recente primeiro
}
/** Cotação do ROI do mês: travada (câmbio fechado) ou a atual c/ deságio. */
export interface MonthFx { rate: number | null; locked: boolean; note: string | null; lockedAt: string | null; lockedBy: string | null }
export interface MonthlyReportResponse {
  total: Metrics; // total de todos os meses devolvidos
  months: (ReportRow & { fx: MonthFx })[]; // mais recente primeiro
  currentRate: number | null; // USD/BRL c/ deságio (meses sem trava)
  canLock: boolean; // Admin/SuperAdmin
}
export interface FxMonthLock { month: string; rate: number; note: string | null; createdAt: string; createdBy: string | null }

/* ---------- atribuição / UTM ---------- */
export type IssueType =
  | 'missing_campaign_id'
  | 'missing_adgroup_id'
  | 'missing_creative_id'
  | 'invalid_utm'
  | 'unknown_domain'
  | 'campaign_not_found'
  | 'meta_ad_not_found'
  | 'gads_creative_not_found';
export interface AttributionIssue {
  type: IssueType;
  title: string;
  sessions: number;
  revenue: number;
  domains: string[];
  cause: string;
  action: string;
}
export interface AttributionHealthResponse {
  metrics: Metrics;
  issues: AttributionIssue[];
  daily: { date: string; attributionRate: number | null }[];
  domains: { domain: string; registered: boolean; revenue: number; unattributed: number; attributionRate: number | null }[];
}
export interface UtmTemplates {
  google: string;
  meta: string;
}
export type CheckLevel = 'ok' | 'warn' | 'error';
export interface UtmDebugResponse {
  status: 'valid' | 'invalid';
  source: 'Google Ads' | 'Meta Ads' | null;
  domain: string;
  campaign: { id: string; name: string } | null;
  fields: Record<string, string | null>; // campaignId, adGroupId, creative, placement, keyword, network, device
  checks: { level: CheckLevel; message: string; detail?: string }[];
  preview: { google: string; meta: string };
}

/* ---------- integrações / contas ---------- */
export type ConnStatus = 'ok' | 'warn' | 'late' | 'error' | 'permission' | 'token' | 'disconnected' | 'not_imported';
export interface AccountStatus {
  id: string;
  name: string;
  externalId: string;
  currency: Currency;
  timezone: string;
  status: ConnStatus;
  imported?: boolean;
  lastSyncAt: string | null;
  message?: string;
}
export interface IntegrationsResponse {
  google: { connected: boolean; googleAccount: string; mccName: string; mccCustomerId: string; accountsFound: number; lastSyncAt: string | null; accounts: AccountStatus[] };
  meta: { connected: boolean; business: string; user: string; lastSyncAt: string | null; accounts: AccountStatus[] };
  gam: { connected: boolean; googleAccount: string; networkName: string; networkCode: string; currency: Currency; timezone: string; status: ConnStatus; lastSyncAt: string | null; accounts?: AccountStatus[] };
}
/* ---------- contas das integrações (CRUD) ---------- */
export type Provider = 'google-ads' | 'meta' | 'gam';
export interface IntegrationAccount {
  id: string;
  provider: Provider;
  name: string;
  externalId: string; // Google: 123-456-7890 · Meta: act_… · GAM: network code
  currency: Currency;
  timezone: string;
  imported: boolean; // entra no sync
  domains: string[]; // domínios ligados à conta (0.18.8: vêm dos vínculos de Usuários & Squads; só leitura)
  status: ConnStatus;
  lastSyncAt: string | null;
  message?: string;
}
export type IntegrationAccountInput = Pick<IntegrationAccount, 'name' | 'externalId' | 'currency' | 'timezone' | 'imported'>;
export interface SyncSetting {
  id: string; // ex.: google-ads.metrics
  provider: Provider | 'fx' | 'publeno';
  label: string;
  window: string; // descrição da janela baixada (ex.: "D-3 → hoje")
  windowMode: 'days' | 'incremental' | 'fixed'; // fixed = sem janela (estrutura, câmbio, limpeza)
  windowDays: number | null; // X de D-X
  windowEditable: boolean;
  hasRetention: boolean; // jobs de limpeza
  retentionDays: number | null; // "Excluir dados com mais de X dias" (null = desligado)
  lastMessage: string | null;
  everyMinutes: number; // frequência
  enabled: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastStatus: 'success' | 'failed' | 'running' | null;
}

/* ---------- 0.18.31 · Integrações → Publeno ---------- */
export type RevenueSource = 'gam' | 'publeno';
export interface PublenoDomain {
  id: string; // domínio do Pluto
  hostname: string;
  publenoId: string; // id do domínio na Publeno
  revenueSource: RevenueSource; // de onde vem a receita
  revenueFrom: string | null; // com revenueSource = publeno: a partir desta data (inclusive)
  lastData: string | null; // último dia gravado pela Publeno (receita ou só sessões)
}
export interface PublenoStatus {
  connected: boolean;
  tokenHint: string | null; // "…abcd"
  status: string; // ok | warn | error | token | disconnected
  lastSyncAt: string | null;
  connectedAt: string | null;
  currency: 'USD' | 'BRL'; // moeda em que a Publeno devolve a receita
  domains: PublenoDomain[];
}
export interface PublenoTestResponse {
  day: string;
  domains: number;
  linked: number;
  unmatched: string[];
  base: { rows: number; fields: string[]; sample: Record<string, unknown>[] };
  keyValues: { rows: number; fields: string[]; sample: Record<string, unknown>[] };
}

/* ---------- 0.18.86 · Agência: Fluxo de boas-vindas e Opt-in personalizado do web push (publicação manual) ---------- */
export type ArbPushKind = 'welcome' | 'optin';
export type ArbPushStatus = 'draft' | 'published' | 'archived';
export type ArbWelcomeStep =
  | { type: 'message'; title: string; body: string; link: string; button: string }
  | { type: 'delay'; minutes: number };
export interface ArbWelcomeConfig { segmentation: string; country: string; active: boolean; trigger: string; steps: ArbWelcomeStep[] }
export type ArbOptinReach = 'Em todas as páginas' | 'Somente nestas' | 'Em tudo menos nestas';
export interface ArbOptinConfig {
  position: string; reach: ArbOptinReach; urls: string[];
  title: string; message: string; accept_text: string; decline_text: string;
  color_background: string; color_text: string; color_button: string; color_button_text: string;
  delay_seconds: number; reask_days: number; weight: number; sampling: number;
  above_all: boolean; active: boolean; arrow_after_allow: boolean; iphone_home_screen: boolean;
}
export interface ArbPushAsset {
  id: string; siteId: string; kind: ArbPushKind; name: string; config: ArbWelcomeConfig | ArbOptinConfig; status: ArbPushStatus;
  source: 'manual' | 'ai'; aiModel: string | null; aiRationale: string | null; publishedAt: string | null; publishedBy: string | null;
  createdAt: string; updatedAt: string;
  /** roteiro para copiar no painel da Publeno → Web push, na ordem das telas */
  sheet: { section: string; field: string; value: string; select?: boolean }[];
  warnings: string[];
}

/* ---------- 0.18.84 · Web push da Publeno ---------- */
export type PublenoPushStatus = 'sending' | 'sent' | 'scheduled' | 'failed';
export interface PublenoPush {
  id: string;
  createdBy: string | null;
  domains: string[]; // hostnames
  title: string;
  body: string;
  link: string; // com as UTMs acrescentadas pelo Pluto
  icon: string;
  ttlSeconds: number | null;
  scheduleAt: string | null; // "YYYY-MM-DD HH:MM" (Brasília); vazio = imediato
  status: PublenoPushStatus;
  error: string | null;
  createdAt: string;
}
export interface PublenoPushInput {
  domainIds: string[]; title: string; body: string; link: string; icon: string;
  scheduleAt?: string | null; ttlSeconds?: number | null; utm?: boolean;
}

export interface OAuthStartResponse {
  authorizeUrl: string; // o front redireciona o navegador para cá
}

/* ---------- admin ---------- */
export interface DomainInput {
  hostname?: string; // renomear
  revShare?: number; // % retido pela Network (ex.: 20 = 20%)
  gamAccountId?: string | null; // conta do Ad Manager do domínio (uma só)
  revShareFrom?: string; // YYYY-MM-DD a partir de quando vale (padrão: hoje; o primeiro vale para todo o histórico)
  active?: boolean;
  squadId?: string | null;
  // 0.18.8: contas Google/Meta do domínio não se editam aqui (só em Usuários & Squads → gestor → Domínios)
  /** 0.18.9: rateio entre os gestores do domínio (todos, soma = 100). null = dividir igualmente. */
  managerShares?: { userId: string; sharePct: number }[] | null;
  /** 0.17: registro do domínio */
  registrar?: string | null; expiresOn?: string | null; hosting?: string | null; wpUser?: string | null;
  /** texto = troca a senha · null = apaga · ausente = mantém (a senha nunca volta na lista) */
  wpPassword?: string | null;
}
export interface Domain {
  hostname: string;
  /** Domínio técnico "Sem domínio" (sistema): só Admin vê, não se edita nem se vincula. */
  technical?: boolean;
  revShare: number; // % vigente hoje (só configuração; nunca aparece em relatório)
  revShareFrom: string | null;
  createdBySync?: boolean; // site que apareceu no Ad Manager e ainda não foi cadastrado
  active: boolean;
  squadId: string | null;
  googleAccounts: string[];
  metaAccounts: string[];
  gamAccountId: string | null;
  /** Gestores do domínio e as contas de cada um (editado em Usuários). */
  /** sharePct: 0.18.9 rateio da receita do domínio (null = dividido igualmente) */
  managers: { userId: string; name: string; sharePct: number | null; googleAccounts: string[]; metaAccounts: string[] }[];
  lastDataAt: string | null;
  /** 0.17: registro do domínio (a senha WP só por adminApi.revealWpPassword) */
  registrar?: string | null; expiresOn?: string | null; hosting?: string | null; wpUser?: string | null; hasWpPassword?: boolean;
}
export interface Squad {
  id: string;
  name: string;
  companyId: string | null;
  domains: string[];
  userIds: string[]; // Gerentes que veem este Squad
}
export interface CreateUserRequest {
  name: string;
  email: string;
  role: Role;
  squadIds?: string[]; // só Gerente
  companyIds?: string[];
  domains?: DomainLink[]; // só Gestor
  commissionMode?: CommissionMode; // só Gestor
  commissionPct?: number | null;
  commissionTiers?: CommissionTier[] | null;
  commissionTierCurrency?: Currency;
}
export interface UpdateUserRequest {
  name?: string;
  role?: Role;
  squadIds?: string[];
  companyIds?: string[];
  domains?: DomainLink[];
  status?: 'active' | 'disabled';
  commissionMode?: CommissionMode;
  commissionPct?: number | null;
  commissionTiers?: CommissionTier[] | null;
  commissionTierCurrency?: Currency;
}
export interface CreateUserResponse {
  user: User;
  inviteSent: boolean; // o servidor envia o e-mail por admin@plutomidia.com.br
}
export interface FxLatest {
  base: 'USD';
  rates: Record<Currency, number>;
  fetchedAt: string;
  source: string;
  brlDiscount: number; // deságio vigente (R$)
  brlDiscountFrom: string | null;
  brlRevenueRate: number | null; // USD/BRL c/ deságio = cotação − deságio (usado no ROI dos meses sem cotação travada)
}
export interface FxDiscountResponse {
  current: { amount: number; validFrom: string } | null;
  history: { amount: number; validFrom: string; createdAt: string; createdBy: string | null }[];
}
export interface FxHistoryRow {
  date: string;
  BRL: number;
  EUR: number;
}

export interface SearchResult {
  kind: 'campaign' | 'domain' | 'url';
  label: string;
  sub?: string;
  platform?: Platform;
  domain?: string;
  id?: string;
}

export interface ApiErrorBody {
  error: { code: string; message: string };
}

/* ---------- Finance (Caixa Empresa e Custos) ---------- */
export type CostCategory = 'tools' | 'domains' | 'hosting' | 'team' | 'taxes' | 'services' | 'other';
export interface FinanceCompany { id: string; name: string }
export interface MonthClose {
  month: string; // YYYY-MM
  partial: boolean; // mês atual
  revenue: number; googleSpend: number; metaSpend: number; iva: number;
  adSpend: number; // Google + Meta + IVA
  costs: number; // custos lançados que valem no mês
  costsByCategory: Partial<Record<CostCategory, number>>;
  result: number; // receita − anúncios − custos
  margin: number | null;
  companies: { companyId: string; revenue: number; adSpend: number; costs: number; result: number }[];
}
export interface CashEntry { id: string; date: string; kind: 'balance' | 'deposit' | 'withdrawal'; amount: number; currency: Currency; converted: number; note: string | null; createdBy: string | null }
export interface CashCompany {
  companyId: string; companyName: string;
  anchor: { date: string; amount: number } | null;
  resultSince: number; costsSince: number; deposits: number; withdrawals: number;
  balance: number | null;
  entries: CashEntry[];
}
export interface FinanceOverview {
  currency: Currency; from: string; to: string; companies: FinanceCompany[]; selected: string | null;
  cash: { total: number | null; companies: CashCompany[] };
  months: MonthClose[];
  totals: { revenue: number; googleSpend: number; metaSpend: number; iva: number; adSpend: number; costs: number; result: number; margin: number | null };
  outside: { revenue: number; adSpend: number } | null; // Admin: domínios fora das Empresas
}
export interface FinanceCost {
  id: string; companyId: string; companyName: string; name: string; category: CostCategory; amount: number; currency: Currency;
  recurrence: 'monthly' | 'once'; startMonth: string; endMonth: string | null; payDay: number; notes: string | null;
  appliesInMonth?: boolean; monthAmount?: number;
}
export type FinanceCostInput = Omit<FinanceCost, 'id' | 'companyName' | 'appliesInMonth' | 'monthAmount'>;
export interface FinanceCostsResponse {
  currency: Currency; month: string; companies: FinanceCompany[]; costs: FinanceCost[];
  totals: { month: number; recurring: number; once: number; byCategory: Partial<Record<CostCategory, number>> };
}
export interface CashInput { companyId: string; date: string; kind: CashEntry['kind']; amount: number; currency: Currency; note?: string | null }


/* ---------- 0.18 · criação automatizada de campanhas Meta ---------- */
/** Perfil Meta de contingência. 0.18.2: conectado via Facebook Login (source 'oauth'); 'system_user' = token manual legado. */
export interface MetaProfile {
  id: string;
  name: string;
  source: 'oauth' | 'system_user';
  /** id do Perfil do Facebook que autorizou (app-scoped) */
  fbUserId: string | null;
  email: string | null;
  businessId: string | null;
  systemUserName: string | null;
  tokenLast4: string | null;
  status: 'valid' | 'invalid' | 'pending' | 'expired';
  message: string | null;
  scopes: string[];
  declinedScopes: string[];
  /** null = não expira (System User legado) */
  tokenExpiresAt: string | null;
  lastValidatedAt: string | null;
  lastSyncedAt: string | null;
  syncError: string | null;
  counts: { businesses: number; adAccounts: number; pages: number; datasets: number };
  createdAt: string;
  updatedAt: string;
}
export interface MetaProfileSync { profile: MetaProfile; sync: { counts: { business: number; ad_account: number; page: number; dataset: number }; warnings: string[] } }
export interface MetaAdAccount { id: string; name: string; status: number | null; currency: string | null; timezone: string | null; businessId: string | null; plutoAccountId: string; sites: string[] }
export interface MetaPage { id: string; name: string; category: string | null; tasks: string[] }
export interface MetaDataset { id: string; name: string; lastFiredAt: string | null; unavailable: boolean }

export const META_CTAS = ['LEARN_MORE', 'SHOP_NOW', 'SIGN_UP', 'DOWNLOAD', 'WATCH_MORE', 'GET_OFFER', 'APPLY_NOW', 'SUBSCRIBE'] as const;
export type MetaCta = (typeof META_CTAS)[number];
export const META_COPY_LIMITS = { headline: 40, primaryText: 125, description: 30 } as const;
export const META_OBJECTIVES = ['OUTCOME_TRAFFIC', 'OUTCOME_SALES', 'OUTCOME_LEADS', 'OUTCOME_ENGAGEMENT'] as const;
/** Posicionamentos manuais do Conjunto (targeting.publisher_platforms / <plataforma>_positions / device_platforms). */
export const META_PLATFORMS = ['facebook', 'instagram', 'audience_network', 'messenger'] as const;
export type MetaPlatform = (typeof META_PLATFORMS)[number];
export const META_PLATFORM_POSITIONS = {
  facebook: ['feed', 'profile_feed', 'marketplace', 'right_hand_column', 'search', 'story', 'facebook_reels', 'instream_video'],
  instagram: ['stream', 'profile_feed', 'explore', 'explore_home', 'ig_search', 'story', 'reels'],
  audience_network: ['classic', 'rewarded_video'],
  messenger: ['messenger_home', 'story'],
} as const satisfies Record<MetaPlatform, readonly string[]>;
export const META_DEVICES = ['mobile', 'desktop'] as const;
export const META_OPT_GOALS = ['LANDING_PAGE_VIEWS', 'LINK_CLICKS', 'OFFSITE_CONVERSIONS', 'IMPRESSIONS', 'REACH'] as const;
export const META_CONVERSION_EVENTS = ['PURCHASE', 'LEAD', 'COMPLETE_REGISTRATION', 'ADD_TO_CART', 'INITIATED_CHECKOUT', 'ADD_PAYMENT_INFO', 'ADD_TO_WISHLIST', 'CONTENT_VIEW',
  'SEARCH', 'CONTACT', 'SCHEDULE', 'START_TRIAL', 'SUBMIT_APPLICATION', 'SUBSCRIBE'] as const;
/** Eventos personalizados do Pixel para o campo "Evento do Pixel" (além dos padrão). */
export interface MetaConversionEvents { customConversions: { id: string; name: string; eventType: string | null }[]; customEvents: { name: string; count: number }[]; warnings: string[] }

export interface MetaCopy { angle?: string; headline: string; primaryText: string; description: string; cta: MetaCta }
export interface MetaCopyRequest { site: string; count: number; offer: string; language: 'pt-BR' | 'en-US' | 'es-ES'; tone?: string }
export interface MetaCopyResponse { site: string; model: string; requested: number; returned: number; dropped: number; variations: MetaCopy[] }

export interface MetaSuggestion {
  site: string;
  window: { from: string; to: string; days: number };
  confidence: 'high' | 'medium' | 'low' | 'none';
  objective: { value: (typeof META_OBJECTIVES)[number]; optimizationGoal: (typeof META_OPT_GOALS)[number]; basis: string; note: string };
  dailyBudget: { usd: number | null; brl: number | null; rangeUsd: [number, number] | null; basis: string; note: string };
  audience: { countries: { code: string; spendUsd: number; revenueUsd: number; roi: number | null }[]; avoidCountries: { code: string; spendUsd: number; roi: number | null }[]; ageMin: number; ageMax: number; genders: 'all'; basis: string; note: string };
  evidence: { campaignId: string; name: string; spendUsd: number; revenueUsd: number; roi: number | null; avgDailySpendUsd: number | null }[];
  warnings: string[];
}
export interface MetaTrackedUrl { site: string; link: string; urlTags: string; preview: string; replaced: string[] }

export interface MetaUploadResponse {
  adAccountId: string;
  uploaded: { index: number; filename: string; imageHash: string; url: string | null; bytes: number }[];
  failed: { index: number; filename: string; code: string; message: string }[];
}

/** 0.18.39 · Categoria especial do anúncio (Meta). EMPLOYMENT/HOUSING/CREDIT travam idade 18–65+ e todos os gêneros. */
export type MetaSpecialCategory = 'EMPLOYMENT' | 'HOUSING' | 'CREDIT' | 'ISSUES_ELECTIONS_POLITICS';
export interface MetaPublishRequest {
  adAccountId: string;
  pageId: string;
  site: string;
  url: string;
  source: 'manual' | 'ai';
  suggestion?: {
    objective: { value: MetaSuggestion['objective']['value']; optimizationGoal: MetaSuggestion['objective']['optimizationGoal'] };
    dailyBudget: { usd: number | null; brl: number | null };
    audience: { countries: { code: string }[]; ageMin: number; ageMax: number; genders: 'all' };
  };
  campaign: { name?: string; objective?: MetaSuggestion['objective']['value']; status: 'PAUSED' | 'ACTIVE'; specialAdCategories?: MetaSpecialCategory[] };
  adset: { dailyBudget?: number; optimizationGoal?: MetaSuggestion['objective']['optimizationGoal']; countries?: string[]; ageMin?: number; ageMax?: number; genders?: 'all' | 'male' | 'female';
    /** Omitido = posicionamentos automáticos (Advantage+). */
    publisherPlatforms?: MetaPlatform[]; positions?: Partial<Record<MetaPlatform, string[]>>; devicePlatforms?: (typeof META_DEVICES)[number][] };
  tracking: { datasetId?: string; linkDatasetToAdSet: boolean; conversionEvent?: (typeof META_CONVERSION_EVENTS)[number]; customConversionId?: string; customEventName?: string; linkPixelToAds: boolean };
  imageHashes: string[];
  copies: MetaCopy[];
  pairing: 'zip' | 'cross';
  rollbackOnFailure: boolean;
}
export interface MetaRunStep { id: string; seq: number; kind: 'campaign' | 'adset' | 'creative' | 'ad' | 'rollback'; label: string; status: string; metaId: string | null; attempts: number; rateLimited: boolean; errorHttp: number | null; errorMessage: string | null }
export interface MetaRun { id: string; profileId: string; adAccountId: string; site: string; source: string; name: string; status: string; metaCampaignId: string | null; metaAdsetId: string | null; error: string | null; createdAt: string; finishedAt: string | null; steps: MetaRunStep[] }

/** Campanha pendente de envio (rascunho do assistente). */
export type MetaDraftStatus = 'draft' | 'pending' | 'failed';
export interface MetaDraft {
  id: string; profileId: string | null; adAccountId: string | null; site: string | null; name: string; status: MetaDraftStatus;
  lastError: string | null; lastRunId: string | null; createdAt: string; updatedAt: string; copies: number; images: number;
}
export interface MetaDraftSave { name: string; profileId?: string | null; adAccountId?: string | null; site?: string | null; status: MetaDraftStatus; lastError?: string | null; lastRunId?: string | null; state: Record<string, unknown> }

/** Permissões obrigatórias do System User Token (o servidor confere o mesmo conjunto). */
export const META_REQUIRED_SCOPES = ['ads_management', 'ads_read', 'business_management', 'pages_show_list', 'pages_read_engagement', 'public_profile'] as const;

/* ---------- 0.18.6 · Administração → Relatórios (só Admin/SuperAdmin) ---------- */
export type AdminReportPlatform = 'meta' | 'google-ads' | 'gam';
export interface AdminReportAccount { id: string; name: string; externalId: string; currency: string; imported: boolean; status: string }
export interface AdminReportAccountsResponse { platform: AdminReportPlatform; currency: Currency; accounts: AdminReportAccount[] }
/** Métricas por plataforma: Meta e Google Ads em BRL, Ad Manager em USD (sem conversão). */
export type AdminReportMetrics = Record<string, number | null>;
export interface AdminReportRow { date: string | null; accountId: string; accountName: string; externalId: string; metrics: AdminReportMetrics }
export interface AdminReportResponse {
  platform: AdminReportPlatform; mode: 'account' | 'period'; from: string; to: string; currency: Currency;
  accounts: AdminReportAccount[]; rows: AdminReportRow[]; total: AdminReportMetrics;
}

/* ----- 0.18.15 · Fluxo de caixa por faturas de cartão (por usuário; só com a flag can_use_cashflow) ----- */
export type CashflowKind = 'purchase' | 'refund' | 'fee' | 'iof' | 'interest' | 'payment';
export interface CashflowCard { id: string; issuer: string; nickname: string | null; last4: string | null; entryCount: number }
export interface CashflowCardInput { issuer: string; nickname?: string | null; last4?: string | null }
export interface CashflowEntry {
  id: string;
  date: string;                 // data da compra (YYYY-MM-DD)
  description: string;
  descriptionRaw: string | null;
  merchantKey: string;          // origem normalizada (agrupamento por mês)
  kind: CashflowKind;
  amount: number;               // sempre positivo (BRL)
  signedAmount: number;         // + despesa · − estorno · 0 pagamento da fatura
  amountOriginal: number | null;
  currencyOriginal: string | null;
  installmentN: number | null;
  installmentTotal: number | null;
  category: string | null;
  note: string | null;
  excluded: boolean;
  source: 'manual' | 'import';
  cardId: string | null;
  createdAt: string;
}
export interface CashflowEntryInput {
  date: string; description: string; kind: CashflowKind; amount: number; cardId?: string | null;
  installmentN?: number | null; installmentTotal?: number | null; amountOriginal?: number | null; currencyOriginal?: string | null;
  category?: string | null; note?: string | null; excluded?: boolean;
}
export interface CashflowTotals { expenses: number; credits: number; net: number; payments: number; count: number; excludedCount: number }
export interface CashflowMonthEntries { month: string; entries: CashflowEntry[]; totals: CashflowTotals }
export interface CashflowMonthTotal { month: string; expenses: number; credits: number; net: number; count: number }
/* 0.18.16 · faturas em PDF */
export type CashflowRetention = 7 | 30 | 60 | 90 | 365 | null;   // null = nunca apagar o PDF
export interface CashflowStatement {
  id: string; status: 'review' | 'confirmed'; filename: string; size: number; pages: number | null; cardId: string | null;
  issuer: string | null; cardLast4: string | null; closingDate: string | null; dueDate: string | null; totalAmount: number | null;
  hasPdf: boolean; pdfRetentionDays: CashflowRetention; pdfPurgeAt: string | null; pdfPurgedAt: string | null;
  model: string | null; inputTokens: number | null; outputTokens: number | null; createdAt: string; confirmedAt: string | null;
  entryCount: number; itemCount: number; extractedSum: number;
}
export interface CashflowStatementItem {
  date: string; description: string; kind: CashflowKind; amount: number;
  installmentN: number | null; installmentTotal: number | null; amountOriginal: number | null; currencyOriginal: string | null;
  merchantKey: string; duplicate: boolean;
}
export type CashflowMaskCounts = Record<'cpf' | 'cnpj' | 'card' | 'email' | 'phone' | 'cep' | 'address' | 'name' | 'barcode', number>;
export interface CashflowStatementDetail extends CashflowStatement { warnings: string[]; maskCounts: CashflowMaskCounts; items: CashflowStatementItem[] }
export interface CashflowConfirmItem { include: boolean; date: string; description: string; kind: CashflowKind; amount: number; category?: string | null }
/* 0.18.17 · soma mensal por origem e regras de origem */
export type CashflowRuleMatch = 'key' | 'starts' | 'contains';
export interface CashflowRule { id: string; match: CashflowRuleMatch; pattern: string; name: string; category: string | null; matches?: number }
export interface CashflowRuleInput { match: CashflowRuleMatch; pattern: string; name: string; category?: string | null }
export interface CashflowOriginEntry {
  id: string; date: string; description: string; merchantKey: string; kind: CashflowKind; amount: number; signedAmount: number;
  cardId: string | null; statementId: string | null; category: string | null; installmentN: number | null; installmentTotal: number | null;
}
export interface CashflowOriginGroup {
  key: string; name: string; ruleId: string | null; rule: { match: CashflowRuleMatch; pattern: string } | null; category: string | null;
  merchantKeys: string[]; total: number; expenses: number; credits: number; count: number; prevTotal: number;
  statements: { id: string; filename: string }[]; cardIds: string[]; manualCount: number; entries: CashflowOriginEntry[];
}
export interface CashflowOrigins { month: string; total: number; prevTotal: number; groupCount: number; multiSourceCount: number; groups: CashflowOriginGroup[] }

/* ----- 0.18.26 · Agência Autônoma de Arbitragem (só com a flag can_use_arbitrage_agency) ----- */
export type ArbNiche = 'jobs' | 'courses' | 'games' | 'other';
export type ArbImageProvider = 'google' | 'openai' | 'flux' | 'ideogram';
export type ArbSiteStatus = 'setup' | 'active' | 'paused';
export type ArbCheckKey = 'wp' | 'meta' | 'googleAds' | 'image' | 'claude';
export interface ArbCheckResult { ok: boolean; at: string; message: string; details?: Record<string, any> }
export interface ArbChecklistItem { key: string; label: string; status: 'ok' | 'pending' | 'error'; message: string }
export interface ArbSite {
  id: string; domainId: string; hostname: string; gamAccountId: string | null; gamAccountName: string | null; revSharePct: number | null;
  niche: ArbNiche; languages: string[]; targetGeos: string[]; publenoConfirmed: boolean;
  wpUrl: string | null; wpUsername: string; hasWpAppPassword: boolean;
  metaBusinessId: string | null; metaSystemUserId: string | null; metaSystemUserName: string | null; hasMetaToken: boolean;
  metaAdAccountId: string | null; metaPageId: string | null; metaPixelId: string | null; metaDomainVerified: boolean;
  googleAdsCustomerId: string | null; imageProvider: ArbImageProvider | null; hasImageApiKey: boolean;
  /** 0.18.31: chave da API do Claude do site (o ID vem do teste, pela Admin API) */
  hasAnthropicApiKey: boolean; anthropicKeyId: string | null; anthropicKeyName: string | null;
  aiMonthlyCapUsd: number | null; operationStartDate: string | null; campaignStartTime: string; minRoiPct: number; testBudgetBrl: number;
  status: ArbSiteStatus; notes: string | null;
  /** 0.18.51 · páginas de vagas do site para o "algo a mais" das LPs */
  extraPages: ArbExtraPage[];
  /** 0.18.52 · botão do "algo a mais" das LPs */
  ctaStyle: ArbCtaStyle;
  checks: Partial<Record<ArbCheckKey, ArbCheckResult | null>>; checklist: ArbChecklistItem[]; ready: boolean;
  /** 0.18.44 · travas do Guardião de risco */
  riskHolds: Partial<Record<ArbRiskKind, { reason: string; at: string; until?: string }>>;
  createdAt: string; updatedAt: string;
}
/** Segredos: string grava, null apaga, ausente mantém. */
export interface ArbSiteInput {
  domainId?: string; gamAccountId?: string | null; niche?: ArbNiche; languages?: string[]; targetGeos?: string[]; publenoConfirmed?: boolean;
  wpUrl?: string | null; wpUsername?: string; wpAppPassword?: string | null;
  metaBusinessId?: string | null; metaSystemUserId?: string | null; metaSystemUserName?: string | null; metaToken?: string | null;
  metaAdAccountId?: string | null; metaPageId?: string | null; metaPixelId?: string | null; metaDomainVerified?: boolean;
  googleAdsCustomerId?: string | null; imageProvider?: ArbImageProvider | null; imageApiKey?: string | null; anthropicApiKey?: string | null;
  aiMonthlyCapUsd?: number | null; operationStartDate?: string | null; campaignStartTime?: string; minRoiPct?: number; testBudgetBrl?: number; notes?: string | null;
  extraPages?: ArbExtraPage[];
  ctaStyle?: ArbCtaStyle;
}
/** 0.18.52 · pulse = borda pulsante · shine = brilho passando · link = link simples */
export type ArbCtaModel = 'pulse' | 'shine' | 'solid' | 'outline' | 'link';
export interface ArbCtaStyle { model: ArbCtaModel; color: string; fullWidth: boolean; middle: boolean }
/** 0.18.51 · página do site que entrega o "algo a mais" de uma área; a geral (no máximo uma) serve quando nenhuma área combina */
export interface ArbExtraPage { label: string; url: string; keywords: string; general: boolean }
export interface ArbOptions {
  domains: { id: string; hostname: string; gamAccountId: string | null; inAgency: boolean; revShare: number | null }[];
  gamAccounts: { id: string; name: string; externalId: string; status: string }[];
  imageProviders: { key: ArbImageProvider; label: string; testable: boolean }[];
}
/** 0.18.31 · Despesas de API da Agência (GET /agency/costs). Valores em USD; dias em UTC. */
export interface ArbCostSite {
  id: string; hostname: string; status: ArbSiteStatus; capUsd: number | null; keyName: string | null; keyLinked: boolean; hasKey: boolean;
  amountUsd: number; listAmountUsd: number; requests: number; monthToDateUsd: number;
}
export interface ArbCosts {
  from: string; to: string; adminConfigured: boolean;
  sync: { lastRunAt: string | null; lastStatus: string | null; nextRunAt: string | null; enabled: boolean; lastMessage: string | null } | null;
  sites: ArbCostSite[];
  byModel: { siteId: string; provider: string; model: string | null; amountUsd: number; requests: number }[];
  daily: { date: string; siteId: string; amountUsd: number }[];
}
/** 0.18.37 · Despesas de API → detalhamento: uma chamada de API de um agente da Agência. estCostUsd é estimativa do Pluto. */
export interface ArbApiCall {
  id: string; createdAt: string; siteId: string | null; hostname: string | null; agent: string; task: string; provider: string; api: string; model: string | null;
  inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number; estCostUsd: number; userName: string | null;
}
export interface ArbApiCalls { total: number; inputTokens: number; outputTokens: number; estCostUsd: number; limit: number; offset: number; rows: ArbApiCall[] }
export interface ArbSkillVersion { version: number; base: string; guidelines: string; params: Record<string, unknown>; note: string | null; createdAt: string; createdBy: string | null }
/** 0.18.33: paramsDoc = parâmetros aceitos pela Skill (null = qualquer objeto JSON) */
export interface ArbSkillParamDoc { key: string; type: string; description: string }
/** 0.18.88 · estratégia (conjunto de dados) de um agente: base, diretrizes e parâmetros, com histórico próprio */
export interface ArbSkillStrategy { id: string; name: string; description: string; seedKey: string | null; createdAt: string; versionCount: number; current: ArbSkillVersion }
export interface ArbSkill {
  key: string; name: string; description: string; paramsDoc: ArbSkillParamDoc[] | null;
  /** 0.18.88 · estratégias do agente; activeStrategyId = a que os agentes usam */
  strategies: ArbSkillStrategy[]; activeStrategyId: string | null; activatedAt: string | null; activatedBy: string | null;
}
export interface ArbActivateOptions {
  lpCycle?: { start: 'now' | 'later'; sites?: { siteId: string; lpTestIds: string[]; openCampaigns: boolean }[] };
  campaigns?: 'keep' | 'pause';
}
export type ArbCycleStatus = 'generating' | 'running' | 'awaiting_decision' | 'closed' | 'cancelled';
export interface ArbCycle { id: string; seq: number; source: 'new' | 'keep' | 'existing'; status: ArbCycleStatus; lpsTarget: number; cycleDays: number; lpTestIds: string[]; openCampaigns: boolean; startsOn: string; endsOn: string }
export interface ArbCycleLp { id: string; title: string; url: string; status: string; createdAt: string; blockActive: boolean }
export interface ArbCycleSite { siteId: string; hostname: string; current: ArbCycle | null; last: ArbCycle | null; lps: ArbCycleLp[] }

/* ----- 0.18.35 · 0.18.36 · Rewarded por LP (campos com os nomes do painel da Publeno) e testes de gatilho por nicho ----- */
export type ArbTrigger = 'quiz' | 'element_custom' | 'element_custom_user';
export type ArbQuizStatus = 'draft' | 'review' | 'active' | 'archived';
export type ArbFlag = '0' | '1';
export interface ArbQuizAlternative { id: string; text: string; goto: string; url: string }
export interface ArbQuizQuestion { id: string; question: string; alternatives: ArbQuizAlternative[] }
/** 0.18.90 · tempo máximo do vídeo premiado (s; "0" = sem limite) e modelos do Card da Publeno ("" = Card de sempre) */
export type ArbVideoDuration = string;
export type ArbCardTheme = '' | 'stories' | 'editorial' | 'preview' | 'lock' | 'chat' | 'ticket' | 'steps' | 'question' | 'gift' | 'sheet' | 'toc'
  | 'reveal' | 'retro' | 'flip' | 'brutal' | 'envelope' | 'battery' | 'vinyl' | 'glass' | 'minimal';
interface ArbBlockCommon { config_name: string; status: ArbFlag; frequency: '0' | '1' | '5' | '10' | '30' | '60'; video_max_duration: ArbVideoDuration }
/** 0.18.46 · seção Modal do painel (quiz e card) */
interface ArbBlockModal { show_policy_links: ArbFlag; privacy_link_text: string; terms_link_text: string; footer_text: string }
export interface ArbQuizConfig extends ArbBlockCommon, ArbBlockModal {
  trigger: 'quiz'; device: 'all' | 'desktop' | 'smartphone'; questions: ArbQuizQuestion[];
  message_loading: string; quiz_wait_ad_ready: ArbFlag;
  message_congratulation: string; button_text_congratulation: string; message_view_ad: string;
  quiz_destination_mode: 'link' | 'replace'; quiz_destination_link: string; quiz_url_search: string; quiz_url_replace: string;
  show_modal_close_button: ArbFlag;
  color_button: string; color_text_button: string; color_quiz_background: string; color_quiz_overlay: string; color_quiz_progress: string; color_quiz_text: string;
}
export interface ArbCardConfig extends ArbBlockCommon, ArbBlockModal {
  trigger: 'element_custom'; device: 'all' | 'desktop' | 'smartphone';
  element_custom: string; element_custom_offset: number; element_custom_lock_scroll: ArbFlag;
  message_loading: string; title: string; description: string; text_button: string; icon_type: '' | 'emoji'; icon: string; message_view_ad: string;
  show_modal_close_button: ArbFlag; button_size: 'normal' | 'large' | 'full'; button_shape: 'rounded' | 'square'; button_border: ArbFlag; button_border_color: string;
  element_custom_background: string; color_button: string; color_text_button: string; color_title: string; color_description: string; color_ad_message: string;
  card_theme: ArbCardTheme; /** 0.18.92 */ show_later_button: ArbFlag; color_accent: string; color_backdrop: string; kicker: string; highlight_word: string;
  chat_messages: string[]; step_labels: string[]; question_options: string[];
}
export interface ArbOwnConfig extends ArbBlockCommon {
  trigger: 'element_custom_user'; pluto_label: string; pluto_placement: 'more_link' | 'after_intro' | 'end'; pluto_href: string;
}
export type ArbBlockConfig = ArbQuizConfig | ArbCardConfig | ArbOwnConfig;
export interface ArbQuizMetrics {
  period: { start: string; end: string }; found: boolean; truncated: boolean;
  pageViews: number; visitors: number; rewardedCompletionPct: number | null; impressionsPerPv: number | null; avgScrollPct: number | null;
}
export interface ArbRewardedBlock {
  id: string; siteId: string; lpUrl: string; lpPath: string; trigger: ArbTrigger; status: ArbQuizStatus; source: 'manual' | 'ai';
  config: ArbBlockConfig; check: { errors: string[]; warnings: string[] };
  sheet: { section: string; field: string; key: string; value: string }[]; ownElementHtml: string | null;
  skillVersion: number | null; aiModel: string | null; aiRationale: string | null;
  metrics: ArbQuizMetrics | null; metricsAt: string | null; activatedAt: string | null; activatedBy: string | null; createdAt: string; updatedAt: string;
  /** 0.18.77 · bloco na Publeno (envio pela API) */
  publeno: { configId: string | null; state: 'on' | 'off' | null; syncedAt: string | null; error: string | null; attempts: number };
  /** resposta da mudança de situação: ressalva do envio à Publeno */
  warning?: string | null;
  /** 0.18.79 · LP em experimento do A/B da Publeno (bloco travado) */
  abTest: { id: string; name: string } | null;
}
export interface ArbRewardedList {
  hostname: string; niche: ArbNiche;
  /** 0.18.77 · parâmetro publenoSync da Skill do Configurador do rewarded */
  publenoSync: 'auto' | 'manual';
  limits: { maxQuestions: number; maxAlternatives: number; maxQuestionLength: number; maxAlternativeLength: number };
  defaultTrigger: { trigger: ArbTrigger; source: 'site' | 'niche' | 'skill'; testId: string | null };
  runningTest: { id: string; name: string; arms: ArbTrigger[]; site_id: string | null } | null;
  blocks: ArbRewardedBlock[];
}
export type ArbTestStatus = 'planned' | 'running' | 'decided' | 'cancelled';
export type ArbSplitMethod = 'publeno_ab' | 'pluto_tracker' | 'manual';
export interface ArbArmResult { sessions: number; revenueUsd: number; pageViews: number; rewards?: number | null; source?: string | null; updatedAt?: string; probBest?: number | null }
export interface ArbArmEval { trigger: ArbTrigger; sessions: number; revenueUsd: number; pageViews: number; rewards: number | null; probBest: number | null; rpmSessions: number | null; pagesPerSession: number | null; rewardRate: number | null }
export interface ArbRewardedTest {
  id: string; niche: ArbNiche; siteId: string | null; hostname: string | null; name: string; arms: ArbTrigger[]; splitMethod: ArbSplitMethod; status: ArbTestStatus;
  minDays: number; minSessionsPerArm: number; minLiftPct: number; maxPagesPerSessionDropPct: number;
  results: Partial<Record<ArbTrigger, ArbArmResult>>; winner: ArbTrigger | null; decisionNote: string | null; notes: string | null;
  startedAt: string | null; endedAt: string | null; decidedBy: string | null; createdAt: string; updatedAt: string;
  evaluation: { arms: ArbArmEval[]; leader: ArbTrigger | null; liftPct: number | null; days: number | null; gates: { key: string; label: string; ok: boolean; detail: string }[]; ready: boolean; suggestedWinner: ArbTrigger | null };
  coverage: { lps: number; complete: number };
  /** 0.18.79 · A/B da Publeno */
  maxDays: number; minConfidence: number; auto: boolean; runs: ArbTestRun[];
}
export interface ArbTestRun {
  id: string; siteId: string; hostname: string; lpUrl: string; lpPath: string; experimentId: string | null;
  status: 'preparing' | 'running' | 'applied' | 'stopped' | 'failed'; winner: ArbTrigger | null; error: string | null; attempts: number;
  startedAt: string | null; syncedAt: string | null;
  /** 0.18.80 · versões do experimento (posição 0 = controle); resultados e vencedora por posição */
  arms: { name: string; trigger: ArbTrigger; dims: string[]; hypothesis: string }[]; winnerArm: number | null; results: Record<string, ArbArmResult>;
}
export interface ArbRewardedTests {
  tests: ArbRewardedTest[];
  defaults: { niche: ArbNiche; siteId: string | null; hostname: string | null; trigger: ArbTrigger; testId: string | null; decidedBy: string | null; decidedAt: string }[];
  sites: { id: string; hostname: string; niche: ArbNiche }[];
  skillDefaults: { arms: ArbTrigger[]; minDays: number; minSessionsPerArm: number; minLiftPct: number; maxPagesPerSessionDropPct: number; maxDays: number; minConfidence: number; publenoAb: 'auto' | 'manual'; armsPerLp: number };
  /** 0.18.79 · testes no A/B da Publeno rodam sozinhos ("auto") ou com resultados lançados à mão */
  abMode: 'auto' | 'manual';
  /** 0.18.90 · torneio de modelos do Card da Publeno por site */
  cardThemes: ArbCardThemeSite[];
}
export interface ArbCardThemeStanding { theme: ArbCardTheme; label: string; sessions: number; revenueUsd: number; pageViews: number; rpmSessions: number | null; lps: number }
export interface ArbCardThemeSite {
  siteId: string; hostname: string; niche: ArbNiche; mode: 'tournament' | 'fixed'; base: ArbCardTheme; baseLabel: string;
  candidates: { theme: ArbCardTheme; label: string }[]; since: string | null;
  decision: { status: 'decided' | 'inconclusive'; theme: ArbCardTheme; label: string; note: string; decidedAt: string; decidedBy: string | null } | null;
  standings: ArbCardThemeStanding[];
}

/* ----- 0.18.39 · Atividade dos agentes (Orquestrador e Otimizador no agendador) ----- */
export interface ArbLpDraft { id: string; taskId: string; keyword: string; title: string; slug: string; metaDescription: string; promise: string; extraUrl: string | null; extraLabel: string | null; angles: string[]; html: string; qa: { approved: boolean; issues: string[]; words: number } | null; status: 'review' | 'rejected' | 'published'; wpUrl: string | null }
export type ArbRiskKind = 'account' | 'spend' | 'gam';
/** 0.18.44 · central de avisos da Agência */
export interface ArbNotification { id: string; siteId: string | null; hostname: string | null; source: string; severity: 'info' | 'warn' | 'critical'; title: string; message: string; link: string | null; createdAt: string; readAt: string | null; readByName: string | null }
export interface ArbNotifications { items: ArbNotification[]; unread: number; unreadCritical: number }
export type ArbTaskStatus = 'pending' | 'in_progress' | 'review' | 'done' | 'failed' | 'cancelled';
/** 0.18.43 · anúncio gerado pelo Gestor de mídia (texto + imagem já na biblioteca da conta) */
export interface ArbAdDraft { id: string; taskId: string; seq: number; angle: string; headline: string; primaryText: string; description: string; cta: string; imageUrl: string | null; status: 'draft' | 'approved' | 'rejected'; metaAdIds: string[] | null;
  /** 0.18.88 · par CBO + ABO: uma copy por conjunto (o anúncio deste criativo no conjunto j usa a copy j) */
  copyVariants?: { headline: string; description: string; cta: string }[] | null }
export interface ArbTask {
  id: string; agent: string; kind: 'new_test' | 'new_topic' | 'new_lp'; status: ArbTaskStatus; title: string; payload: Record<string, any>; error: string | null;
  createdBy: string; updatedByName: string | null; createdAt: string; updatedAt: string; finishedAt: string | null; drafts: ArbAdDraft[];
  result: Record<string, any> | null;
  /** 0.18.45 · LP escrita (tarefas new_lp) */
  lp: ArbLpDraft | null;
}
export interface ArbAgentEvent { id: string; agent: 'orchestrator' | 'optimizer' | 'media-buyer' | 'risk-guardian' | 'content'; level: 'info' | 'action' | 'warn' | 'error'; message: string; createdAt: string }
export interface ArbOptimizerAction {
  id: string; action: 'pause_ad' | 'end_campaign' | 'scale_up' | 'scale_revert' | 'scale_pause' | 'scale_duplicate' | 'scale_winner'; mode: 'auto' | 'suggest'; status: 'ok' | 'failed' | 'suggested'; reason: string;
  metrics: Record<string, unknown>; error: string | null; metaCampaignId: string; metaAdId: string | null; createdAt: string;
}
export interface ArbAgentJob { id: 'agency.orchestrator' | 'agency.optimizer' | 'agency.media-buyer' | 'agency.risk-guardian' | 'agency.content'; label: string; enabled: boolean; everyMinutes: number; lastRunAt: string | null; lastStatus: string | null; nextRunAt: string | null; lastMessage: string | null }
export interface ArbActivity { tasks: ArbTask[]; events: ArbAgentEvent[]; actions: ArbOptimizerAction[]; jobs: ArbAgentJob[]; lpTests: ArbLpTest[] }
/** 0.18.63 · teste de LP de uma semana (uma campanha por dia útil, cada uma numa variante com gatilho rewarded diferente) */
export interface ArbLpTestNumbers { spendBrl: number; revenueBrl: number; profitBrl: number; roiPct: number | null; campaigns: number; from: string; to: string; minRoiPct?: number }
export interface ArbLpVariant {
  id: string; seq: number; trigger: ArbTrigger; quizQuestions: number | null; lpUrl: string | null; status: 'pending' | 'created' | 'launched' | 'failed' | 'skipped';
  error: string | null; blockId: string | null; blockStatus: ArbQuizStatus | null; taskId: string | null; taskStatus: ArbTaskStatus | null; metaCampaignId: string | null; launchedOn: string | null;
  /** 0.18.68 · noindex/canonical da variante (2+) e retirada do ar no fim do teste */
  seoStatus?: 'ok' | 'unsupported' | 'unverified' | null; seoNote?: string | null; retiredAt?: string | null;
  /** 0.18.81 · campanhas já abertas para a página (relançamento só depois que o Otimizador encerrou a anterior) */
  campaigns?: number;
}
/** 0.18.81 · experimento do A/B da Publeno no teste de LP (ciclo 1: LP nova, 7 dias; ciclo 2: LP aprovada) */
export type ArbLpAbRun = Pick<ArbTestRun, 'id' | 'experimentId' | 'status' | 'winnerArm' | 'error' | 'startedAt' | 'syncedAt' | 'arms' | 'results'> & { cycle: 1 | 2 };
export interface ArbLpTest {
  id: string; keyword: string; title: string; lpUrl: string; status: 'testing' | 'approved' | 'discarded' | 'expired' | 'cancelled'; testDays: number;
  startedOn: string | null; endsOn: string | null; result: ArbLpTestNumbers | null; numbers?: ArbLpTestNumbers | null; decidedAt: string | null; createdAt: string; variants: ArbLpVariant[];
  ab?: ArbLpAbRun[];
  /** 0.18.92 · LP do ciclo de LPs aberto */
  inCycle?: boolean;
  /** 0.18.93 · último aviso de A/B do rewarded que não saiu (48 h) */
  abError?: { message: string; at: string } | null;
}

/* 0.18.96 · Agência → Site do zero: decisões do projeto e relatório da escolha do nicho */
export type ArbNewSiteStatus = 'draft' | 'niche_research' | 'niche_report' | 'niche_chosen';
export interface ArbBlockLimits {
  displayPerPage: number; paragraphsBetween: number; displayAboveFold: boolean;
  interstitialEveryPages: number; interstitialPerSession: number; interstitialMinSeconds: number;
}
export interface ArbCriterion { milestone: string; metric: string; op: '>=' | '<='; target: number; onFail: string; approver: 'manual' | 'agent' }
export interface ArbNewSite {
  id: string; name: string; countries: string[]; languages: string[]; pilotDomain: string | null; validationDomain: string | null;
  credSiteId: string | null; credHostname: string | null;
  validationDailyBrl: number | null; validationTotalBrl: number | null; pilotDailyBrl: number | null; pilotTotalBrl: number | null;
  blockLimits: ArbBlockLimits; criteria: ArbCriterion[]; extraExcluded: string[]; legalReview: string;
  status: ArbNewSiteStatus; researchError: string | null; researchStartedAt: string | null; researchFinishedAt: string | null;
  chosenNicheId: string | null; createdByName: string | null; createdAt: string; updatedAt: string; missing: string[];
  chosenNiche?: string | null; candidates?: number | ArbNicheCandidate[];
}
export interface ArbNicheCandidate {
  id: string; country: string; language: string; niche: string; description: string | null; seeds: string[]; searches: number | null; bidHigh: number | null;
  currency: string | null; trendPct: number | null; seasonality: number | null; fbInterest: string | null; fbAudience: number | null;
  fbAudienceScope: 'country' | 'global' | null; specialCategory: string | null; flags: string[]; score: number | null; excluded: boolean; rank: number | null;
}
export interface ArbNewSiteOptions {
  countries: { code: string; name: string; langs: string[] }[]; languages: { code: string; name: string }[];
  excluded: { key: string; label: string; why: string }[]; metrics: { key: string; label: string }[];
  defaultCriteria: ArbCriterion[]; defaultLimits: ArbBlockLimits;
}
export type ArbNewSiteInput = Partial<Pick<ArbNewSite, 'name' | 'countries' | 'languages' | 'pilotDomain' | 'validationDomain' | 'credSiteId' | 'validationDailyBrl'
  | 'validationTotalBrl' | 'pilotDailyBrl' | 'pilotTotalBrl' | 'blockLimits' | 'criteria' | 'extraExcluded'>>;
