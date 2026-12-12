import { lazy, Suspense, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { AppShell } from '@/components/layout/AppShell';
import { NoAccess, PageSkeleton } from '@/components/ui/States';
import type { Capability } from '@/types/api';

// Cada tela vira um arquivo JS separado (carrega só quando abre).
const Login = lazy(() => import('@/pages/Login'));
const Security2fa = lazy(() => import('@/pages/Security2fa'));   // 0.18.18
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const Reports = lazy(() => import('@/pages/Reports'));
const Domains = lazy(() => import('@/pages/Domains'));
const DomainDetail = lazy(() => import('@/pages/DomainDetail'));
const Urls = lazy(() => import('@/pages/Urls'));
const Campaigns = lazy(() => import('@/components/campaigns/CampaignsView').then((m) => ({ default: m.CampaignsView })));
const AdManager = lazy(() => import('@/pages/AdManager'));
const Links = lazy(() => import('@/pages/Links'));
const Placements = lazy(() => import('@/pages/Placements'));
const CompanyOverview = lazy(() => import('@/pages/CompanyOverview'));
const AttributionHealth = lazy(() => import('@/pages/AttributionHealth'));
const UtmDebugger = lazy(() => import('@/pages/UtmDebugger'));
const Accounts = lazy(() => import('@/pages/admin/Accounts'));
const AdminDomains = lazy(() => import('@/pages/admin/AdminDomains'));
const Utms = lazy(() => import('@/pages/admin/Utms'));
const Currency = lazy(() => import('@/pages/admin/Currency'));
const UsersSquads = lazy(() => import('@/pages/admin/UsersSquads'));
const IntegrationGoogle = lazy(() => import('@/pages/admin/IntegrationGoogle'));
const IntegrationMeta = lazy(() => import('@/pages/admin/IntegrationMeta'));
const IntegrationGam = lazy(() => import('@/pages/admin/IntegrationGam'));
const IntegrationPubleno = lazy(() => import('@/pages/admin/IntegrationPubleno'));
const AdminReports = lazy(() => import('@/pages/admin/AdminReports'));
const ChangeLog = lazy(() => import('@/pages/admin/ChangeLog'));   // 0.18.22
const MetaProfiles = lazy(() => import('@/pages/meta/MetaProfiles'));
const MetaCampaignWizard = lazy(() => import('@/pages/meta/MetaCampaignWizard'));
const CashFlow = lazy(() => import('@/pages/cashflow/CashFlow'));
const CashflowStatements = lazy(() => import('@/pages/cashflow/Statements'));
const AgencySites = lazy(() => import('@/pages/agency/AgencySites'));
const AgencySite = lazy(() => import('@/pages/agency/AgencySite'));
const AgencySkills = lazy(() => import('@/pages/agency/AgencySkills'));
const AgencyCosts = lazy(() => import('@/pages/agency/AgencyCosts'));
const AgencyNotifications = lazy(() => import('@/pages/agency/AgencyNotifications'));
const AgencyRewarded = lazy(() => import('@/pages/agency/AgencyRewarded'));
const AgencyRewardedTests = lazy(() => import('@/pages/agency/AgencyRewardedTests'));
const AgencyNewSites = lazy(() => import('@/pages/agency/AgencyNewSites'));
const AgencyNewSite = lazy(() => import('@/pages/agency/AgencyNewSite'));
const FinanceCash = lazy(() => import('@/pages/finance/Cash'));
const FinanceCosts = lazy(() => import('@/pages/finance/Costs'));
const FinanceCommissions = lazy(() => import('@/pages/finance/Commissions'));

/** Esconde as telas de admin do Gestor. O servidor também responde 403 em /admin/*. */
function RequireAdmin({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth();
  return isAdmin ? <>{children}</> : <NoAccess msg="Esta área é exclusiva de Admin e SuperAdmin." />;
}
/** Módulo desligado para o Gestor em Permissões. O servidor responde 403 nas rotas dele. */
function RequireCap({ cap, children }: { cap: Capability; children: ReactNode }) {
  const { can } = useAuth();
  return can(cap) ? <>{children}</> : <NoAccess msg="Este módulo não está liberado para o seu usuário." />;
}
/** 0.18: criação automatizada de campanhas Meta — só com a flag atribuída pelo SuperAdmin. O servidor também responde 403. */
function RequireMetaCampaigns({ children }: { children: ReactNode }) {
  const { canMetaCampaigns } = useAuth();
  return canMetaCampaigns ? <>{children}</> : <NoAccess msg="A criação automatizada de campanhas Meta não está liberada para o seu usuário. Peça a um SuperAdmin." />;
}
/** 0.18.14: Fluxo de caixa (faturas de cartão) — só com a flag atribuída pelo SuperAdmin. O servidor também responde 403. */
function RequireCashflow({ children }: { children: ReactNode }) {
  const { canCashflow } = useAuth();
  return canCashflow ? <>{children}</> : <NoAccess msg="O Fluxo de caixa não está liberado para o seu usuário. Peça a um SuperAdmin." />;
}
/**
 * 0.18.26: Agência Autônoma de Arbitragem — só com a flag atribuída pelo SuperAdmin. O servidor também responde 404.
 * 0.18.27: sem a flag, /agencia volta para o Dashboard sem mensagem (o módulo não aparece para quem não foi autorizado).
 */
function RequireAgency({ children }: { children: ReactNode }) {
  const { canAgency } = useAuth();
  return canAgency ? <>{children}</> : <Navigate to="/" replace />;
}
/** Finance: Admin/SuperAdmin e sócios das Empresas. O servidor também responde 403. */
function RequireFinance({ children }: { children: ReactNode }) {
  const { canFinance } = useAuth();
  return canFinance ? <>{children}</> : <NoAccess msg="Finanças é só para Admin e sócios das Empresas." />;
}
/** 0.18.9: Usuários & Squads — o Gerente entra só na lista de gestores (atribui domínios e contas do alcance dele). */
function RequireAdminOrGerente({ children }: { children: ReactNode }) {
  const { isAdmin, user } = useAuth();
  return isAdmin || user?.role === 'gerente' ? <>{children}</> : <NoAccess msg="Esta área é exclusiva de Admin, SuperAdmin e Gerente." />;
}
const S = (el: ReactNode) => <Suspense fallback={<PageSkeleton />}>{el}</Suspense>;
const F = (el: ReactNode) => S(<RequireFinance>{el}</RequireFinance>);
const C = (cap: Capability, el: ReactNode) => S(<RequireCap cap={cap}>{el}</RequireCap>);
const M = (el: ReactNode) => S(<RequireMetaCampaigns>{el}</RequireMetaCampaigns>);
const CF = (el: ReactNode) => S(<RequireCashflow>{el}</RequireCashflow>);
const AG = (el: ReactNode) => S(<RequireAgency>{el}</RequireAgency>);
const A = (el: ReactNode) => S(<RequireAdmin>{el}</RequireAdmin>);

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={S(<Login />)} />
      {/* 0.18.18: ativação/gerência do 2FA — fora do AppShell (o servidor bloqueia o resto do dash até ativar) */}
      <Route path="/seguranca/2fa" element={S(<Security2fa />)} />
      <Route element={<AppShell />}>
        <Route index element={S(<Dashboard />)} />
        <Route path="relatorios" element={C('reports.view', <Reports />)} />
        <Route path="dominios" element={S(<Domains />)} />
        <Route path="dominios/:domain" element={S(<DomainDetail />)} />
        <Route path="urls" element={C('urls.view', <Urls />)} />
        {/* 0.17: Contas × Sites — Gestor (só o que é dele), Gerente, Admin, SuperAdmin; o servidor filtra */}
        <Route path="vinculos" element={S(<Links />)} />
        <Route path="google-ads" element={C('campaigns.google.view', <Campaigns key="google" platform="google" />)} />
        <Route path="meta-ads" element={C('campaigns.meta.view', <Campaigns key="meta" platform="meta" />)} />
        <Route path="criar-campanha-meta" element={M(<MetaCampaignWizard />)} />
        <Route path="perfis-meta" element={M(<MetaProfiles />)} />
        <Route path="fluxo-caixa" element={CF(<CashFlow />)} />
        <Route path="faturas" element={CF(<CashflowStatements />)} />
        {/* 0.18.26 · Agência Autônoma de Arbitragem */}
        <Route path="agencia">
          <Route index element={<Navigate to="sites" replace />} />
          <Route path="sites" element={AG(<AgencySites />)} />
          <Route path="sites/:id" element={AG(<AgencySite />)} />
          <Route path="sites/:id/rewarded" element={AG(<AgencyRewarded />)} />
          <Route path="site-do-zero" element={AG(<AgencyNewSites />)} />
          <Route path="site-do-zero/:id" element={AG(<AgencyNewSite />)} />
          <Route path="skills" element={AG(<AgencySkills />)} />
          <Route path="testes-rewarded" element={AG(<AgencyRewardedTests />)} />
          <Route path="despesas" element={AG(<AgencyCosts />)} />
          <Route path="avisos" element={AG(<AgencyNotifications />)} />
        </Route>
        <Route path="empresas/:id" element={S(<CompanyOverview />)} />
        <Route path="placements" element={C('campaigns.google.view', <Placements />)} />
        <Route path="ad-manager" element={C('gam.view', <AdManager />)} />
        <Route path="atribuicao" element={C('attribution.view', <AttributionHealth />)} />
        <Route path="utm-debugger" element={C('utm.debug', <UtmDebugger />)} />
        <Route path="finance">
          <Route index element={<Navigate to="caixa" replace />} />
          <Route path="caixa" element={F(<FinanceCash />)} />
          <Route path="custos" element={F(<FinanceCosts />)} />
          {/* Comissões: também o Gestor com site vinculado (o servidor só devolve os sites dele) */}
          <Route path="comissoes" element={S(<FinanceCommissions />)} />
        </Route>
        <Route path="admin">
          <Route path="contas" element={A(<Accounts />)} />
          <Route path="dominios" element={A(<AdminDomains />)} />
          <Route path="utms" element={A(<Utms />)} />
          <Route path="moedas" element={A(<Currency />)} />
          <Route path="usuarios" element={S(<RequireAdminOrGerente><UsersSquads /></RequireAdminOrGerente>)} />
          <Route path="integracoes/google-ads" element={A(<IntegrationGoogle />)} />
          <Route path="integracoes/meta-ads" element={A(<IntegrationMeta />)} />
          <Route path="integracoes/ad-manager" element={A(<IntegrationGam />)} />
          <Route path="integracoes/publeno" element={A(<IntegrationPubleno />)} />
          {/* 0.18.6 · Relatórios de todas as contas (só Admin/SuperAdmin) */}
          <Route path="relatorios/meta-ads" element={A(<AdminReports key="meta" platform="meta" />)} />
          <Route path="relatorios/google-ads" element={A(<AdminReports key="google-ads" platform="google-ads" />)} />
          <Route path="relatorios/ad-manager" element={A(<AdminReports key="gam" platform="gam" />)} />
          <Route path="registro" element={A(<ChangeLog />)} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
