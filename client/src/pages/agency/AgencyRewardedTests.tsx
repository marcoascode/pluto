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
import type { ArbArmResult, ArbNiche, ArbRewardedTest, ArbRewardedTests, ArbSplitMethod, ArbTestStatus, ArbTrigger } from '@/types/api';
import { errMsg, NICHE_LABEL, TRIGGER_LABEL, TRIGGER_SHORT, TRIGGERS } from './shared';

/**
 * 0.18.36 · Agência Autônoma → Testes de gatilho do rewarded (/agencia/testes-rewarded). Um teste por nicho (ou por site)
 * compara quiz × card × elemento próprio pela receita por mil sessões; o vencedor vira o gatilho padrão das LPs novas.
 * Os resultados por versão são lançados à mão (A/B da Publeno ou relatório) até existir leitura automática.
 */
const STATUS: Record<ArbTestStatus, { label: string; tone: 'na' | 'warn' | 'pos' | 'accent' }> = {
  planned: { label: 'Planejado', tone: 'na' }, running: { label: 'Em andamento', tone: 'accent' }, decided: { label: 'Decidido', tone: 'pos' }, cancelled: { label: 'Cancelado', tone: 'na' },
};
const SPLIT_LABEL: Record<ArbSplitMethod, string> = {
  publeno_ab: 'A/B da Publeno', pluto_tracker: 'Divisão pelo tracker do Pluto', manual: 'Períodos alternados / manual',
};
const SPLIT_HELP: Record<ArbSplitMethod, string> = {
  publeno_ab: 'Depende da Publeno aceitar o gatilho como variante do A/B (hoje o A/B só varia o texto do card).',
  pluto_tracker: 'O tracker sorteia a versão por sessão e mostra o gatilho certo. Ainda não validado com a Publeno.',
  manual: 'Cada versão roda em períodos alternados. Mais sujeito a sazonalidade: use mais dias.',
};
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
      <PageHead title="Testes de gatilho do rewarded" sub="Quiz × card × elemento próprio, por nicho. Decide pela receita por mil sessões, com travas de amostra."
        right={isSuperAdmin && <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setCreating(true)}>Novo teste</Button>} />

      <Alert severity="info" variant="outlined" sx={{ mb: 1.75 }}>
        Cada gatilho mostra o anúncio a um público diferente (todos na entrada, quem rola até o card, quem clica no botão), por isso a comparação é a
        <b> receita total por mil sessões</b> (rewarded + display + Publeno Ads), não a taxa de conclusão. Páginas por sessão é a trava de qualidade.
        Com um teste em andamento, cada LP do escopo precisa de um bloco ativo de cada versão (veja a página Rewarded de cada site).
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

      {!active.length && !past.length && <Typography color="text.secondary" sx={{ mb: 2 }}>Nenhum teste ainda.{isSuperAdmin ? ' Use “Novo teste”.' : ''}</Typography>}
      <Stack spacing={2}>
        {active.map((t) => <TestCard key={`${t.id}-${t.updatedAt}`} t={t} toast={setToast} />)}
        {past.length > 0 && <Typography variant="h3" sx={{ pt: 1 }}>Encerrados</Typography>}
        {past.map((t) => <TestCard key={`${t.id}-${t.updatedAt}`} t={t} toast={setToast} />)}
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
  const [arms, setArms] = useState<ArbTrigger[]>(d.arms);
  const [split, setSplit] = useState<ArbSplitMethod>('publeno_ab');
  const [g, setG] = useState({ minDays: d.minDays, minSessionsPerArm: d.minSessionsPerArm, minLiftPct: d.minLiftPct, maxPagesPerSessionDropPct: d.maxPagesPerSessionDropPct });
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
            <FormGroup row>{TRIGGERS.map((t) => <FormControlLabel key={t} control={<Checkbox checked={arms.includes(t)} onChange={() => toggle(t)} />} label={TRIGGER_LABEL[t]} />)}</FormGroup>
          </Box>
          <TextField select size="small" fullWidth label="Como dividir o tráfego" value={split} onChange={(e) => setSplit(e.target.value as ArbSplitMethod)} helperText={SPLIT_HELP[split]}>
            {(Object.keys(SPLIT_LABEL) as ArbSplitMethod[]).map((s) => <MenuItem key={s} value={s}>{SPLIT_LABEL[s]}</MenuItem>)}</TextField>
          <Typography variant="body2" color="text.secondary">Travas para decidir (padrão da Skill)</Typography>
          <Grid container spacing={1.5}>
            <Grid size={6}>{gate('minDays', 'Dias mínimos')}</Grid>
            <Grid size={6}>{gate('minSessionsPerArm', 'Sessões por versão')}</Grid>
            <Grid size={6}>{gate('minLiftPct', 'Vantagem mínima (%)', 'Líder sobre a segunda')}</Grid>
            <Grid size={6}>{gate('maxPagesPerSessionDropPct', 'Queda máx. de páginas/sessão (%)')}</Grid>
          </Grid>
          <TextField size="small" fullWidth label="Observações" value={notes} onChange={(e) => setNotes(e.target.value)} multiline minRows={2} />
          {err && <Alert severity="error">{err}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={create.isPending}>Cancelar</Button>
        <Button variant="contained" disabled={create.isPending || arms.length < 2}
          onClick={() => { setErr(''); create.mutate({ niche, siteId: siteId || null, name: name.trim() || undefined, arms, splitMethod: split, ...g, notes: notes.trim() || undefined },
            { onSuccess: () => { toast('Teste criado. Crie os blocos de cada versão nas LPs e depois inicie.'); onClose(); }, onError: (e) => setErr(errMsg(e, 'Não foi possível criar o teste.')) }); }}>Criar</Button>
      </DialogActions>
    </Dialog>
  );
}

function TestCard({ t, toast }: { t: ArbRewardedTest; toast: (m: string) => void }) {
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
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {NICHE_LABEL[t.niche]}{t.hostname ? ` · só ${t.hostname}` : ' · todos os sites do nicho'} · {t.arms.map((a) => TRIGGER_SHORT[a]).join(' × ')} · {SPLIT_LABEL[t.splitMethod]}
        {t.startedAt && ` · iniciado em ${new Date(t.startedAt).toLocaleDateString('pt-BR')}${ev.days != null ? ` (${ev.days} dia${ev.days === 1 ? '' : 's'})` : ''}`}{t.endedAt && ` · encerrado em ${new Date(t.endedAt).toLocaleDateString('pt-BR')}`}
      </Typography>
      {t.status !== 'decided' && t.status !== 'cancelled' && <Typography variant="body2" sx={{ mt: 0.5 }} color={t.coverage.lps && t.coverage.complete === t.coverage.lps ? 'success.main' : 'warning.main'}>
        LPs com todas as versões ativas: {t.coverage.complete} de {t.coverage.lps}
      </Typography>}
      {t.decisionNote && <Typography variant="body2" sx={{ mt: 0.5 }}>Decisão: {t.decisionNote}{t.decidedBy ? ` (${t.decidedBy})` : ''}</Typography>}
      {t.notes && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{t.notes}</Typography>}

      <Box sx={{ overflowX: 'auto', mt: 1.5 }}><Table size="small">
        <TableHead><TableRow>
          <TableCell>Versão</TableCell><TableCell align="right">Sessões</TableCell><TableCell align="right">Receita (US$)</TableCell><TableCell align="right">Pageviews</TableCell>
          <TableCell align="right">Rewards vistos</TableCell><TableCell align="right">Receita / mil sessões</TableCell><TableCell align="right">Páginas / sessão</TableCell><TableCell align="right">Rewards / sessão</TableCell>
        </TableRow></TableHead>
        <TableBody>{ev.arms.map((a) => {
          const r = results[a.trigger];
          const cell = (k: 'sessions' | 'revenueUsd' | 'pageViews' | 'rewards') => (t.status === 'running' && isSuperAdmin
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
            </TableRow>);
        })}</TableBody>
      </Table></Box>
      {dirty && <Typography variant="caption" color="warning.main">Resultados alterados: salve para recalcular as travas.</Typography>}

      <Stack spacing={0.5} sx={{ mt: 1.5 }}>
        {ev.gates.map((g) => (
          <Stack key={g.key} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            {g.ok ? <CheckCircleRoundedIcon fontSize="small" color="success" /> : <RadioButtonUncheckedRoundedIcon fontSize="small" color="disabled" />}
            <Typography variant="body2">{g.label} <Typography component="span" variant="body2" color="text.secondary">({g.detail})</Typography></Typography>
          </Stack>
        ))}
        {t.status === 'running' && <Typography variant="body2" sx={{ pt: 0.5 }}>
          {ev.ready ? <>Todas as travas passaram: <b>{TRIGGER_LABEL[ev.suggestedWinner!]}</b> pode ser declarado vencedor.</>
            : ev.leader ? <>Na frente até agora: {TRIGGER_SHORT[ev.leader]}. Ainda não dá para decidir.</> : 'Sem resultados ainda.'}
        </Typography>}
      </Stack>

      {isSuperAdmin && <Stack direction="row" spacing={1} sx={{ mt: 1.5, flexWrap: 'wrap', gap: 1 }}>
        {t.status === 'planned' && <Button variant="contained" disabled={busy} onClick={() => status.mutate({ id: t.id, status: 'running' }, { onSuccess: () => toast('Teste iniciado.'), onError: fail('Não foi possível iniciar.') })}>Iniciar teste</Button>}
        {t.status === 'running' && <Button variant="outlined" disabled={busy || !dirty} onClick={() => update.mutate({ id: t.id, body: { results } }, { onSuccess: () => toast('Resultados salvos.'), onError: fail('Não foi possível salvar os resultados.') })}>Salvar resultados</Button>}
        {t.status === 'running' && <Button variant="contained" color="success" disabled={busy || dirty} onClick={() => setDeciding(true)}>Decidir vencedor</Button>}
        {editable && <Button color="warning" disabled={busy} onClick={() => setCancel(true)}>Cancelar teste</Button>}
        {(t.status === 'planned' || t.status === 'cancelled') && <Button color="error" disabled={busy} onClick={() => setDel(true)}>Apagar</Button>}
        {t.siteId && <Button component={RouterLink} to={`/agencia/sites/${t.siteId}/rewarded`}>Blocos do site</Button>}
      </Stack>}

      {deciding && <DecideDialog t={t} busy={decide.isPending} onClose={() => setDeciding(false)}
        onDecide={(b) => decide.mutate({ id: t.id, ...b }, { onSuccess: () => { setDeciding(false); toast('Vencedor registrado: vira o gatilho padrão das LPs novas do escopo.'); }, onError: fail('Não foi possível decidir.') })} />}
      <ConfirmDialog open={cancel} title="Cancelar teste" confirmLabel="Cancelar teste" busy={status.isPending} onClose={() => setCancel(false)}
        onConfirm={() => status.mutate({ id: t.id, status: 'cancelled' }, { onSuccess: () => { setCancel(false); toast('Teste cancelado. Desative na Publeno os blocos das versões que saem.'); }, onError: fail('Não foi possível cancelar.') })}>
        O teste “{t.name}” será encerrado sem vencedor. O gatilho padrão não muda.
      </ConfirmDialog>
      <ConfirmDialog open={del} title="Apagar teste" busy={remove.isPending} onClose={() => setDel(false)}
        onConfirm={() => remove.mutate(t.id, { onSuccess: () => { setDel(false); toast('Teste apagado.'); }, onError: fail('Não foi possível apagar.') })}>
        O teste “{t.name}” será apagado. Os blocos das LPs não mudam.
      </ConfirmDialog>
    </CardContent></Card>
  );
}

function DecideDialog({ t, busy, onClose, onDecide }: { t: ArbRewardedTest; busy: boolean; onClose: () => void; onDecide: (b: { winner: ArbTrigger; note: string; override?: boolean }) => void }) {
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
            O vencedor vira o gatilho padrão das LPs novas de {t.hostname ?? `todo o nicho ${NICHE_LABEL[t.niche]}`}. Depois, desative na Publeno os blocos das outras versões.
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
