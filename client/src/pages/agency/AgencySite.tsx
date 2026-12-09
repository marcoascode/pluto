import { Alert, Badge, Box, Button, Card, CardContent, Chip, CircularProgress, FormControlLabel, Grid, IconButton, InputAdornment, MenuItem, Snackbar, Stack, Switch, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import NetworkCheckRoundedIcon from '@mui/icons-material/NetworkCheckRounded';
import PauseRoundedIcon from '@mui/icons-material/PauseRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import { useState, type ReactNode } from 'react';
import { Link as RouterLink, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyActivity, useAgencyOptions, useAgencyRewarded, useAgencySite } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ConfirmDialog, ErrorBox, PageHead, PageSkeleton } from '@/components/ui/States';
import type { ArbCheckKey, ArbCheckResult, ArbCtaModel, ArbCtaStyle, ArbExtraPage, ArbRiskKind, ArbImageProvider, ArbNiche, ArbSite, ArbSiteInput } from '@/types/api';
import { AgencyActivity } from './AgencyActivity';
import { AgencyLpsTab } from './AgencyRewarded';
import { AgencyPushTab } from './AgencyPush';
import { CTA_COLORS, CTA_MODEL_LABEL, CtaPreview, isHex } from './ctaPreview';
import { errMsg, ItemIcon, LANG_LABEL, NICHE_LABEL, progress, StatusTag } from './shared';

/**
 * 0.18.26 · Agência Autônoma → cadastro de um site (/agencia/sites/:id).
 * Tudo o que a empresa providencia na Fase 0 fica aqui; o checklist ao lado mostra o que falta e o resultado dos testes.
 * Segredos (Application Password, token do System User, chaves do provedor de imagem e do Claude) nunca voltam do servidor:
 * o campo vazio mantém o valor salvo.
 * 0.18.56 · duas abas: "Atividade dos agentes" (o que os agentes fizeram e o que espera revisão) e "Configuração do site"
 * (cadastro, credenciais e checklist). A aba fica na URL (?aba=atividade|configuracao); sem ela, site em operação abre
 * na atividade e os demais na configuração.
 * 0.18.86 · aba "Web push" (?aba=push): Fluxo de boas-vindas e Opt-in personalizado para publicar à mão na Publeno.
 * 0.18.64 · aba "LPs e rewarded" (?aba=lps) entre as duas: LPs em teste de uma semana e os blocos rewarded de cada LP
 * (antes, a tela separada /agencia/sites/:id/rewarded, que agora redireciona para cá).
 */
type TabKey = 'atividade' | 'lps' | 'push' | 'configuracao';
const TABS: TabKey[] = ['atividade', 'lps', 'push', 'configuracao'];
type Form = {
  gamAccountId: string; niche: ArbNiche; languages: string[]; targetGeos: string; publenoConfirmed: boolean;
  wpUrl: string; wpUsername: string; wpAppPassword: string;
  metaBusinessId: string; metaSystemUserId: string; metaSystemUserName: string; metaToken: string;
  metaAdAccountId: string; metaPageId: string; metaPixelId: string; metaDomainVerified: boolean;
  googleAdsCustomerId: string; imageProvider: ArbImageProvider | ''; imageApiKey: string; anthropicApiKey: string; aiMonthlyCapUsd: string;
  operationStartDate: string; campaignStartTime: string; minRoiPct: string; testBudgetBrl: string; notes: string;
  extraPages: ArbExtraPage[]; ctaStyle: ArbCtaStyle;
};
const toForm = (s: ArbSite): Form => ({
  gamAccountId: s.gamAccountId ?? '', niche: s.niche, languages: s.languages, targetGeos: s.targetGeos.join(', '), publenoConfirmed: s.publenoConfirmed,
  wpUrl: s.wpUrl ?? '', wpUsername: s.wpUsername, wpAppPassword: '',
  metaBusinessId: s.metaBusinessId ?? '', metaSystemUserId: s.metaSystemUserId ?? '', metaSystemUserName: s.metaSystemUserName ?? '', metaToken: '',
  metaAdAccountId: s.metaAdAccountId ?? '', metaPageId: s.metaPageId ?? '', metaPixelId: s.metaPixelId ?? '', metaDomainVerified: s.metaDomainVerified,
  googleAdsCustomerId: s.googleAdsCustomerId ?? '', imageProvider: s.imageProvider ?? '', imageApiKey: '', anthropicApiKey: '', aiMonthlyCapUsd: s.aiMonthlyCapUsd == null ? '' : String(s.aiMonthlyCapUsd),
  operationStartDate: s.operationStartDate ?? '', campaignStartTime: s.campaignStartTime, minRoiPct: String(s.minRoiPct), testBudgetBrl: String(s.testBudgetBrl), notes: s.notes ?? '',
  extraPages: s.extraPages ?? [], ctaStyle: s.ctaStyle ?? { model: 'pulse', color: '#16a34a', fullWidth: true, middle: false },
});
const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const toBody = (f: Form): ArbSiteInput => ({
  gamAccountId: f.gamAccountId || null, niche: f.niche, languages: f.languages,
  targetGeos: f.targetGeos.split(/[\s,;]+/).map((g) => g.trim().toUpperCase()).filter(Boolean), publenoConfirmed: f.publenoConfirmed,
  wpUrl: f.wpUrl.trim() || null, wpUsername: f.wpUsername.trim() || 'pluto-agent', ...(f.wpAppPassword.trim() ? { wpAppPassword: f.wpAppPassword.trim() } : {}),
  metaBusinessId: f.metaBusinessId || null, metaSystemUserId: f.metaSystemUserId || null, metaSystemUserName: f.metaSystemUserName.trim() || null,
  ...(f.metaToken.trim() ? { metaToken: f.metaToken.trim() } : {}),
  metaAdAccountId: f.metaAdAccountId || null, metaPageId: f.metaPageId || null, metaPixelId: f.metaPixelId || null, metaDomainVerified: f.metaDomainVerified,
  googleAdsCustomerId: f.googleAdsCustomerId || null, imageProvider: f.imageProvider || null, ...(f.imageApiKey.trim() ? { imageApiKey: f.imageApiKey.trim() } : {}),
  ...(f.anthropicApiKey.trim() ? { anthropicApiKey: f.anthropicApiKey.trim() } : {}),
  aiMonthlyCapUsd: num(f.aiMonthlyCapUsd), operationStartDate: f.operationStartDate || null, campaignStartTime: f.campaignStartTime,
  minRoiPct: num(f.minRoiPct) ?? 5, testBudgetBrl: num(f.testBudgetBrl) ?? 50, notes: f.notes.trim() || null,
  extraPages: f.extraPages.filter((p) => p.url.trim() || p.label.trim()).map((p) => ({ label: p.label.trim(), url: p.url.trim(), keywords: p.keywords.trim(), general: p.general })),
  ctaStyle: { ...f.ctaStyle, color: isHex(f.ctaStyle.color) ? f.ctaStyle.color.toLowerCase() : '#16a34a' },
});

export default function AgencySite() {
  const { id = '' } = useParams();
  const { data, error, refetch } = useAgencySite(id);
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  return <SiteEditor key={`${data.id}-${data.updatedAt}`} site={data} />;
}

function SiteEditor({ site }: { site: ArbSite }) {
  const { isSuperAdmin } = useAuth();
  const ro = !isSuperAdmin;
  const navigate = useNavigate();
  const { data: opt } = useAgencyOptions();
  const [f, setF] = useState<Form>(() => toForm(site));
  const [toast, setToast] = useState('');
  const [del, setDel] = useState(false);
  const inv = [qk.agency];
  const save = useAdminMutation(agencyApi.updateSite, inv);
  const check = useAdminMutation(agencyApi.check, inv);
  const status = useAdminMutation(agencyApi.setStatus, inv);
  const remove = useAdminMutation(agencyApi.deleteSite, inv);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const dirty = JSON.stringify(f) !== JSON.stringify(toForm(site));
  const busy = save.isPending || check.isPending || status.isPending;

  const doSave = (then?: () => void) => save.mutate({ id: site.id, body: toBody(f) }, {
    onSuccess: () => { setToast('Cadastro salvo.'); then?.(); },
    onError: (e) => setToast(errMsg(e, 'Não foi possível salvar.')),
  });
  const doCheck = (only?: ArbCheckKey[]) => {
    const run = () => check.mutate({ id: site.id, only }, { onSuccess: () => setToast('Testes concluídos.'), onError: (e) => setToast(errMsg(e, 'Não foi possível testar.')) });
    if (dirty) doSave(run); else run();
  };
  const doStatus = (s: ArbSite['status']) => status.mutate({ id: site.id, status: s }, { onSuccess: () => setToast(s === 'active' ? 'Site em operação.' : s === 'paused' ? 'Site pausado.' : 'Site de volta à configuração.'), onError: (e) => setToast(errMsg(e, 'Não foi possível mudar a situação.')) });

  const p = progress(site.checklist);
  const tf = { size: 'small' as const, fullWidth: true, disabled: ro };
  const secretHelp = (has: boolean) => (has ? 'Salvo. Deixe em branco para manter; preencha para trocar.' : 'Ainda não informado.');
  const domainRevShare = opt?.domains.find((d) => d.id === site.domainId)?.revShare;
  const [params, setParams] = useSearchParams();
  const tab: TabKey = TABS.includes(params.get('aba') as TabKey) ? (params.get('aba') as TabKey) : site.status === 'active' ? 'atividade' : 'configuracao';
  const setTab = (t: TabKey) => setParams((x) => { const n = new URLSearchParams(x); n.set('aba', t); n.delete('bloco'); return n; }, { replace: true });
  const { data: activity } = useAgencyActivity(site.id);
  const toReview = activity?.tasks.filter((t) => t.status === 'review').length ?? 0;
  const { data: rewarded } = useAgencyRewarded(site.id);
  const toPubleno = rewarded?.blocks.filter((b) => b.status === 'review').length ?? 0;
  const isConfig = tab === 'configuracao';

  return (
    <>
      <PageHead crumb={<Box component={RouterLink} to="/agencia/sites" sx={{ color: 'inherit' }}>Sites da Agência</Box>} title={site.hostname}
        sub={<Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}><StatusTag status={site.status} /><span>{p.done} de {p.total} itens do checklist</span></Stack>}
        right={<>
          {isSuperAdmin && <>
          {isConfig && <Button variant="outlined" startIcon={check.isPending ? <CircularProgress size={16} /> : <NetworkCheckRoundedIcon />} disabled={busy} onClick={() => doCheck()}>Testar conexões</Button>}
          {site.status === 'active'
            ? <Button variant="outlined" color="warning" startIcon={<PauseRoundedIcon />} disabled={busy} onClick={() => doStatus('paused')}>Pausar</Button>
            : <Button variant="contained" color="success" startIcon={<PlayArrowRoundedIcon />} disabled={busy || !site.ready || dirty} onClick={() => doStatus('active')}
                title={!site.ready ? 'Complete o checklist para colocar o site em operação' : dirty ? 'Salve as alterações antes' : ''}>Colocar em operação</Button>}
          {(isConfig || dirty) && <Button variant="contained" disabled={!dirty || busy} onClick={() => doSave()}>{save.isPending ? 'Salvando…' : 'Salvar'}</Button>}
          </>}
        </>} />
      <RiskHolds site={site} canRelease={isSuperAdmin} />

      <Tabs value={tab} onChange={(_, v: TabKey) => setTab(v)} variant="scrollable" allowScrollButtonsMobile
        sx={{ mb: 1.75, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none' } }}>
        <Tab value="atividade" label={<Badge color="warning" badgeContent={toReview} sx={{ '& .MuiBadge-badge': { right: -14 } }}>Atividade dos agentes</Badge>} sx={{ pr: toReview ? 3.5 : undefined }} />
        <Tab value="lps" label={<Badge color="warning" badgeContent={toPubleno} sx={{ '& .MuiBadge-badge': { right: -14 } }}>LPs e rewarded</Badge>} sx={{ pr: toPubleno ? 3.5 : undefined }}
          title={toPubleno ? `${toPubleno} bloco(s) rewarded para configurar na Publeno` : undefined} />
        <Tab value="push" label="Web push" />
        <Tab value="configuracao" label={<Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}><span>Configuração do site</span>
          {p.done < p.total && <Chip size="small" label={`${p.done}/${p.total}`} color="warning" variant="outlined" sx={{ height: 20 }} />}{dirty && <Chip size="small" label="não salvo" color="warning" sx={{ height: 20 }} />}</Stack>} />
      </Tabs>

      {tab === 'atividade' && <AgencyActivity siteId={site.id} siteActive={site.status === 'active'} />}
      {tab === 'lps' && <AgencyLpsTab siteId={site.id} />}
      {tab === 'push' && <AgencyPushTab siteId={site.id} hostname={site.hostname} />}

      {isConfig && <Grid container spacing={1.75}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <Stack spacing={1.75}>
            <Section title="Site e monetização">
              <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Site" value={site.hostname} disabled /></Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField {...tf} select label="Rede GAM (Publeno)" value={f.gamAccountId} onChange={(e) => set('gamAccountId', e.target.value)}
                  helperText={domainRevShare != null ? `revShare da Publeno neste domínio: ${(domainRevShare * 100).toFixed(2).replace('.', ',')}%` : 'revShare: cadastre em Administração → Domínios'}>
                  <MenuItem value="">—</MenuItem>
                  {(opt?.gamAccounts ?? []).map((g) => <MenuItem key={g.id} value={g.id}>{g.name} ({g.externalId})</MenuItem>)}
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField {...tf} select label="Nicho" value={f.niche} onChange={(e) => set('niche', e.target.value as ArbNiche)}>
                  {Object.entries(NICHE_LABEL).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <Typography variant="caption" component="div" sx={{ mb: 0.5 }}>Idiomas do conteúdo</Typography>
                <Stack direction="row" spacing={0.75}>{Object.entries(LANG_LABEL).map(([k, v]) => {
                  const on = f.languages.includes(k);
                  return <Chip key={k} label={v} color={on ? 'primary' : 'default'} variant={on ? 'filled' : 'outlined'} disabled={ro}
                    onClick={() => set('languages', on ? (f.languages.length > 1 ? f.languages.filter((x) => x !== k) : f.languages) : [...f.languages, k])} />;
                })}</Stack>
              </Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="Países-alvo" value={f.targetGeos} onChange={(e) => set('targetGeos', e.target.value)} helperText="Códigos de 2 letras, ex.: US, CA, ES" /></Grid>
              <Grid size={12}>
                <FormControlLabel control={<Switch checked={f.publenoConfirmed} disabled={ro} onChange={(_, v) => set('publenoConfirmed', v)} />}
                  label="Scripts da Publeno ativos no GTM do site (key-values utm_*, rewarded com opção de recusa e CMP)" />
              </Grid>
            </Section>

            <Section title="WordPress" check={site.checks.wp} onTest={isSuperAdmin ? () => doCheck(['wp']) : undefined} busy={busy}>
              <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="URL do WordPress" placeholder={`https://${site.hostname}`} value={f.wpUrl} onChange={(e) => set('wpUrl', e.target.value)} helperText="Vazio = https:// + o domínio do site" /></Grid>
              <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Usuário" value={f.wpUsername} onChange={(e) => set('wpUsername', e.target.value)} helperText="Perfil Editor (ou Administrador)" /></Grid>
              <Grid size={12}><TextField {...tf} type="password" autoComplete="new-password" label="Application Password" value={f.wpAppPassword} onChange={(e) => set('wpAppPassword', e.target.value)}
                helperText={`${secretHelp(site.hasWpAppPassword)} Gere em Usuários → pluto-agent → Senhas de aplicativo.`} /></Grid>
            </Section>

            <Section title="Páginas de vagas (algo a mais)">
              <ExtraPages pages={f.extraPages} hostname={site.hostname} ro={ro} onChange={(v) => set('extraPages', v)} />
            </Section>

            <Section title="Botão do algo a mais">
              <CtaEditor value={f.ctaStyle} ro={ro} onChange={(v) => set('ctaStyle', v)} />
            </Section>

            <Section title="Meta — System User do BM" check={site.checks.meta} onTest={isSuperAdmin ? () => doCheck(['meta']) : undefined} busy={busy}>
              <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="ID do BM" value={f.metaBusinessId} onChange={(e) => set('metaBusinessId', e.target.value)} /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="ID do System User" value={f.metaSystemUserId} onChange={(e) => set('metaSystemUserId', e.target.value)} helperText="Preenchido no teste, se vazio" /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="Nome do System User" value={f.metaSystemUserName} onChange={(e) => set('metaSystemUserName', e.target.value)} /></Grid>
              <Grid size={12}><TextField {...tf} type="password" autoComplete="new-password" label="Token do System User" value={f.metaToken} onChange={(e) => set('metaToken', e.target.value)}
                helperText={`${secretHelp(site.hasMetaToken)} Permissões: ads_management, ads_read, business_management, pages_read_engagement e pages_show_list. Sem pages_manage_posts.`} /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="Conta de anúncio" value={f.metaAdAccountId} onChange={(e) => set('metaAdAccountId', e.target.value)} helperText="Com ou sem act_" /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="ID da Página" value={f.metaPageId} onChange={(e) => set('metaPageId', e.target.value)} /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="ID do pixel / conjunto de dados" value={f.metaPixelId} onChange={(e) => set('metaPixelId', e.target.value)} /></Grid>
              <Grid size={12}><FormControlLabel control={<Switch checked={f.metaDomainVerified} disabled={ro} onChange={(_, v) => set('metaDomainVerified', v)} />} label={`Domínio ${site.hostname} verificado no BM`} /></Grid>
              <MetaDetails c={site.checks.meta} />
            </Section>

            <Section title="Google Ads — Keyword Planner" check={site.checks.googleAds} onTest={isSuperAdmin ? () => doCheck(['googleAds']) : undefined} busy={busy}>
              <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Customer ID sob a MCC" placeholder="123-456-7890" value={f.googleAdsCustomerId} onChange={(e) => set('googleAdsCustomerId', e.target.value)}
                helperText="Usa o app e o developer token já conectados em Integrações → Google Ads" /></Grid>
              <KeywordSample c={site.checks.googleAds} />
            </Section>

            <Section title="IA e criativos" check={site.checks.image} onTest={isSuperAdmin ? () => doCheck(['image']) : undefined} busy={busy}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField {...tf} select label="Provedor de imagem" value={f.imageProvider} onChange={(e) => set('imageProvider', e.target.value as ArbImageProvider | '')}>
                  <MenuItem value="">—</MenuItem>
                  {(opt?.imageProviders ?? []).map((x) => <MenuItem key={x.key} value={x.key}>{x.label}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Teto mensal de IA" value={f.aiMonthlyCapUsd} onChange={(e) => set('aiMonthlyCapUsd', e.target.value)} inputMode="decimal"
                slotProps={{ input: { startAdornment: <InputAdornment position="start">US$</InputAdornment> } }} helperText="Texto (LLM) + imagens do site; ao atingir, a geração para" /></Grid>
              <Grid size={12}><TextField {...tf} type="password" autoComplete="new-password" label="Chave de API do provedor" value={f.imageApiKey} onChange={(e) => set('imageApiKey', e.target.value)} helperText={secretHelp(site.hasImageApiKey)} /></Grid>
            </Section>

            <Section title="Claude (API) — chave do site" check={site.checks.claude} onTest={isSuperAdmin ? () => doCheck(['claude']) : undefined} busy={busy}>
              <Grid size={12}><TextField {...tf} type="password" autoComplete="new-password" label="Chave da API do Claude" value={f.anthropicApiKey} onChange={(e) => set('anthropicApiKey', e.target.value)}
                helperText={`${secretHelp(site.hasAnthropicApiKey)}${site.anthropicKeyName ? ` Chave na Claude Console: "${site.anthropicKeyName}".` : ''}`} /></Grid>
              <Grid size={12}><Typography variant="caption" component="div">
                Uma chave <b>só para este site</b>, criada na Claude Console (API keys → Create key, com o nome do site). Os agentes do site usam esta chave, e é por ela que o custo
                aparece em <Box component={RouterLink} to="/agencia/despesas" sx={{ color: 'primary.main' }}>Despesas de API</Box>. O teste confere a chave e acha o ID dela na organização
                (precisa da Admin API key no servidor). Não use a chave principal do Pluto nem a de outro site.
              </Typography></Grid>
            </Section>

            <Section title="Operação">
              <Grid size={{ xs: 12, sm: 3 }}><TextField {...tf} type="date" label="Início da operação" value={f.operationStartDate} onChange={(e) => set('operationStartDate', e.target.value)} slotProps={{ inputLabel: { shrink: true } }} /></Grid>
              <Grid size={{ xs: 12, sm: 3 }}><TextField {...tf} type="time" label="Início das campanhas" value={f.campaignStartTime} onChange={(e) => set('campaignStartTime', e.target.value)} slotProps={{ inputLabel: { shrink: true } }} helperText="Fuso da conta; sem data de término" /></Grid>
              <Grid size={{ xs: 12, sm: 3 }}><TextField {...tf} label="ROI mínimo" value={f.minRoiPct} onChange={(e) => set('minRoiPct', e.target.value)} inputMode="decimal" slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }} helperText="Abaixo disso a campanha é encerrada" /></Grid>
              <Grid size={{ xs: 12, sm: 3 }}><TextField {...tf} label="Orçamento de teste" value={f.testBudgetBrl} onChange={(e) => set('testBudgetBrl', e.target.value)} inputMode="decimal" slotProps={{ input: { startAdornment: <InputAdornment position="start">R$</InputAdornment> } }} helperText="Por conjunto, por dia" /></Grid>
              <Grid size={12}><TextField {...tf} multiline minRows={2} label="Observações" value={f.notes} onChange={(e) => set('notes', e.target.value)} /></Grid>
              <Grid size={12}><Typography variant="caption">Otimização: primeiro o corte por custo (anúncio que gasta sem receber clique ou com CPC alto é pausado na hora); depois, abaixo do ROI mínimo, os criativos de maior custo são desativados um a um até sobrar um, e a campanha é encerrada quando o ROI médio continua abaixo do mínimo. Valores e estrutura das campanhas ajustáveis em Skills dos agentes.</Typography></Grid>
            </Section>

            {isSuperAdmin && <Box><Button color="error" startIcon={<DeleteOutlineRoundedIcon />} onClick={() => setDel(true)}>Remover site da Agência</Button></Box>}
          </Stack>
        </Grid>

        <Grid size={{ xs: 12, lg: 4 }}>
          <Card sx={{ position: { lg: 'sticky' }, top: { lg: 16 } }}><CardContent>
            <Typography variant="h3" sx={{ mb: 0.5 }}>Checklist da Fase 0</Typography>
            <Typography variant="caption" component="div" sx={{ mb: 1.5 }}>{site.ready ? 'Tudo pronto: o site pode entrar em operação.' : 'O site entra em operação quando todos os itens estiverem ok.'}</Typography>
            <Stack spacing={1.25}>{site.checklist.map((i) => (
              <Stack key={i.key} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                <Box sx={{ pt: 0.25 }}><ItemIcon status={i.status} /></Box>
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{i.label}</Typography>
                  <Typography variant="caption" component="div" color={i.status === 'error' ? 'error.main' : 'text.secondary'} sx={{ overflowWrap: 'anywhere' }}>{i.message}</Typography>
                </Box>
              </Stack>
            ))}</Stack>
            {dirty && <Alert severity="warning" variant="outlined" sx={{ mt: 2 }}>Há alterações não salvas. "Testar conexões" salva antes de testar.</Alert>}
          </CardContent></Card>
        </Grid>
      </Grid>}

      <ConfirmDialog open={del} title={`Remover ${site.hostname} da Agência?`} busy={remove.isPending} confirmLabel="Remover"
        onConfirm={() => remove.mutate(site.id, { onSuccess: () => navigate('/agencia/sites'), onError: (e) => setToast(errMsg(e, 'Não foi possível remover.')) })} onClose={() => setDel(false)}>
        O cadastro e as credenciais salvas para a Agência são apagados. O domínio continua no Pluto.
      </ConfirmDialog>
      <Snackbar open={!!toast} autoHideDuration={4000} onClose={() => setToast('')} message={toast} />
    </>
  );
}

/** 0.18.51 · páginas do site que o Estrategista usa como "algo a mais" das LPs (a da área do tema, ou a geral). */
function ExtraPages({ pages, hostname, ro, onChange }: { pages: ArbExtraPage[]; hostname: string; ro: boolean; onChange: (v: ArbExtraPage[]) => void }) {
  const upd = (i: number, patch: Partial<ArbExtraPage>) => onChange(pages.map((p, j) => (j === i ? { ...p, ...patch } : patch.general ? { ...p, general: false } : p)));
  return <>
    <Grid size={12}><Typography variant="caption" component="div">
      O Estrategista leva o visitante da LP para a página da área que combina com o tema (pelas palavras-chave). Quando nenhuma área combina, usa a
      página marcada como <b>geral</b>. Sem páginas aqui, ele escolhe entre as categorias do WordPress. Só páginas de {hostname}.
    </Typography></Grid>
    {pages.map((p, i) => (
      <Grid key={i} size={12}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ alignItems: { md: 'center' } }}>
          <TextField size="small" disabled={ro} label="Área" value={p.label} onChange={(e) => upd(i, { label: e.target.value })} sx={{ minWidth: { md: 180 } }} />
          <TextField size="small" disabled={ro} label="URL" value={p.url} placeholder={`https://${hostname}/...`} onChange={(e) => upd(i, { url: e.target.value })} sx={{ flex: 1.3 }} />
          <TextField size="small" disabled={ro} label="Palavras-chave" value={p.keywords} placeholder={p.general ? 'opcional' : 'ex.: caregiver, CNA, home health aide'}
            onChange={(e) => upd(i, { keywords: e.target.value })} sx={{ flex: 1 }} />
          <Stack direction="row" sx={{ alignItems: 'center', flexShrink: 0 }}>
            <FormControlLabel sx={{ mr: 0.5 }} control={<Switch size="small" checked={p.general} disabled={ro} onChange={(_, v) => upd(i, { general: v })} />} label="Geral" />
            {!ro && <IconButton size="small" aria-label="Remover página" onClick={() => onChange(pages.filter((_, j) => j !== i))}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>}
          </Stack>
        </Stack>
      </Grid>
    ))}
    {!ro && <Grid size={12}><Button size="small" startIcon={<AddRoundedIcon />} onClick={() => onChange([...pages, { label: '', url: '', keywords: '', general: false }])}>Adicionar página</Button></Grid>}
  </>;
}

/** 0.18.52 · modelo e cor do botão que o Pluto põe no fim das LPs novas (e reescritas), com prévia. */
function CtaEditor({ value: v, ro, onChange }: { value: ArbCtaStyle; ro: boolean; onChange: (v: ArbCtaStyle) => void }) {
  const set = (patch: Partial<ArbCtaStyle>) => onChange({ ...v, ...patch });
  const isLink = v.model === 'link';
  return <>
    <Grid size={12}><Typography variant="caption" component="div">
      O Pluto põe este botão no fim de cada LP nova (e das reescritas), levando para a página de vagas escolhida pelo Estrategista. O texto do botão
      é o do "algo a mais" da LP. LPs já publicadas não mudam.
    </Typography></Grid>
    <Grid size={{ xs: 12, sm: 6 }}>
      <TextField size="small" fullWidth select disabled={ro} label="Modelo" value={v.model} onChange={(e) => set({ model: e.target.value as ArbCtaModel })}>
        {Object.entries(CTA_MODEL_LABEL).map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
      </TextField>
    </Grid>
    <Grid size={{ xs: 12, sm: 6 }}>
      <TextField size="small" fullWidth disabled={ro || isLink} label="Cor" value={v.color} onChange={(e) => set({ color: e.target.value.trim() })}
        error={!isHex(v.color)} helperText={isHex(v.color) ? 'Escolha abaixo ou digite #RRGGBB' : 'Use o formato #RRGGBB'}
        slotProps={{ input: { startAdornment: <InputAdornment position="start"><Box sx={{ width: 18, height: 18, borderRadius: 0.5, bgcolor: isHex(v.color) ? v.color : 'transparent', border: '1px solid', borderColor: 'divider' }} /></InputAdornment> } }} />
    </Grid>
    {!isLink && <Grid size={12}><Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1 }}>
      {CTA_COLORS.map((c) => {
        const on = v.color.toLowerCase() === c.hex;
        return <Chip key={c.hex} label={c.label} disabled={ro} variant={on ? 'filled' : 'outlined'} color={on ? 'primary' : 'default'} onClick={() => set({ color: c.hex })}
          icon={<Box component="span" sx={{ width: 14, height: 14, borderRadius: '50%', bgcolor: c.hex, border: '1px solid rgba(255,255,255,.4)', ml: '6px !important' }} />} />;
      })}
    </Stack></Grid>}
    {!isLink && <Grid size={12}><Stack direction={{ xs: 'column', sm: 'row' }} sx={{ gap: { sm: 3 } }}>
      <FormControlLabel control={<Switch checked={v.fullWidth} disabled={ro} onChange={(_, x) => set({ fullWidth: x })} />} label="Largura total do texto" />
      <FormControlLabel control={<Switch checked={v.middle} disabled={ro} onChange={(_, x) => set({ middle: x })} />} label="Repetir no meio da LP" />
    </Stack></Grid>}
    <Grid size={12}>
      <Typography variant="caption" component="div" sx={{ mb: 0.75 }}>Prévia</Typography>
      <CtaPreview style={v} label="Browse healthcare job openings" />
    </Grid>
  </>;
}

function Section({ title, check, onTest, busy, children }: { title: string; check?: ArbCheckResult | null; onTest?: () => void; busy?: boolean; children: ReactNode }) {
  return (
    <Card><CardContent>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1.5 }}>
        <Typography variant="h3">{title}</Typography>
        {onTest && <Button size="small" disabled={busy} onClick={onTest}>Testar</Button>}
      </Stack>
      {check && <Alert severity={check.ok ? (check.details?.untested ? 'info' : 'success') : 'error'} variant="outlined" sx={{ mb: 1.75 }}>
        {check.message} <Typography variant="caption" component="span">· testado {relTime(check.at)}</Typography>
      </Alert>}
      <Grid container spacing={1.75}>{children}</Grid>
    </CardContent></Card>
  );
}

function MetaDetails({ c }: { c?: ArbCheckResult | null }) {
  const a = c?.details?.adAccount as { name: string | null; currency: string | null; timezone: string | null } | undefined;
  const pg = c?.details?.page as { name: string | null } | undefined;
  const px = c?.details?.pixel as { name: string | null; lastFiredAt: string | null } | undefined;
  if (!a && !pg && !px) return null;
  return (
    <Grid size={12}><Typography variant="caption" component="div">
      {a && <>Conta: <b>{a.name}</b> · {a.currency} · {a.timezone}. </>}
      {pg && <>Página: <b>{pg.name}</b>. </>}
      {px && <>Pixel: <b>{px.name}</b>{px.lastFiredAt ? ` · último evento ${relTime(px.lastFiredAt)}` : ' · sem eventos recebidos'}.</>}
    </Typography></Grid>
  );
}

function KeywordSample({ c }: { c?: ArbCheckResult | null }) {
  const sample = c?.details?.sample as { keyword: string; searches: number | null; bidLow: number | null; bidHigh: number | null }[] | undefined;
  const cur = (c?.details?.customer as { currency?: string } | undefined)?.currency ?? '';
  if (!sample?.length) return null;
  return (
    <Grid size={12}>
      <Typography variant="caption" component="div" sx={{ mb: 0.5 }}>Amostra do Keyword Planner ("{String(c?.details?.seed)}", {String(c?.details?.geo)}), maiores lances de topo de página:</Typography>
      <Table size="small">
        <TableHead><TableRow><TableCell>Palavra-chave</TableCell><TableCell align="right">Buscas/mês</TableCell><TableCell align="right">Lance topo (mín.–máx.) {cur}</TableCell></TableRow></TableHead>
        <TableBody>{sample.map((k) => (
          <TableRow key={k.keyword}><TableCell>{k.keyword}</TableCell><TableCell align="right">{k.searches?.toLocaleString('pt-BR') ?? '—'}</TableCell>
            <TableCell align="right">{k.bidLow != null || k.bidHigh != null ? `${k.bidLow?.toFixed(2) ?? '—'} – ${k.bidHigh?.toFixed(2) ?? '—'}` : '—'}</TableCell></TableRow>
        ))}</TableBody>
      </Table>
    </Grid>
  );
}

/** 0.18.44 · Travas do Guardião de risco: sem teste novo, publicação nem escala enquanto houver alguma. */
const HOLD_LABEL: Record<ArbRiskKind, string> = { account: 'Conta de anúncio', spend: 'Teto de gasto', gam: 'Sinal do GAM' };
function RiskHolds({ site, canRelease }: { site: ArbSite; canRelease: boolean }) {
  const release = useAdminMutation(agencyApi.releaseRisk, [qk.agencySite(site.id), qk.agencyActivity(site.id)]);
  const holds = (Object.entries(site.riskHolds ?? {}) as [ArbRiskKind, { reason: string; at: string; until?: string }][]).filter(([, v]) => v);
  if (!holds.length) return null;
  return (
    <Alert severity="error" variant="outlined" sx={{ mb: 2 }}>
      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>Site travado pelo Guardião de risco: nenhum teste novo, publicação ou escala. Os cortes do Otimizador continuam.</Typography>
      {holds.map(([k, v]) => (
        <Stack key={k} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
          <Typography variant="body2"><b>{HOLD_LABEL[k]}</b>: {v.reason}{v.until ? ` (até virar o dia ${v.until.split('-').reverse().join('/')})` : ''}</Typography>
          {canRelease && <Button size="small" color="inherit" disabled={release.isPending} onClick={() => release.mutate({ siteId: site.id, kind: k })}>
            {k === 'gam' ? 'Conferi, liberar' : 'Liberar agora'}</Button>}
        </Stack>
      ))}
      {holds.some(([k]) => k === 'account') && <Typography variant="caption" component="div">A trava da conta volta na próxima conferência se a conta continuar restrita.</Typography>}
    </Alert>
  );
}
