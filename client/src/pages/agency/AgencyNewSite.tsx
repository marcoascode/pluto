import {
  Alert, Autocomplete, Box, Button, Card, CardContent, Chip, FormControlLabel, Grid, IconButton, InputAdornment, MenuItem, Snackbar, Stack, Switch,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import RestartAltRoundedIcon from '@mui/icons-material/RestartAltRounded';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyNewSite, useAgencyNewSites, useAgencySites } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ConfirmDialog, ErrorBox, PageHead, PageSkeleton, Tag } from '@/components/ui/States';
import type { ArbBlockLimits, ArbCriterion, ArbNewSite, ArbNewSiteInput, ArbNewSiteOptions, ArbNicheCandidate } from '@/types/api';
import { NEW_SITE_STATUS } from './AgencyNewSites';
import { errMsg } from './shared';

/**
 * 0.18.96 · Agência Autônoma → projeto de site do zero (/agencia/site-do-zero/:id).
 * O formulário responde às decisões em aberto do plano; com tudo preenchido, o SuperAdmin roda a Etapa 1 (escolha do nicho)
 * e escolhe um nicho do relatório. Os nichos fora de questão e a revisão do disclaimer pelo agente são fixos.
 */
interface Draft {
  name: string; countries: string[]; languages: string[]; pilotDomain: string; validationDomain: string; credSiteId: string;
  validationDailyBrl: string; validationTotalBrl: string; pilotDailyBrl: string; pilotTotalBrl: string;
  blockLimits: ArbBlockLimits; criteria: ArbCriterion[]; extraExcluded: string[];
}
const s = (v: number | null) => (v == null ? '' : String(v));
const toDraft = (p: ArbNewSite): Draft => ({
  name: p.name, countries: p.countries, languages: p.languages, pilotDomain: p.pilotDomain ?? '', validationDomain: p.validationDomain ?? '', credSiteId: p.credSiteId ?? '',
  validationDailyBrl: s(p.validationDailyBrl), validationTotalBrl: s(p.validationTotalBrl), pilotDailyBrl: s(p.pilotDailyBrl), pilotTotalBrl: s(p.pilotTotalBrl),
  blockLimits: p.blockLimits, criteria: p.criteria, extraExcluded: p.extraExcluded,
});
const money = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
const toBody = (d: Draft): ArbNewSiteInput => ({
  name: d.name, countries: d.countries, languages: d.languages, pilotDomain: d.pilotDomain.trim() || null, validationDomain: d.validationDomain.trim() || null,
  credSiteId: d.credSiteId || null, validationDailyBrl: money(d.validationDailyBrl), validationTotalBrl: money(d.validationTotalBrl),
  pilotDailyBrl: money(d.pilotDailyBrl), pilotTotalBrl: money(d.pilotTotalBrl), blockLimits: d.blockLimits, criteria: d.criteria, extraExcluded: d.extraExcluded,
});
const MILESTONES = ['Fim da validação do nicho', 'Semana 2 do site', 'Semana 4 do site', 'Semana 6 do site'];

export default function AgencyNewSite() {
  const { id = '' } = useParams();
  const { data, error, refetch } = useAgencyNewSite(id);
  const list = useAgencyNewSites();
  const sites = useAgencySites();
  const { isSuperAdmin } = useAuth();
  const navigate = useNavigate();
  const [d, setD] = useState<Draft | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [del, setDel] = useState(false);
  const inv = [qk.agencyNewSites, qk.agencyNewSite(id)];
  const save = useAdminMutation(agencyApi.updateNewSite, inv);
  const start = useAdminMutation(agencyApi.startNicheResearch, inv);
  const choose = useAdminMutation(agencyApi.chooseNiche, inv);
  const remove = useAdminMutation(agencyApi.deleteNewSite, [qk.agencyNewSites]);

  const loadedAt = data?.updatedAt;
  useEffect(() => { if (data) setD(toDraft(data)); }, [loadedAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = useMemo(() => !!data && !!d && JSON.stringify(toBody(d)) !== JSON.stringify(toBody(toDraft(data))), [data, d]);

  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data || !d || !list.data) return <PageSkeleton />;
  const opt = list.data.options;
  const busy = data.status === 'niche_research';
  const ro = !isSuperAdmin || busy;
  const patch = (p: Partial<Draft>) => setD({ ...d, ...p });
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => patch({ [k]: v } as Partial<Draft>);
  const st = NEW_SITE_STATUS[data.status];
  const candidates = Array.isArray(data.candidates) ? data.candidates : [];

  const doSave = (then?: () => void) => save.mutate({ id, body: toBody(d) }, { onSuccess: () => { setToast('Projeto salvo.'); then?.(); } });
  const run = () => start.mutate(id, { onSuccess: () => setToast('Escolha do nicho iniciada. Leva alguns minutos; a tela se atualiza sozinha.') });

  return (
    <>
      <PageHead crumb={<RouterLink to="/agencia/site-do-zero">Site do zero</RouterLink>} title={data.name}
        sub={<>Criado por {data.createdByName ?? '—'} · atualizado {relTime(data.updatedAt)} · <Tag tone={st.tone}>{st.label}</Tag></>}
        right={isSuperAdmin ? (
          <Stack direction="row" spacing={1}>
            <Button color="error" disabled={busy} onClick={() => setDel(true)}>Apagar</Button>
            <Button variant="outlined" disabled={!dirty || save.isPending || busy} onClick={() => doSave()}>Salvar</Button>
            <Button variant="contained" startIcon={<PlayArrowRoundedIcon />} disabled={busy || start.isPending || save.isPending || (!dirty && data.missing.length > 0)}
              onClick={() => (dirty ? doSave(run) : run())}>{candidates.length ? 'Rodar a escolha do nicho de novo' : 'Rodar a escolha do nicho'}</Button>
          </Stack>) : undefined} />

      {busy && <Alert severity="info" sx={{ mb: 1.75 }}>A escolha do nicho está rodando desde {relTime(data.researchStartedAt!)}: a IA propõe os nichos e o Pluto mede cada um no Keyword Planner e na Meta. O formulário fica travado até terminar.</Alert>}
      {data.researchError && <Alert severity="error" sx={{ mb: 1.75 }}>A última escolha do nicho falhou: {data.researchError}</Alert>}
      {!busy && data.missing.length > 0 && <Alert severity="warning" variant="outlined" sx={{ mb: 1.75 }}>Para rodar a escolha do nicho, falta: {data.missing.join(', ')}.{dirty ? ' (Salve as alterações para conferir de novo.)' : ''}</Alert>}
      {(save.error || start.error || choose.error) && <Alert severity="error" sx={{ mb: 1.75 }}>{errMsg(save.error ?? start.error ?? choose.error, 'Não foi possível concluir.')}</Alert>}

      {candidates.length > 0 && <NicheReport project={data} candidates={candidates} opt={opt} canChoose={isSuperAdmin && !busy} busy={choose.isPending}
        onChoose={(cid) => choose.mutate({ id, candidateId: cid }, { onSuccess: () => setToast('Nicho escolhido. A próxima etapa é o teste de validação.') })} />}

      <Stack spacing={1.75}>
        <Section title="Projeto">
          <TextField label="Nome do projeto" value={d.name} disabled={ro} onChange={(e) => set('name', e.target.value)} sx={{ maxWidth: 420 }} fullWidth />
        </Section>
        <CountriesSection d={d} opt={opt} ro={ro} patch={patch} />
        <Section title="Domínios" sub="Os dois precisam estar aprovados no Ad Manager (MCM pela Publeno). O de validação pode ser um subdomínio de um site já aprovado, com o mesmo layout e os mesmos blocos do modelo.">
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 4 }}><TextField label="Domínio do piloto" placeholder="exemplo.com" fullWidth value={d.pilotDomain} disabled={ro} onChange={(e) => set('pilotDomain', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField label="Domínio ou subdomínio do teste de validação" placeholder="teste.exemplo.com" fullWidth value={d.validationDomain} disabled={ro} onChange={(e) => set('validationDomain', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <TextField select label="Credenciais (Claude, Google Ads e Meta) do site" fullWidth value={d.credSiteId} disabled={ro} onChange={(e) => set('credSiteId', e.target.value)}
                helperText="Site da Agência usado na pesquisa até o site novo ter o próprio cadastro">
                {(sites.data?.sites ?? []).map((x) => <MenuItem key={x.id} value={x.id}>{x.hostname}</MenuItem>)}
              </TextField>
            </Grid>
          </Grid>
        </Section>
        <BudgetSection d={d} ro={ro} set={set} />
        <LimitsSection l={d.blockLimits} ro={ro} onChange={(v) => set('blockLimits', v)} />
        <CriteriaSection rows={d.criteria} opt={opt} ro={ro} onChange={(v) => set('criteria', v)} />
        <Section title="Nichos fora de questão" sub="A lista fixa vale para todo projeto: a escolha do nicho nunca propõe esses temas e descarta o que citar algum deles.">
          <Stack direction="row" sx={{ mb: 2, flexWrap: "wrap", gap: 0.75 }}>
            {opt.excluded.map((e) => <Tooltip key={e.key} title={e.why}><Chip label={e.label} size="small" variant="outlined" /></Tooltip>)}
          </Stack>
          <Autocomplete multiple freeSolo options={[] as string[]} value={d.extraExcluded} disabled={ro}
            onChange={(_, v) => set('extraExcluded', (v as string[]).map((x) => x.trim()).filter((x) => x.length >= 2))}
            renderInput={(p) => <TextField {...p} label="Outros temas fora de questão neste projeto" placeholder="Digite e tecle Enter" />} />
        </Section>
        <Section title="Disclaimer e páginas institucionais">
          <Alert severity="info" variant="outlined">A revisão do disclaimer e das páginas institucionais (Sobre, Contato, Privacidade, Termos, Cookies e Aviso legal) antes da publicação é feita pelo próprio agente de IA, contra as regras da Meta, do Ad Manager e do país.</Alert>
        </Section>
      </Stack>

      <ConfirmDialog open={del} title={`Apagar o projeto ${data.name}?`} busy={remove.isPending} confirmLabel="Apagar"
        onConfirm={() => remove.mutate(id, { onSuccess: () => navigate('/agencia/site-do-zero') })} onClose={() => setDel(false)}>
        O formulário e o relatório de nichos são apagados. Nada muda nos sites da Agência.
      </ConfirmDialog>
      <Snackbar open={!!toast} autoHideDuration={5000} onClose={() => setToast(null)} message={toast ?? ''} />
    </>
  );
}

function Section({ title, sub, right, children }: { title: string; sub?: ReactNode; right?: ReactNode; children: ReactNode }) {
  return (
    <Card><CardContent>
      <Stack direction="row" spacing={2} sx={{ mb: 2, alignItems: "flex-start", justifyContent: "space-between" }}>
        <Box><Typography variant="subtitle1" sx={{ fontWeight: 600 }}>{title}</Typography>{sub && <Typography variant="body2" color="text.secondary">{sub}</Typography>}</Box>
        {right}
      </Stack>
      {children}
    </CardContent></Card>
  );
}

type SetFn = <K extends keyof Draft>(k: K, v: Draft[K]) => void;

function CountriesSection({ d, opt, ro, patch }: { d: Draft; opt: ArbNewSiteOptions; ro: boolean; patch: (p: Partial<Draft>) => void }) {
  const chosen = opt.countries.filter((c) => d.countries.includes(c.code));
  const pairs = chosen.flatMap((c) => c.langs.filter((l) => d.languages.includes(l)).map((l) => `${c.name} · ${opt.languages.find((x) => x.code === l)?.name ?? l}`)).slice(0, 4);
  const orphan = chosen.filter((c) => !c.langs.some((l) => d.languages.includes(l)));
  return (
    <Section title="Países e idiomas" sub="A escolha do nicho roda para cada par país + idioma (até 4 pares). Escolha ao menos um idioma falado em cada país.">
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 7 }}>
          <Autocomplete multiple options={opt.countries} disabled={ro} value={chosen} getOptionLabel={(o) => `${o.name} (${o.code})`}
            isOptionEqualToValue={(a, b) => a.code === b.code} getOptionDisabled={(o) => d.countries.length >= 4 && !d.countries.includes(o.code)}
            onChange={(_, v) => {
              const countries = v.map((x) => x.code);
              // idioma do país novo entra sozinho quando ele só tem um
              const add = v.filter((x) => !d.countries.includes(x.code) && x.langs.length === 1).map((x) => x.langs[0]);
              patch({ countries, languages: [...new Set([...d.languages, ...add])] });
            }}
            renderInput={(p) => <TextField {...p} label="Países" placeholder={d.countries.length >= 4 ? '' : 'Escolha até 4'} />} />
        </Grid>
        <Grid size={{ xs: 12, md: 5 }}>
          <Autocomplete multiple options={opt.languages} disabled={ro} value={opt.languages.filter((l) => d.languages.includes(l.code))} getOptionLabel={(o) => o.name}
            isOptionEqualToValue={(a, b) => a.code === b.code} onChange={(_, v) => patch({ languages: v.map((x) => x.code) })}
            renderInput={(p) => <TextField {...p} label="Idiomas do site" />} />
        </Grid>
      </Grid>
      {(pairs.length > 0 || orphan.length > 0) && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
          {pairs.length > 0 && <>Pares pesquisados: <b>{pairs.join('; ')}</b>.</>}
          {orphan.length > 0 && <Box component="span" sx={{ color: 'warning.main' }}> Sem idioma falado em: {orphan.map((c) => `${c.name} (${c.langs.map((l) => opt.languages.find((x) => x.code === l)?.name ?? l).join(' ou ')})`).join(', ')}.</Box>}
        </Typography>
      )}
    </Section>
  );
}

function BudgetSection({ d, ro, set }: { d: Draft; ro: boolean; set: SetFn }) {
  const days = (daily: string, total: string) => { const a = money(daily), b = money(total); return a && b && a > 0 ? Math.floor(b / a) : null; };
  const vDays = days(d.validationDailyBrl, d.validationTotalBrl), pDays = days(d.pilotDailyBrl, d.pilotTotalBrl);
  const field = (k: 'validationDailyBrl' | 'validationTotalBrl' | 'pilotDailyBrl' | 'pilotTotalBrl', label: string) => (
    <TextField label={label} fullWidth value={d[k]} disabled={ro} inputMode="decimal" onChange={(e) => set(k, e.target.value.replace(/[^\d.,]/g, ''))}
      slotProps={{ input: { startAdornment: <InputAdornment position="start">R$</InputAdornment> } }} />
  );
  return (
    <Section title="Verbas" sub="Verba de mídia na Meta. A do teste de validação é somada entre os nichos testados (sugestão do plano: R$ 30/dia por LP, 5 dias úteis).">
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>Teste de validação do nicho</Typography>
          <Stack direction="row" spacing={1.5}>{field('validationDailyBrl', 'Por dia')}{field('validationTotalBrl', 'Total')}</Stack>
          {vDays != null && <Typography variant="caption" color="text.secondary">Dura cerca de {vDays} dia{vDays === 1 ? '' : 's'} no ritmo diário.</Typography>}
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>Piloto (site completo)</Typography>
          <Stack direction="row" spacing={1.5}>{field('pilotDailyBrl', 'Por dia')}{field('pilotTotalBrl', 'Total')}</Stack>
          {pDays != null && <Typography variant="caption" color="text.secondary">Dura cerca de {pDays} dia{pDays === 1 ? '' : 's'} no ritmo diário (o plano prevê 4 a 6 semanas).</Typography>}
        </Grid>
      </Grid>
    </Section>
  );
}

function LimitsSection({ l, ro, onChange }: { l: ArbBlockLimits; ro: boolean; onChange: (v: ArbBlockLimits) => void }) {
  const n = (k: keyof ArbBlockLimits, label: string, min: number, max: number, help?: string) => (
    <TextField label={label} type="number" fullWidth value={l[k] as number} disabled={ro} helperText={help}
      slotProps={{ htmlInput: { min, max } }} onChange={(e) => onChange({ ...l, [k]: Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))) })} />
  );
  return (
    <Section title="Densidade de blocos e frequência do interstitial" sub="Vale para artigos e LPs; as páginas institucionais ficam sem anúncios. O rewarded na entrada continua sempre com saída (X ou “Agora não”).">
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, sm: 6, md: 4 }}>{n('displayPerPage', 'Blocos de display por página (máximo)', 1, 10)}</Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4 }}>{n('paragraphsBetween', 'Parágrafos entre dois blocos de display', 1, 20)}</Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4 }}>
          <FormControlLabel control={<Switch checked={l.displayAboveFold} disabled={ro} onChange={(e) => onChange({ ...l, displayAboveFold: e.target.checked })} />} label="Um display acima da dobra" />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4 }}>{n('interstitialEveryPages', 'Interstitial a cada N trocas de página', 1, 20)}</Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4 }}>{n('interstitialPerSession', 'Interstitials por sessão (máximo)', 0, 20, '0 = sem interstitial')}</Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4 }}>{n('interstitialMinSeconds', 'Intervalo mínimo entre interstitials (s)', 0, 3600)}</Grid>
      </Grid>
    </Section>
  );
}

function CriteriaSection({ rows, opt, ro, onChange }: { rows: ArbCriterion[]; opt: ArbNewSiteOptions; ro: boolean; onChange: (v: ArbCriterion[]) => void }) {
  const upd = (i: number, p: Partial<ArbCriterion>) => onChange(rows.map((r, k) => (k === i ? { ...r, ...p } : r)));
  return (
    <Section title="Critérios de sucesso e escala" sub="Cada marco é conferido no fim do período. Aprovação manual: o SuperAdmin decide com os números na tela. Agente de IA: o agente aplica o “se não bater” sozinho e avisa."
      right={ro ? undefined : (
        <Stack direction="row" spacing={1}>
          <Button size="small" startIcon={<RestartAltRoundedIcon />} onClick={() => onChange(opt.defaultCriteria)}>Valores do plano</Button>
          <Button size="small" startIcon={<AddRoundedIcon />} onClick={() => onChange([...rows, { milestone: 'Semana 4 do site', metric: 'roi_pct', op: '>=', target: 0, onFail: '', approver: 'manual' }])}>Adicionar marco</Button>
        </Stack>)}>
      <TableContainer><Table size="small">
        <TableHead><TableRow>{['Marco', 'Métrica', '', 'Meta', 'Se não bater', 'Quem aprova', ''].map((h, i) => <TableCell key={i}>{h}</TableCell>)}</TableRow></TableHead>
        <TableBody>{rows.map((r, i) => (
          <TableRow key={i}>
            <TableCell sx={{ minWidth: 190 }}>
              <Autocomplete freeSolo size="small" options={MILESTONES} value={r.milestone} disabled={ro} disableClearable
                onInputChange={(_, v) => upd(i, { milestone: v })} renderInput={(p) => <TextField {...p} variant="standard" />} />
            </TableCell>
            <TableCell sx={{ minWidth: 230 }}>
              <TextField select variant="standard" fullWidth value={r.metric} disabled={ro} onChange={(e) => upd(i, { metric: e.target.value })}>
                {opt.metrics.map((m) => <MenuItem key={m.key} value={m.key}>{m.label}</MenuItem>)}
              </TextField>
            </TableCell>
            <TableCell sx={{ width: 64 }}>
              <TextField select variant="standard" value={r.op} disabled={ro} onChange={(e) => upd(i, { op: e.target.value as ArbCriterion['op'] })}>
                <MenuItem value=">=">≥</MenuItem><MenuItem value="<=">≤</MenuItem>
              </TextField>
            </TableCell>
            <TableCell sx={{ width: 100 }}>
              <TextField variant="standard" type="number" value={r.target} disabled={ro} slotProps={{ htmlInput: { step: 0.1 } }}
                onChange={(e) => upd(i, { target: Number(e.target.value) || 0 })} />
            </TableCell>
            <TableCell sx={{ minWidth: 220 }}><TextField variant="standard" fullWidth value={r.onFail} disabled={ro} onChange={(e) => upd(i, { onFail: e.target.value })} /></TableCell>
            <TableCell sx={{ minWidth: 170 }}>
              <TextField select variant="standard" fullWidth value={r.approver} disabled={ro} onChange={(e) => upd(i, { approver: e.target.value as ArbCriterion['approver'] })}>
                <MenuItem value="manual">Manual (SuperAdmin)</MenuItem><MenuItem value="agent">Agente de IA</MenuItem>
              </TextField>
            </TableCell>
            <TableCell sx={{ width: 48 }}>{!ro && <IconButton size="small" aria-label="Remover marco" onClick={() => onChange(rows.filter((_, k) => k !== i))}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton>}</TableCell>
          </TableRow>
        ))}</TableBody>
      </Table></TableContainer>
      {rows.length === 0 && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>Nenhum marco. Use “Valores do plano” para começar pelos sugeridos.</Typography>}
    </Section>
  );
}

const fmtN = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} mi` : n >= 1e3 ? `${Math.round(n / 1e3)} mil` : String(n));
const SPECIAL_LABEL: Record<string, string> = { EMPLOYMENT: 'Emprego' };

function NicheReport({ project, candidates, opt, canChoose, busy, onChoose }: {
  project: ArbNewSite; candidates: ArbNicheCandidate[]; opt: ArbNewSiteOptions; canChoose: boolean; busy: boolean; onChoose: (id: string) => void;
}) {
  const groups = [...new Set(candidates.map((c) => `${c.country}|${c.language}`))];
  const [showExcluded, setShowExcluded] = useState(false);
  return (
    <Section title="Relatório de nichos" sub={<>Nota = lance de topo × volume de buscas × tendência (com teto) × sazonalidade × público na Meta; categoria especial de emprego pesa menos.
      {project.researchFinishedAt && <> Gerado {relTime(project.researchFinishedAt)}.</>} A escolha final é de um SuperAdmin; o nicho escolhido segue para o teste de validação.</>}
      right={<Button size="small" onClick={() => setShowExcluded(!showExcluded)}>{showExcluded ? 'Ocultar' : 'Mostrar'} os fora de questão</Button>}>
      <Stack spacing={2.5}>{groups.map((g) => {
        const [country, lang] = g.split('|');
        const rows = candidates.filter((c) => c.country === country && c.language === lang && (showExcluded || !c.excluded));
        const best = Math.max(...rows.map((r) => r.score ?? 0), 0.0001);
        return (
          <Box key={g}>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 1 }}>{opt.countries.find((c) => c.code === country)?.name ?? country} · {opt.languages.find((l) => l.code === lang)?.name ?? lang}</Typography>
            <TableContainer><Table size="small">
              <TableHead><TableRow>{['#', 'Nicho', 'Buscas/mês', 'Lance de topo', 'Tendência 12 m', 'Sazonalidade', 'Público na Meta', 'Alertas', 'Nota', ''].map((h, i) => <TableCell key={i}>{h}</TableCell>)}</TableRow></TableHead>
              <TableBody>{rows.map((c) => {
                const chosen = project.chosenNicheId === c.id;
                return (
                  <TableRow key={c.id} selected={chosen} sx={c.excluded ? { opacity: 0.55 } : undefined}>
                    <TableCell>{c.rank ?? '—'}</TableCell>
                    <TableCell sx={{ minWidth: 220 }}>
                      <Tooltip title={c.seeds.length ? `Sementes: ${c.seeds.join(', ')}` : ''}><Typography variant="body2" sx={{ fontWeight: 600 }}>{c.niche}</Typography></Tooltip>
                      {c.description && <Typography variant="caption" color="text.secondary">{c.description}</Typography>}
                    </TableCell>
                    <TableCell>{c.searches != null ? fmtN(c.searches) : '—'}</TableCell>
                    <TableCell>{c.bidHigh != null ? `${c.currency ?? ''} ${c.bidHigh.toFixed(2)}`.trim() : '—'}</TableCell>
                    <TableCell sx={{ color: c.trendPct == null ? undefined : c.trendPct >= 0 ? 'success.main' : 'error.main' }}>{c.trendPct != null ? `${c.trendPct > 0 ? '+' : ''}${c.trendPct.toFixed(0)}%` : '—'}</TableCell>
                    <TableCell>{c.seasonality != null ? `${c.seasonality.toFixed(2)}×` : '—'}</TableCell>
                    <TableCell>{c.fbAudience != null
                      ? <Tooltip title={c.fbInterest ? `Interesse: ${c.fbInterest}` : ''}><span>{fmtN(c.fbAudience)}{c.fbAudienceScope === 'global' ? ' (global)' : ''}</span></Tooltip> : '—'}</TableCell>
                    <TableCell sx={{ minWidth: 200 }}>
                      {c.specialCategory && <Tag tone="warn">Categoria especial: {SPECIAL_LABEL[c.specialCategory] ?? c.specialCategory}</Tag>}
                      {c.flags.filter((f) => !f.startsWith('Categoria especial')).map((f, i) => <Typography key={i} variant="caption" component="div" color={c.excluded ? 'error.main' : 'text.secondary'}>{f}</Typography>)}
                    </TableCell>
                    <TableCell sx={{ minWidth: 90 }}>{c.score != null ? <Box>
                      <Typography variant="body2">{c.score.toFixed(1)}</Typography>
                      <Box sx={{ height: 4, borderRadius: 2, bgcolor: 'primary.main', width: `${Math.max(4, (c.score / best) * 100)}%` }} />
                    </Box> : '—'}</TableCell>
                    <TableCell>{chosen ? <Tag tone="pos">Escolhido</Tag>
                      : !c.excluded && canChoose ? <Button size="small" variant="outlined" disabled={busy} onClick={() => onChoose(c.id)}>Escolher</Button> : null}</TableCell>
                  </TableRow>
                );
              })}</TableBody>
            </Table></TableContainer>
          </Box>
        );
      })}</Stack>
    </Section>
  );
}

