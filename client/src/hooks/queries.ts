/** Todos os hooks de dados. Cada tela usa só estes, nunca fetch direto. */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { agencyApi, cashflowApi, metaCampaignsApi, meApi, searchApi, adminApi, companiesApi, attributionApi, campaignsApi, dashboardApi, domainsApi, financeApi, fxApi, gamApi, integrationsApi, placementsApi, publenoApi, reportsApi, urlsApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { useFilters } from '@/context/FiltersContext';
import type { Platform, PlacementQuery, Provider } from '@/types/api';

const opts = { placeholderData: keepPreviousData, staleTime: 60_000 } as const;

/** Domínios do usuário, já filtrados pela Empresa escolhida no topo. */
export function useMyDomains() { const { company } = useFilters(); return useQuery({ queryKey: qk.myDomains(company), queryFn: () => meApi.domains(company || undefined), staleTime: 5 * 60_000 }); }
export function useMyCompanies() { return useQuery({ queryKey: qk.myCompanies, queryFn: meApi.companies, staleTime: 5 * 60_000 }); }
export function useCompanyOverview(id: string) { const { query } = useFilters(); return useQuery({ queryKey: qk.companyOverview(id, query), queryFn: () => companiesApi.overview(id, query), ...opts }); }
export function useAdminCompanies() { return useQuery({ queryKey: qk.adminCompanies, queryFn: adminApi.companies }); }
export function useFxDiscount() { return useQuery({ queryKey: qk.fxDiscount, queryFn: adminApi.fxDiscount }); }
export function useSearch(q: string) { return useQuery({ queryKey: qk.search(q), queryFn: () => searchApi.search(q), enabled: q.trim().length >= 2, staleTime: 30_000 }); }
export function useDashboard() { const { query } = useFilters(); return useQuery({ queryKey: qk.dashboard(query), queryFn: () => dashboardApi.get(query), ...opts }); }
export function useDomainsSummary() { const { query } = useFilters(); return useQuery({ queryKey: qk.domains(query), queryFn: () => domainsApi.summary(query), ...opts }); }
export function useDomain(domain: string) { const { query } = useFilters(); const q = { ...query, domain: undefined }; return useQuery({ queryKey: qk.domain(domain, q), queryFn: () => domainsApi.detail(domain, q), ...opts }); }
export function useCampaigns(platform: Platform, extra: { accountId?: string; includePaused?: boolean }) {
  const { query } = useFilters();
  return useQuery({ queryKey: qk.campaigns(platform, query, extra), queryFn: () => campaignsApi.list({ ...query, platform, ...extra }), ...opts });
}
export function useCampaignChildren(platform: Platform, id: string, enabled: boolean) {
  const { query } = useFilters(); const q = { ...query, domain: undefined };
  return useQuery({ queryKey: qk.children(platform, id, q), queryFn: () => campaignsApi.children(platform, id, q), enabled, ...opts });
}
export function useCampaignCountries(platform: Platform, id: string | null) {
  const { query } = useFilters(); const q = { ...query, domain: undefined };
  return useQuery({ queryKey: qk.countries(platform, id ?? '', q), queryFn: () => campaignsApi.countries(platform, id!, q), enabled: !!id });
}
/** Placements: o domínio vem do filtro da própria tela (não do topo). sel = pesquisa aplicada; null = ainda não pesquisou. */
export interface PlacementSel { domain: string; accounts: string[]; campaigns: string[] }
function usePlacementQuery(sel: PlacementSel | null): PlacementQuery | null {
  const { from, to, company } = useFilters();
  return sel ? { from, to, company: company || undefined, domain: sel.domain, accounts: sel.accounts.join(',') || undefined, campaigns: sel.campaigns.join(',') || undefined } : null;
}
/** 0.18.24: com o período do topo — as campanhas vêm da maior para a menor despesa nele. */
export function usePlacementFilters(domain: string) {
  const { from, to } = useFilters();
  return useQuery({ queryKey: [...qk.placementFilters(domain), from, to], queryFn: () => placementsApi.filters(domain, { from, to }), enabled: !!domain, staleTime: 5 * 60_000 });
}
export function usePlacements(sel: PlacementSel | null) {
  const q = usePlacementQuery(sel);
  return useQuery({ queryKey: qk.placements(q!), queryFn: () => placementsApi.list(q!), enabled: !!q, ...opts });
}
/** 0.18.21: exclusões/segmentações ao vivo no Google Ads (só para quem pode editar). */
export function usePlacementCriteria(sel: PlacementSel | null, enabled: boolean) {
  const q = usePlacementQuery(sel);
  return useQuery({ queryKey: ['placementCriteria', q], queryFn: () => placementsApi.criteria(q!), enabled: !!q && enabled, staleTime: 60_000, retry: false });
}
export { usePlacementQuery };
export function usePlacementCampaigns(sel: PlacementSel | null, placement: string | null, level: 'root' | 'host') {
  const q = usePlacementQuery(sel);
  return useQuery({ queryKey: qk.placementCampaigns(q!, placement ?? '', level), queryFn: () => placementsApi.campaigns({ ...q!, placement: placement!, level }), enabled: !!q && !!placement });
}
export function useUrls(domain: string, origin = '') { const { query } = useFilters(); const q = { ...query, domain: domain || undefined, origin: origin || undefined }; return useQuery({ queryKey: qk.urls(q), queryFn: () => urlsApi.list(q), ...opts }); }
export function useGam() { const { query } = useFilters(); return useQuery({ queryKey: qk.gam(query), queryFn: () => gamApi.summary(query), ...opts }); }
/** Relatórios usam só o Domínio do topo (o mês é escolhido na própria tela). */
function useReportQuery() { const { domain, company } = useFilters(); return { domain: domain || undefined, company: company || undefined }; }
export function useDailyReport(month: string) { const q = useReportQuery(); return useQuery({ queryKey: qk.reportDaily(month, q), queryFn: () => reportsApi.daily({ ...q, month }), ...opts }); }
export function useMonthlyReport(months: number) { const q = useReportQuery(); return useQuery({ queryKey: qk.reportMonthly(months, q), queryFn: () => reportsApi.monthly({ ...q, months }), ...opts }); }
export function useHealth() { const { query } = useFilters(); return useQuery({ queryKey: qk.health(query), queryFn: () => attributionApi.health(query), ...opts }); }
export function useUtmTemplates() { return useQuery({ queryKey: qk.utmTemplates, queryFn: attributionApi.templates, staleTime: Infinity }); }
export function useUtmDebug() { return useMutation({ mutationFn: attributionApi.debug }); }
export function useFx() { return useQuery({ queryKey: qk.fx, queryFn: fxApi.latest, staleTime: 10 * 60_000 }); }
export function useFxHistory() { return useQuery({ queryKey: qk.fxHistory, queryFn: () => fxApi.history(10) }); }

/* ---- admin ---- */
export function useIntegrations() { return useQuery({ queryKey: qk.integrations, queryFn: integrationsApi.status }); }
export function useAdminDomains(enabled = true) { return useQuery({ queryKey: qk.adminDomains, queryFn: adminApi.domains, enabled }); }
export function useMetaTagAudit(days = 7) { return useQuery({ queryKey: qk.metaTagAudit(days), queryFn: () => adminApi.metaTagAudit(days) }); }
export function useUnmappedCampaigns(p: Platform = 'meta', enabled = true) { return useQuery({ queryKey: qk.unmapped(p), queryFn: () => adminApi.unmappedCampaigns(p), enabled }); }
/** Define o domínio de uma campanha. Atualiza tudo que mostra custo por domínio/campanha. */
export function useSetCampaignDomain() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: adminApi.setCampaignDomain,
    onSuccess: () => ['unmapped', 'campaigns', 'dashboard', 'domains', 'domain', 'children', 'reportDaily', 'reportMonthly', 'integrations', 'accounts', 'companyOverview']
      .forEach((k) => qc.invalidateQueries({ queryKey: [k] })),
  });
}
export function useSquads() { return useQuery({ queryKey: qk.squads, queryFn: adminApi.squads }); }
export function useUsers() { return useQuery({ queryKey: qk.users, queryFn: adminApi.users }); }
export function usePermissions() { return useQuery({ queryKey: qk.permissions, queryFn: adminApi.permissions }); }
export function useIntegrationAccounts(p: Provider) { return useQuery({ queryKey: qk.accounts(p), queryFn: () => integrationsApi.accounts(p) }); }
export function usePublenoStatus() { return useQuery({ queryKey: qk.publeno, queryFn: publenoApi.status }); }
export function usePublenoPushes() { return useQuery({ queryKey: qk.publenoPushes, queryFn: publenoApi.pushes }); }
export function useSyncSettings() { return useQuery({ queryKey: qk.syncSettings, queryFn: integrationsApi.syncSettings }); }
export function useAdminMutation<A, R>(fn: (a: A) => Promise<R>, invalidate: readonly (readonly unknown[])[]) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => invalidate.forEach((k) => qc.invalidateQueries({ queryKey: k as unknown[] })) });
}

/* ---- Finance ---- */
/** Finance (caixa, custos, comissões) é sempre em R$ (0.18.6: sem seletor de moeda no topo). */
export const FINANCE_CURRENCY = 'BRL' as const;
export function useFinanceOverview(from: string, to: string) {
  const { company } = useFilters();
  const q = { company: company || undefined, from, to, currency: FINANCE_CURRENCY };
  return useQuery({ queryKey: qk.finance(q), queryFn: () => financeApi.overview(q), ...opts });
}
export function useFinanceCosts(month: string) {
  const { company } = useFilters();
  const q = { company: company || undefined, month, currency: FINANCE_CURRENCY };
  return useQuery({ queryKey: qk.financeCosts(q), queryFn: () => financeApi.costs(q), ...opts });
}
/** Salvar/excluir custo ou lançamento de caixa atualiza as duas telas do Finance. */
export function useFinanceMutation<A, R>(fn: (a: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => { qc.invalidateQueries({ queryKey: ['finance'] }); qc.invalidateQueries({ queryKey: ['financeCosts'] }); } });
}

/* ---- 0.18 · campanhas Meta automatizadas ---- */
export function useMetaProfiles() { return useQuery({ queryKey: qk.metaProfiles, queryFn: metaCampaignsApi.profiles }); }
export function useMetaAdAccounts(profileId: string) { return useQuery({ queryKey: qk.metaAdAccounts(profileId), queryFn: () => metaCampaignsApi.adAccounts(profileId), enabled: !!profileId, staleTime: 60_000, retry: false }); }
export function useMetaPages(profileId: string) { return useQuery({ queryKey: qk.metaPages(profileId), queryFn: () => metaCampaignsApi.pages(profileId), enabled: !!profileId, staleTime: 60_000, retry: false }); }
/** Pixels/Datasets sincronizados do Perfil utilizáveis na conta (BMs + pixels da conta), sem os indisponíveis. */
export function useMetaDatasets(profileId: string, adAccountId: string) {
  return useQuery({
    queryKey: qk.metaDatasets(profileId, adAccountId), enabled: !!profileId && !!adAccountId, staleTime: 60_000, retry: false,
    queryFn: async () => ({ datasets: (await metaCampaignsApi.datasets(profileId, adAccountId)).datasets.filter((d) => !d.unavailable) }),
  });
}
export function useMetaConversionEvents(profileId: string, adAccountId: string, datasetId: string) {
  return useQuery({ queryKey: qk.metaConversionEvents(profileId, adAccountId, datasetId), queryFn: () => metaCampaignsApi.conversionEvents(profileId, adAccountId, datasetId), enabled: !!profileId && !!adAccountId && !!datasetId, staleTime: 5 * 60_000, retry: false });
}
export function useMetaDrafts() { return useQuery({ queryKey: qk.metaDrafts, queryFn: metaCampaignsApi.drafts }); }
export function useMetaSuggestion(site: string, enabled: boolean) { return useQuery({ queryKey: qk.metaSuggestion(site), queryFn: () => metaCampaignsApi.suggestion(site), enabled: enabled && !!site, staleTime: 5 * 60_000, retry: false }); }
export function useMetaTrackedUrl(site: string, url: string) { return useQuery({ queryKey: qk.metaTrackedUrl(site, url), queryFn: () => metaCampaignsApi.trackedUrl(site, url), enabled: !!site && /^https:\/\/\S+\.\S+/i.test(url), staleTime: 60_000, retry: false }); }

/* ----- 0.18.15 · Fluxo de caixa ----- */
export function useCashflowCards() { return useQuery({ queryKey: qk.cashflowCards, queryFn: cashflowApi.cards, staleTime: 60_000 }); }
export function useCashflowEntries(month: string, card: string) { return useQuery({ queryKey: qk.cashflowEntries(month, card), queryFn: () => cashflowApi.entries(month, card || undefined), ...opts }); }
export function useCashflowMonths(to: string) { return useQuery({ queryKey: qk.cashflowMonths(to), queryFn: () => cashflowApi.months(to, 12), ...opts }); }
export function useCashflowStatements() { return useQuery({ queryKey: qk.cashflowStatements, queryFn: cashflowApi.statements, staleTime: 30_000 }); }
export function useCashflowStatement(id: string | null) { return useQuery({ queryKey: qk.cashflowStatement(id ?? ''), queryFn: () => cashflowApi.statement(id!), enabled: !!id, staleTime: 0 }); }
export function useCashflowOrigins(month: string, card: string) { return useQuery({ queryKey: qk.cashflowOrigins(month, card), queryFn: () => cashflowApi.origins(month, card || undefined), ...opts }); }
export function useCashflowRules() { return useQuery({ queryKey: qk.cashflowRules, queryFn: cashflowApi.rules, staleTime: 30_000 }); }

/* ----- 0.18.26 · Agência Autônoma ----- */
export function useAgencyOptions() { return useQuery({ queryKey: qk.agencyOptions, queryFn: agencyApi.options, staleTime: 60_000 }); }
export function useAgencySites() { return useQuery({ queryKey: qk.agencySites, queryFn: agencyApi.sites, staleTime: 30_000 }); }
export function useAgencySite(id: string | null) { return useQuery({ queryKey: qk.agencySite(id ?? ''), queryFn: () => agencyApi.site(id!), enabled: !!id, staleTime: 0 }); }
export function useAgencyCosts(from: string, to: string) { return useQuery({ queryKey: qk.agencyCosts(from, to), queryFn: () => agencyApi.costs({ from, to }), staleTime: 60_000 }); }
export function useAgencyCostCalls(p: { siteId?: string; from: string; to: string; limit: number; offset: number }) { return useQuery({ queryKey: qk.agencyCostCalls(p), queryFn: () => agencyApi.costCalls(p), staleTime: 30_000, placeholderData: keepPreviousData }); }
export function useAgencySkills() { return useQuery({ queryKey: qk.agencySkills, queryFn: agencyApi.skills, staleTime: 60_000 }); }
/** 0.18.96 · Site do zero; o projeto se atualiza a cada 10 s enquanto a escolha do nicho roda */
export function useAgencyNewSites() { return useQuery({ queryKey: qk.agencyNewSites, queryFn: agencyApi.newSites, staleTime: 0 }); }
export function useAgencyNewSite(id: string) {
  return useQuery({ queryKey: qk.agencyNewSite(id), queryFn: () => agencyApi.newSite(id), enabled: !!id, staleTime: 0,
    refetchInterval: (q) => (q.state.data?.status === 'niche_research' ? 10_000 : false) });
}
export function useAgencyPush(siteId: string) { return useQuery({ queryKey: qk.agencyPush(siteId), queryFn: () => agencyApi.pushAssets(siteId), enabled: !!siteId, staleTime: 0 }); }
export function useAgencyRewarded(siteId: string) { return useQuery({ queryKey: qk.agencyRewarded(siteId), queryFn: () => agencyApi.rewarded(siteId), enabled: !!siteId, staleTime: 0 }); }
export function useAgencyRewardedTests() { return useQuery({ queryKey: qk.agencyRewardedTests, queryFn: agencyApi.rewardedTests, staleTime: 0 }); }
/** 0.18.39 · Atividade dos agentes: atualiza a cada minuto (o Orquestrador roda a cada 15 min, o Otimizador a cada hora). */
export function useAgencyNotifications(unread: boolean, enabled = true) { return useQuery({ queryKey: qk.agencyNotifications(unread), queryFn: () => agencyApi.notifications(unread), enabled, staleTime: 0, refetchInterval: 60_000 }); }
export function useAgencyActivity(siteId: string) { return useQuery({ queryKey: qk.agencyActivity(siteId), queryFn: () => agencyApi.activity(siteId), enabled: !!siteId, staleTime: 0, refetchInterval: 60_000 }); }
export function useAgencySkillVersions(key: string | null, sid: string | null) { return useQuery({ queryKey: qk.agencySkillVersions(`${key ?? ''}:${sid ?? ''}`), queryFn: () => agencyApi.skillVersions(key!, sid!), enabled: !!key && !!sid, staleTime: 0 }); }
/** 0.18.88 · ciclos de LP (estratégia "4 LPs a cada 12 dias" do Orquestrador) */
export function useAgencyLpCycles(enabled: boolean) { return useQuery({ queryKey: qk.agencyLpCycles, queryFn: agencyApi.lpCycles, enabled, staleTime: 0 }); }
