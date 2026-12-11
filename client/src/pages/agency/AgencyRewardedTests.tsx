import { Alert, Box, Button, Card, CardContent, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, FormGroup, Grid, MenuItem, Snackbar, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import RadioButtonUncheckedRoundedIcon from '@mui/icons-material/RadioButtonUncheckedRounded';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyRewardedTests } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ConfirmDialog, ErrorBox, PageHead, PageSkeleton, Tag } from '@/components/ui/States';
import type { ArbArmResult, ArbCardThemeSite, ArbNiche, ArbRewardedTest, ArbRewardedTests, ArbSplitMethod, ArbTestRun, ArbTestStatus, ArbTrigger } from '@/types/api';
import { errMsg, NICHE_LABEL, TRIGGER_LABEL, TRIGGER_SHORT, TRIGGERS } from './shared';

/**
 * 0.18.36 · Agência Autônoma → Testes de gatilho do rewarded (/agencia/testes-rewarded). Um teste por nicho (ou por site)
 * compara quiz × card × elemento próprio pela receita por mil sessões; o vencedor vira o gatilho padrão das LPs novas.
 * Os resultados por versão são lançados à mão (A/B da Publeno ou relatório) até existir leitura automática.
 * 0.18.79 · No A/B da Publeno automático (abMode "auto"): cada LP vira um experimento, os resultados chegam sozinhos e o
 * Pluto decide e aplica o vencedor. A tela mostra os experimentos por LP; lançar resultados à mão fica só nos outros métodos.
 */
const STATUS: Record<ArbTestStatus, { label: string; tone: 'na' | 'warn' | 'pos' | 'accent' }> = {
  planned: { label: 'Planejado', tone: 'na' }, running: { label: 'Em andamento', tone: 'accent' }, decided: { label: 'Decidido', tone: 'pos' }, cancelled: { label: 'Cancelado', tone: 'na' },
};
const SPLIT_LABEL: Record<ArbSplitMethod, string> = {
  publeno_ab: 'A/B da Publeno', pluto_tracker: 'Divisão pelo tracker do Pluto', manual: 'Períodos alternados / manual',
};
const AB_TRIGGERS: ArbTrigger[] = ['quiz', 'element_custom'];
const RUN_STATUS: Record<ArbTestRun['status'], { label: string; tone: 'na' | 'warn' | 'pos' | 'accent' | 'neg' }> = {
  preparing: { label: 'Preparando', tone: 'warn' }, running: { label: 'No ar', tone: 'accent' }, applied: { label: 'Vencedor aplicado', tone: 'pos' },
  stopped: { label: 'Encerrado', tone: 'na' }, failed: { label: 'Falhou', tone: 'neg' },
};
const SPLIT_HELP: Record<ArbSplitMethod, string> = {
  publeno_ab: 'Cada LP com bloco ligado vira um experimento do A/B da Publeno com até 8 versões (formato, copy, cores, estrutura, posição, ícone). Com o modo automático, o Pluto cria, lê, decide e aplica.',
  pluto_tracker: 'O tracker sorteia a versão por sessão e mostra o gatilho certo. Ainda não validado com a Publeno.',
  manual: 'Cada versão roda em períodos alternados. Mais sujeito a sazonalidade: use mais dias.',
};
const isAuto = (t: ArbRewardedTest, mode: 'auto' | 'manual') => mode === 'auto' && t.splitMethod === 'publeno_ab';
const num = (v: number | null | undefined, d = 2) => (v == null ? '—' : v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d }));

export default function AgencyRewardedTests() {
  const { data, error, refetch } = useAgencyRewardedTests();
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  return <TestsPage data={data} />;
}

function TestsPage({ data }: { data: ArbRewardedTests }) {
  const { isSuperAdmin } = useAuth();
  const [toast, setToast] = useState('');
  const [creating, setCreating] = useState(false);
  const active = data.tests.filter((t) => t.status === 'planned' || t.status === 'running');
  const past = data.tests.filter((t) => t.status === 'decided' || t.status === 'cancelled');
  return (
    <>
      <PageHead title="Testes de gatilho do rewarded" sub="Quiz × Card da Publeno × Botão do meu site, por nicho. Decide pela receita por mil sessões, com travas de amostra."
        right={isSuperAdmin && <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setCreating(true)}>Novo teste</Button>} />

      <Alert severity="info" variant="outlined" sx={{ mb: 1.75 }}>
        Cada gatilho mostra o anúncio a um público diferente (todos na entrada, quem rola até o card, quem clica no botão), por isso a comparação é a
        <b> receita total por mil sessões</b> (rewarded + display + Publeno Ads), não a taxa de conclusão. Páginas por sessão é a trava de qualidade.
        {data.abMode === 'auto'
          ? <>{' '}<b>Automático:</b> o agente cria um teste por site ainda sem gatilho decidido e roda cada LP com bloco ligado como experimento do A/B da Publeno
            com até {data.skillDefaults.armsPerLp} versões: o bloco atual (controle), o outro formato e versões da IA que variam copy, cores, estrutura do quiz,
            posição do card e ícone. Enquanto o site não tem modelo de card decidido, as versões de card trocam o modelo (torneio de modelos, quadro abaixo). Os números chegam da Publeno a cada hora; o Pluto decide o formato pelas travas mais a confiança da Publeno e aplica em cada
            LP a melhor versão do formato vencedor. Sem vencedor no prazo máximo, a LP só troca de versão se a Publeno tiver vencedor confiante nela. O Botão do meu site fica fora do A/B.</>
          : <>{' '}Com um teste em andamento, cada LP do escopo precisa de um bloco ativo de cada versão (veja a página Rewarded de cada site).</>}
      </Alert>

      <Card sx={{ mb: 2 }}><CardContent>
        <Typography variant="h3" sx={{ mb: 1 }}>Gatilho padrão em uso</Typography>
        {!data.defaults.length
          ? <Typography color="text.secondary">Nenhum teste decidido ainda: as LPs novas usam o gatilho do parâmetro da Skill.</Typography>
          : <Table size="small"><TableHead><TableRow><TableCell>Escopo</TableCell><TableCell>Gatilho</TableCell><TableCell>Decidido</TableCell></TableRow></TableHead>
            <TableBody>{data.defaults.map((d) => (
              <TableRow key={`${d.niche}-${d.siteId ?? ''}`}>
                <TableCell>{NICHE_LABEL[d.niche]}{d.hostname ? ` · ${d.hostname}` : ' (todo o nicho)'}</TableCell>
                <TableCell><b>{TRIGGER_LABEL[d.trigger]}</b></TableCell>
                <TableCell>{relTime(d.decidedAt)}{d.decidedBy ? ` por ${d.decidedBy}` : ''}</TableCell>
              </TableRow>))}
            </TableBody></Table>}
      </CardContent></Card>

      <CardThemesCard sites={data.cardThemes} canAct={isSuperAdmin} toast={setToast} />

      {!active.length && !past.length && <Typography color="text.secondary" sx={{ mb: 2 }}>Nenhum teste ainda.{isSuperAdmin ? ' Use “Novo teste”.' : ''}</Typography>}
      <Stack spacing={2}>
        {active.map((t) => <TestCard key={`${t.id}-${t.updatedAt}`} t={t} mode={data.abMode} toast={setToast} />)}
        {past.length > 0 && <Typography variant="h3" sx={{ pt: 1 }}>Encerrados</Typography>}
        {past.map((t) => <TestCard key={`${t.id}-${t.updatedAt}`} t={t} mode={data.abMode} toast={setToast} />)}
      </Stack>

      {creating && <CreateDialog data={data} onClose={() => setCreating(false)} toast={setToast} />}
      <Snackbar open={!!toast} autoHideDuration={6000} onClose={() => setToast('')} message={toast} />
    </>
  );
}

function CreateDialog({ data, onClose, toast }: { data: ArbRewardedTests; onClose: () => void; toast: (m: string) => void }) {
  const d = data.skillDefaults;
  const [niche, setNiche] = useState<ArbNiche>('jobs');
  const [siteId, setSiteId] = useState('');
  const [name, setName] = useState('');
  const autoAb = data.abMode === 'auto';
  const [arms, setArms] = useState<ArbTrigger[]>(autoAb ? d.arms.filter((a) => AB_TRIGGERS.includes(a)) : d.arms);
  const [split, setSplit] = useState<ArbSplitMethod>('publeno_ab');
  const [g, setG] = useState({ minDays: d.minDays, minSessionsPerArm: d.minSessionsPerArm, minLiftPct: d.minLiftPct, maxPagesPerSessionDropPct: d.maxPagesPerSessionDropPct, maxDays: d.maxDays, minConfidence: d.minConfidence });
  const abOnly = autoAb && split === 'publeno_ab';
  const armsOk = arms.length >= 2 && (!abOnly || arms.every((a) => AB_TRIGGERS.includes(a)));
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const create = useAdminMutation(agencyApi.createTest, [qk.agencyRewardedTests]);
  const sites = data.sites.filter((s) => s.niche === niche);
  const toggle = (t: ArbTrigger) => setArms((a) => (a.includes(t) ? a.filter((x) => x !== t) : TRIGGERS.filter((x) => x === t || a.includes(x))));
  const gate = (k: keyof typeof g, label: string, helper?: string) => (
    <TextField size="small" fullWidth type="number" label={label} value={g[k]} helperText={helper} onChange={(e) => setG((x) => ({ ...x, [k]: Number(e.target.value) }))} />
  );
  return (
    <Dialog open onClose={create.isPending ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Novo teste de gatilho</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Grid container spacing={1.5}>
            <Grid size={{ xs: 12, sm: 5 }}><TextField select size="small" fullWidth label="Nicho" value={niche} onChange={(e) => { setNiche(e.target.value as ArbNiche); setSiteId(''); }}>
              {(Object.keys(NICHE_LABEL) as ArbNiche[]).map((n) => <MenuItem key={n} value={n}>{NICHE_LABEL[n]}</MenuItem>)}</TextField></Grid>
            <Grid size={{ xs: 12, sm: 7 }}><TextField select size="small" fullWidth label="Escopo" value={siteId} onChange={(e) => setSiteId(e.target.value)}
              slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}>
              <MenuItem value="">Todos os sites do nicho</MenuItem>
              {sites.map((s) => <MenuItem key={s.id} value={s.id}>Só {s.hostname}</MenuItem>)}</TextField></Grid>
          </Grid>
          <TextField size="small" fullWidth label="Nome (opcional)" value={name} onChange={(e) => setName(e.target.value)} />
          <Box>
            <Typography variant="body2" color="text.secondary">Versões (2 ou 3)</Typography>
            <FormGroup row>{TRIGGERS.map((t) => <FormControlLabel key={t} disabled={abOnly && !AB_TRIGGERS.includes(t)}
              control={<Checkbox checked={arms.includes(t)} onChange={() => toggle(t)} />} label={TRIGGER_LABEL[t]} />)}</FormGroup>
            {abOnly && arms.some((a) => !AB_TRIGGERS.includes(a)) && <Typography variant="caption" color="error">O A/B da Publeno não troca o Botão do meu site: desmarque-o.</Typography>}
          </Box>
          <TextField select size="small" fullWidth label="Como dividir o tráfego" value={split} onChange={(e) => setSplit(e.target.value as ArbSplitMethod)} helperText={SPLIT_HELP[split]}>
            {(Object.keys(SPLIT_LABEL) as ArbSplitMethod[]).map((s) => <MenuItem key={s} value={s}>{SPLIT_LABEL[s]}</MenuItem>)}</TextField>
          <Typography variant="body2" color="text.secondary">Travas para decidir (padrão da Skill)</Typography>
          <Grid container spacing={1.5}>
            <Grid size={6}>{gate('minDays', 'Dias mínimos')}</Grid>
            <Grid size={6}>{gate('minSessionsPerArm', 'Sessões por versão')}</Grid>
            <Grid size={6}>{gate('minLiftPct', 'Vantagem mínima (%)', 'Líder sobre a segunda')}</Grid>
            <Grid size={6}>{gate('maxPagesPerSessionDropPct', 'Queda máx. de páginas/sessão (%)')}</Grid>
            {abOnly && <>
              <Grid size={6}>{gate('maxDays', 'Prazo máximo (dias)', 'Sem vencedor até lá: fica o controle')}</Grid>
              <Grid size={6}>{gate('minConfidence', 'Confiança mínima da Publeno', 'De 0.8 a 0.99')}</Grid>
            </>}
          </Grid>
          <TextField size="small" fullWidth label="Observações" value={notes} onChange={(e) => setNotes(e.target.value)} multiline minRows={2} />
          {err && <Alert severity="error">{err}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={create.isPending}>Cancelar</Button>
        <Button variant="contained" disabled={create.isPending || !armsOk}
          onClick={() => { setErr(''); create.mutate({ niche, siteId: siteId || null, name: name.trim() || undefined, arms, splitMethod: split, ...g, ...(abOnly ? {} : { maxDays: undefined, minConfidence: undefined }), notes: notes.trim() || undefined },
            { onSuccess: () => { toast(abOnly ? 'Teste criado: o agente inicia e monta os experimentos na Publeno nas próximas execuções.' : 'Teste criado. Crie os blocos de cada versão nas LPs e depois inicie.'); onClose(); }, onError: (e) => setErr(errMsg(e, 'Não foi possível criar o teste.')) }); }}>Criar</Button>
      </DialogActions>
    </Dialog>
  );
}

function TestCard({ t, mode, toast }: { t: ArbRewardedTest; mode: 'auto' | 'manual'; toast: (m: string) => void }) {
  const auto = isAuto(t, mode);
  const { isSuperAdmin } = useAuth();
  const inv = [qk.agencyRewardedTests];
  const update = useAdminMutation(agencyApi.updateTest, inv);
  const status = useAdminMutation(agencyApi.setTestStatus, inv);
  const decide = useAdminMutation(agencyApi.decideTest, inv);
  const remove = useAdminMutation(agencyApi.deleteTest, inv);
  const [results, setResults] = useState<Partial<Record<ArbTrigger, ArbArmResult>>>(t.results);
  const [deciding, setDeciding] = useState(false);
  const [del, setDel] = useState(false);
  const [cancel, setCancel] = useState(false);
  const ev = t.evaluation;
  const editable = isSuperAdmin && (t.status === 'running' || t.status === 'planned');
  const dirty = JSON.stringify(results) !== JSON.stringify(t.results);
  const busy = update.isPending || status.isPending || decide.isPending || remove.isPending;
  const fail = (m: string) => (e: unknown) => toast(errMsg(e, m));
  const setR = (a: ArbTrigger, k: 'sessions' | 'revenueUsd' | 'pageViews' | 'rewards', v: string) =>
    setResults((r) => {
      const cur: ArbArmResult = r[a] ?? { sessions: 0, revenueUsd: 0, pageViews: 0, rewards: null };
      const n = v.trim() === '' ? (k === 'rewards' ? null : 0) : Number(v.replace(',', '.'));
      return { ...r, [a]: { ...cur, [k]: n, source: 'manual' } };
    });

  return (
    <Card><CardContent>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 0.5 }}>
        <Typography variant="h3">{t.name}</Typography>
        <Tag tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Tag>
        {t.winner && <Tag tone="pos">Vencedor: {TRIGGER_SHORT[t.winner]}</Tag>}
        {t.auto && <Tag tone="na">criado pelo agente</Tag>}
        {auto && t.status === 'running' && <Tag tone="accent">automático</Tag>}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {NICHE_LABEL[t.niche]}{t.hostname ? ` · só ${t.hostname}` : ' · todos os sites do nicho'} · {t.arms.map((a) => TRIGGER_SHORT[a]).join(' × ')} · {SPLIT_LABEL[t.splitMethod]}
        {auto && ` · prazo de ${t.maxDays} dias`}
        {t.startedAt && ` · iniciado em ${new Date(t.startedAt).toLocaleDateString('pt-BR')}${ev.days != null ? ` (${ev.days} dia${ev.days === 1 ? '' : 's'})` : ''}`}{t.endedAt && ` · encerrado em ${new Date(t.endedAt).toLocaleDateString('pt-BR')}`}
      </Typography>
      {!auto && t.status !== 'decided' && t.status !== 'cancelled' && <Typography variant="body2" sx={{ mt: 0.5 }} color={t.coverage.lps && t.coverage.complete === t.coverage.lps ? 'success.main' : 'warning.main'}>
        LPs com todas as versões ativas: {t.coverage.complete} de {t.coverage.lps}
      </Typography>}
      {t.decisionNote && <Typography variant="body2" sx={{ mt: 0.5 }}>Decisão: {t.decisionNote}{t.decidedBy ? ` (${t.decidedBy})` : ''}</Typography>}
      {t.notes && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{t.notes}</Typography>}

      <Box sx={{ overflowX: 'auto', mt: 1.5 }}><Table size="small">
        <TableHead><TableRow>
          <TableCell>Versão</TableCell><TableCell align="right">Sessões</TableCell><TableCell align="right">Receita (US$)</TableCell><TableCell align="right">Pageviews</TableCell>
          <TableCell align="right">Rewards vistos</TableCell><TableCell align="right">Receita / mil sessões</TableCell><TableCell align="right">Páginas / sessão</TableCell><TableCell align="right">Rewards / sessão</TableCell>
          {t.splitMethod === 'publeno_ab' && <TableCell align="right" title="Probabilidade de ser a melhor versão (Publeno; média das LPs no ar, ponderada pelas sessões)">Chance de ser a melhor</TableCell>}
        </TableRow></TableHead>
        <TableBody>{ev.arms.map((a) => {
          const r = results[a.trigger];
          const cell = (k: 'sessions' | 'revenueUsd' | 'pageViews' | 'rewards') => (t.status === 'running' && isSuperAdmin && !auto
            ? <TextField size="small" variant="standard" value={r?.[k] ?? ''} onChange={(e) => setR(a.trigger, k, e.target.value)} slotProps={{ htmlInput: { style: { textAlign: 'right', width: 90 }, inputMode: 'decimal' } }} />
            : k === 'revenueUsd' ? num(a[k]) : num(a[k], 0));
          return (
            <TableRow key={a.trigger} sx={a.trigger === ev.leader ? { '& td': { fontWeight: 600 } } : undefined}>
              <TableCell>{TRIGGER_SHORT[a.trigger]}{a.trigger === ev.leader ? ' ★' : ''}</TableCell>
              <TableCell align="right">{cell('sessions')}</TableCell><TableCell align="right">{cell('revenueUsd')}</TableCell>
              <TableCell align="right">{cell('pageViews')}</TableCell><TableCell align="right">{cell('rewards')}</TableCell>
              <TableCell align="right">{a.rpmSessions == null ? '—' : `US$ ${num(a.rpmSessions)}`}</TableCell>
              <TableCell align="right">{num(a.pagesPerSession)}</TableCell>
              <TableCell align="right">{a.rewardRate == null ? '—' : `${num(a.rewardRate, 1)}%`}</TableCell>
              {t.splitMethod === 'publeno_ab' && <TableCell align="right">{a.probBest == null ? '—' : `${num(a.probBest * 100, 1)}%`}</TableCell>}
            </TableRow>);
        })}</TableBody>
      </Table></Box>
      {dirty && <Typography variant="caption" color="warning.main">Resultados alterados: salve para recalcular as travas.</Typography>}
      {t.runs.length > 0 && <RunsTable runs={t.runs} />}
      {auto && t.status === 'running' && !t.runs.length && <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
        Nenhuma LP em experimento ainda: entram as LPs com bloco ligado na Publeno de um dos gatilhos do teste e fora de teste de LP (até 2 por site a cada execução do agente).
      </Typography>}

      <Stack spacing={0.5} sx={{ mt: 1.5 }}>
        {ev.gates.map((g) => (
          <Stack key={g.key} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            {g.ok ? <CheckCircleRoundedIcon fontSize="small" color="success" /> : <RadioButtonUncheckedRoundedIcon fontSize="small" color="disabled" />}
            <Typography variant="body2">{g.label} <Typography component="span" variant="body2" color="text.secondary">({g.detail})</Typography></Typography>
          </Stack>
        ))}
        {t.status === 'running' && <Typography variant="body2" sx={{ pt: 0.5 }}>
          {ev.ready ? <>Todas as travas passaram: <b>{TRIGGER_LABEL[ev.suggestedWinner!]}</b> {auto ? 'será declarado vencedor e aplicado na próxima execução do agente.' : 'pode ser declarado vencedor.'}</>
            : ev.leader ? <>Na frente até agora: {TRIGGER_SHORT[ev.leader]}. Ainda não dá para decidir.</> : 'Sem resultados ainda.'}
        </Typography>}
      </Stack>

      {isSuperAdmin && <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', gap: 1 }}>
        {t.status === 'planned' && !auto && <Button variant="contained" disabled={busy} onClick={() => status.mutate({ id: t.id, status: 'running' }, { onSuccess: () => toast('Teste iniciado.'), onError: fail('Não foi possível iniciar.') })}>Iniciar teste</Button>}
        {t.status === 'running' && !auto && <Button variant="outlined" disabled={busy || !dirty} onClick={() => update.mutate({ id: t.id, body: { results } }, { onSuccess: () => toast('Resultados salvos.'), onError: fail('Não foi possível salvar os resultados.') })}>Salvar resultados</Button>}
        {t.status === 'running' && <Button variant="contained" color="success" disabled={busy || dirty} onClick={() => setDeciding(true)}>Decidir vencedor</Button>}
        {editable && <Button color="warning" disabled={busy} onClick={() => setCancel(true)}>Cancelar teste</Button>}
        {(t.status === 'planned' || t.status === 'cancelled') && <Button color="error" disabled={busy} onClick={() => setDel(true)}>Apagar</Button>}
        {t.siteId && <Button component={RouterLink} to={`/agencia/sites/${t.siteId}?aba=lps`}>Blocos do site</Button>}
      </Stack>}

      {deciding && <DecideDialog t={t} auto={auto} busy={decide.isPending} onClose={() => setDeciding(false)}
        onDecide={(b) => decide.mutate({ id: t.id, ...b }, { onSuccess: () => { setDeciding(false); toast(auto ? 'Vencedor registrado e aplicado na Publeno nas LPs do teste.' : 'Vencedor registrado: vira o gatilho padrão das LPs novas do escopo.'); }, onError: fail('Não foi possível decidir.') })} />}
      <ConfirmDialog open={cancel} title="Cancelar teste" confirmLabel="Cancelar teste" busy={status.isPending} onClose={() => setCancel(false)}
        onConfirm={() => status.mutate({ id: t.id, status: 'cancelled' }, { onSuccess: () => { setCancel(false); toast(auto ? 'Teste cancelado: os experimentos na Publeno foram encerrados, cada LP fica com o gatilho atual.' : 'Teste cancelado. Desative na Publeno os blocos das versões que saem.'); }, onError: fail('Não foi possível cancelar.') })}>
        O teste “{t.name}” será encerrado sem vencedor. O gatilho padrão não muda.
      </ConfirmDialog>
      <ConfirmDialog open={del} title="Apagar teste" busy={remove.isPending} onClose={() => setDel(false)}
        onConfirm={() => remove.mutate(t.id, { onSuccess: () => { setDel(false); toast('Teste apagado.'); }, onError: fail('Não foi possível apagar.') })}>
        O teste “{t.name}” será apagado. Os blocos das LPs não mudam.
      </ConfirmDialog>
    </CardContent></Card>
  );
}

function DecideDialog({ t, auto, busy, onClose, onDecide }: { t: ArbRewardedTest; auto: boolean; busy: boolean; onClose: () => void; onDecide: (b: { winner: ArbTrigger; note: string; override?: boolean }) => void }) {
  const ev = t.evaluation;
  const [winner, setWinner] = useState<ArbTrigger>(ev.suggestedWinner ?? ev.leader ?? t.arms[0]);
  const [note, setNote] = useState('');
  const [override, setOverride] = useState(false);
  const needsOverride = !ev.ready || winner !== ev.suggestedWinner;
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Decidir vencedor</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField select size="small" fullWidth label="Gatilho vencedor" value={winner} onChange={(e) => setWinner(e.target.value as ArbTrigger)}>
            {t.arms.map((a) => <MenuItem key={a} value={a}>{TRIGGER_LABEL[a]}{a === ev.suggestedWinner ? ' (sugerido pelas travas)' : a === ev.leader ? ' (líder)' : ''}</MenuItem>)}
          </TextField>
          <TextField size="small" fullWidth label="Justificativa" value={note} onChange={(e) => setNote(e.target.value)} multiline minRows={2}
            helperText="Ex.: confiança do A/B da Publeno, período, observações de qualidade." />
          {needsOverride && <Alert severity="warning">
            {ev.ready ? 'Este não é o vencedor sugerido pelas travas.' : 'Nem todas as travas passaram.'} Decidir mesmo assim exige confirmação e justificativa.
            <FormControlLabel sx={{ display: 'flex', mt: 0.5 }} control={<Checkbox checked={override} onChange={(e) => setOverride(e.target.checked)} />} label="Decidir mesmo assim" />
          </Alert>}
          <Typography variant="body2" color="text.secondary">
            O vencedor vira o gatilho padrão das LPs novas de {t.hostname ?? `todo o nicho ${NICHE_LABEL[t.niche]}`}.
            {auto ? ' Ele é aplicado na Publeno em cada LP do teste e os blocos das outras versões são arquivados.' : ' Depois, desative na Publeno os blocos das outras versões.'}
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Voltar</Button>
        <Button variant="contained" color="success" disabled={busy || !note.trim() || (needsOverride && !override)}
          onClick={() => onDecide({ winner, note: note.trim(), override: needsOverride ? true : undefined })}>Registrar vencedor</Button>
      </DialogActions>
    </Dialog>
  );
}

const DIM_LABEL: Record<string, string> = { formato: 'formato', copy: 'copy', cores: 'cores', estrutura: 'estrutura', posicao: 'posição', icone: 'ícone' };
function RunsTable({ runs }: { runs: ArbTestRun[] }) {
  const [open, setOpen] = useState<string | null>(runs.length === 1 ? runs[0].id : null);
  return (
    <Box sx={{ overflowX: 'auto', mt: 1.5 }}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>Experimentos no A/B da Publeno (um por LP; clique para ver as versões)</Typography>
      <Table size="small">
        <TableHead><TableRow>
          <TableCell>LP</TableCell><TableCell>Experimento</TableCell><TableCell>Situação</TableCell><TableCell align="right">Versões</TableCell><TableCell align="right">Sessões</TableCell><TableCell>Atualizado</TableCell>
        </TableRow></TableHead>
        <TableBody>{runs.map((r) => {
          const winner = r.winnerArm != null && r.winnerArm > 0 ? r.arms[r.winnerArm] : null;
          return [
            <TableRow key={r.id} hover sx={{ cursor: 'pointer' }} onClick={() => setOpen((o) => (o === r.id ? null : r.id))}>
              <TableCell sx={{ maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={r.lpUrl}>{open === r.id ? '▾ ' : '▸ '}{r.hostname}{r.lpPath}</TableCell>
              <TableCell>{r.experimentId ? `#${r.experimentId}` : '—'}</TableCell>
              <TableCell>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                  <Tag tone={RUN_STATUS[r.status].tone}>{RUN_STATUS[r.status].label}{winner ? `: ${winner.name}` : ''}</Tag>
                  {r.error && <Typography variant="caption" color="error" title={r.error}>{r.error.slice(0, 80)}{r.error.length > 80 ? '…' : ''}</Typography>}
                </Stack>
              </TableCell>
              <TableCell align="right">{r.arms.length}</TableCell>
              <TableCell align="right">{Object.values(r.results).reduce((s, x) => s + (x?.sessions ?? 0), 0).toLocaleString('pt-BR')}</TableCell>
              <TableCell>{r.syncedAt ? relTime(r.syncedAt) : r.startedAt ? relTime(r.startedAt) : '—'}</TableCell>
            </TableRow>,
            open === r.id && <TableRow key={`${r.id}-arms`}><TableCell colSpan={6} sx={{ bgcolor: 'action.hover' }}>
              <Table size="small">
                <TableHead><TableRow>
                  <TableCell>Versão</TableCell><TableCell>Muda</TableCell><TableCell align="right">Sessões</TableCell><TableCell align="right">Receita / mil sessões</TableCell><TableCell align="right">Chance de ser a melhor</TableCell>
                </TableRow></TableHead>
                <TableBody>{r.arms.map((a, i) => {
                  const x = r.results[String(i)];
                  return (
                    <TableRow key={i} sx={i === r.winnerArm ? { '& td': { fontWeight: 600 } } : undefined}>
                      <TableCell title={a.hypothesis}>{a.name}{i === 0 ? ' (controle)' : ''}{i === r.winnerArm ? ' ★' : ''}</TableCell>
                      <TableCell>{a.dims.map((d) => DIM_LABEL[d] ?? d).join(', ') || '—'}</TableCell>
                      <TableCell align="right">{x ? x.sessions.toLocaleString('pt-BR') : '—'}</TableCell>
                      <TableCell align="right">{x && x.sessions > 0 ? `US$ ${num((x.revenueUsd / x.sessions) * 1000)}` : '—'}</TableCell>
                      <TableCell align="right">{x?.probBest == null ? '—' : `${num(x.probBest * 100, 1)}%`}</TableCell>
                    </TableRow>);
                })}</TableBody>
              </Table>
            </TableCell></TableRow>,
          ];
        })}</TableBody>
      </Table>
    </Box>
  );
}

/**
 * 0.18.90 · Torneio de modelos do Card da Publeno por site: os números de cada modelo (somando as versões de card de
 * todas as LPs do site) e o vencedor, que vira o modelo dos cards novos. O SuperAdmin pode reabrir o torneio.
 */
function CardThemesCard({ sites, canAct, toast }: { sites: ArbCardThemeSite[]; canAct: boolean; toast: (m: string) => void }) {
  const [reset, setReset] = useState<ArbCardThemeSite | null>(null);
  const del = useAdminMutation(agencyApi.resetCardTheme, [qk.agencyRewardedTests]);
  return (
    <Card sx={{ mb: 2 }}><CardContent>
      <Typography variant="h3" sx={{ mb: 0.5 }}>Modelo do Card da Publeno por site</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Torneio dentro do A/B das LPs: as versões de card trocam o modelo, e os números de todas as LPs do site são somados por modelo.
        O vencedor (mesmas travas do teste de gatilho: dias, sessões por modelo e vantagem mínima) vira o modelo dos cards novos do site.
      </Typography>
      {!sites.length
        ? <Typography color="text.secondary">Nenhum modelo em teste ainda: o torneio começa no próximo experimento de card de cada site (parâmetro cardThemes da Skill).</Typography>
        : <Stack spacing={1.5}>{sites.map((s) => (
          <Box key={s.siteId}>
            <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <b>{s.hostname}</b><Typography variant="caption" color="text.secondary">{NICHE_LABEL[s.niche]}</Typography>
              {s.mode === 'fixed' ? <Tag tone="na">Fixo: {s.baseLabel}</Tag>
                : s.decision ? <Tag tone={s.decision.status === 'decided' ? 'pos' : 'warn'}>{s.decision.status === 'decided' ? `Vencedor: ${s.decision.label}` : `Sem vencedor · fica ${s.decision.label}`}</Tag>
                : <Tag tone="accent">Torneio em andamento{s.since ? ` desde ${relTime(s.since)}` : ''}</Tag>}
              {canAct && s.decision && <Button size="small" onClick={() => setReset(s)}>Reabrir torneio</Button>}
            </Stack>
            {s.decision && <Typography variant="caption" color="text.secondary" component="div">{s.decision.note.replace('[automático] ', '')} · {relTime(s.decision.decidedAt)}</Typography>}
            {!s.decision && s.mode === 'tournament' && <Typography variant="caption" color="text.secondary" component="div">
              Candidatos: {s.candidates.map((c) => c.label).join(', ') || 'nenhum'} · base: {s.baseLabel}</Typography>}
            {s.standings.length > 0 && <Box sx={{ overflowX: 'auto' }}><Table size="small">
              <TableHead><TableRow><TableCell>Modelo</TableCell><TableCell align="right">LPs</TableCell><TableCell align="right">Sessões</TableCell><TableCell align="right">US$ / mil sessões</TableCell></TableRow></TableHead>
              <TableBody>{s.standings.map((x, i) => (
                <TableRow key={x.theme || 'default'}>
                  <TableCell>{x.label}{i === 0 && x.rpmSessions != null ? ' ★' : ''}</TableCell>
                  <TableCell align="right">{x.lps}</TableCell>
                  <TableCell align="right">{x.sessions.toLocaleString('pt-BR')}</TableCell>
                  <TableCell align="right">{x.rpmSessions != null ? x.rpmSessions.toFixed(2) : '—'}</TableCell>
                </TableRow>))}
              </TableBody></Table></Box>}
          </Box>))}</Stack>}
      <ConfirmDialog open={!!reset} title="Reabrir o torneio de modelos" confirmLabel="Reabrir" danger={false} busy={del.isPending} onClose={() => setReset(null)}
        onConfirm={() => reset && del.mutate(reset.siteId, { onSuccess: () => { toast(`Torneio de modelos reaberto em ${reset.hostname}.`); setReset(null); }, onError: (e) => toast(errMsg(e, 'Não consegui reabrir o torneio.')) })}>
        Os próximos experimentos de card de {reset?.hostname} voltam a trocar o modelo, e os cards novos usam o modelo base até um novo vencedor. Os números já medidos continuam contando.
      </ConfirmDialog>
    </CardContent></Card>
  );
}
