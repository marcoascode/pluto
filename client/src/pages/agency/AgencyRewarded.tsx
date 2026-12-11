import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, Divider, DialogActions, DialogContent, DialogTitle, Grid, IconButton, MenuItem, Snackbar, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import InsightsRoundedIcon from '@mui/icons-material/InsightsRounded';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import { useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyActivity, useAgencyRewarded } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ConfirmDialog, ErrorBox, Tag } from '@/components/ui/States';
import type { ArbLpAbRun, ArbLpTest, ArbLpVariant, ArbBlockConfig, ArbCardConfig, ArbOwnConfig, ArbQuizConfig, ArbQuizQuestion, ArbQuizStatus, ArbRewardedBlock, ArbRewardedList, ArbTrigger } from '@/types/api';
import { CARD_THEMES, errMsg, TRIGGER_HELP, TRIGGER_LABEL, TRIGGER_SHORT, TRIGGERS, VIDEO_DURATIONS, videoLabel } from './shared';

/**
 * 0.18.35 · 0.18.36 · Agência Autônoma → rewarded de cada LP (/agencia/sites/:id/rewarded): quiz, card (Elemento Customizado)
 * ou Elemento próprio. O agente (ou um SuperAdmin) monta o bloco aqui. 0.18.77: com o envio automático (parâmetro publenoSync
 * "auto" da Skill), o Pluto cria e liga o bloco na Publeno pela API e desliga os arquivados; no modo "manual", alguém
 * configura no painel seguindo a aba "Copiar para a Publeno" e um SuperAdmin confirma quando está ativo.
 * Com um teste de gatilho em andamento, cada LP do escopo precisa de um bloco ativo de cada versão.
 */
const STATUS: Record<ArbQuizStatus, { label: string; tone: 'na' | 'warn' | 'pos' | 'accent' }> = {
  draft: { label: 'Rascunho', tone: 'na' },
  review: { label: 'Configurar na Publeno', tone: 'warn' },
  active: { label: 'Ativo na Publeno', tone: 'pos' },
  archived: { label: 'Arquivado', tone: 'na' },
};
/** 0.18.77 · no envio automático, "review" = o bloco espera ser enviado (pelo job ou pelo botão "Ativar na Publeno"). */
const statusOf = (s: ArbQuizStatus, auto: boolean) => (auto && s === 'review' ? { label: 'Aguardando envio à Publeno', tone: 'warn' as const } : STATUS[s]);
const SOURCE_LABEL = { site: 'vencedor do teste do site', niche: 'vencedor do teste do nicho', skill: 'parâmetro da Skill, ainda sem teste decidido' } as const;
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1).replace('.', ',')}%`);

/** 0.18.64 · a antiga tela /agencia/sites/:id/rewarded virou a aba "LPs e rewarded" do site (o ?bloco= dos avisos segue valendo). */
export default function AgencyRewarded() {
  const { id = '' } = useParams();
  const [params] = useSearchParams();
  const bloco = params.get('bloco');
  return <Navigate to={`/agencia/sites/${id}?aba=lps${bloco ? `&bloco=${encodeURIComponent(bloco)}` : ''}`} replace />;
}

/**
 * 0.18.64 · Aba "LPs e rewarded" do site: as LPs em teste de uma semana (variantes, campanhas e ROI) e os blocos rewarded
 * de cada LP/variante (criar, gerar pela IA, editar, roteiro para a Publeno, confirmar ativo, funil do Journey 360).
 */
export function AgencyLpsTab({ siteId }: { siteId: string }) {
  const { isSuperAdmin } = useAuth();
  const rewarded = useAgencyRewarded(siteId);
  const activity = useAgencyActivity(siteId);
  const [msg, setMsg] = useState('');
  return (
    <Stack spacing={1.75}>
      {msg && <Alert severity="info" variant="outlined" onClose={() => setMsg('')}>{msg}</Alert>}
      {activity.error ? <ErrorBox error={activity.error} retry={() => activity.refetch()} />
        : !activity.data ? <Card><CardContent><CircularProgress size={20} /></CardContent></Card>
        : <LpTestsCard tests={activity.data.lpTests ?? []} siteId={siteId} isSuperAdmin={isSuperAdmin} onMsg={setMsg} />}
      {rewarded.error ? <ErrorBox error={rewarded.error} retry={() => rewarded.refetch()} />
        : !rewarded.data ? <Card><CardContent><CircularProgress size={20} /></CardContent></Card>
        : <BlockList siteId={siteId} data={rewarded.data} />}
    </Stack>
  );
}

function BlockList({ siteId, data }: { siteId: string; data: ArbRewardedList }) {
  const { isSuperAdmin } = useAuth();
  const [toast, setToast] = useState('');
  const [creating, setCreating] = useState<{ lpUrl?: string; trigger?: ArbTrigger } | null>(null);
  // 0.18.46: o aviso "adicione o bloco na Publeno" abre o bloco direto (?bloco=id)
  const [params, setParams] = useSearchParams();
  const [openId, setOpenIdState] = useState<string | null>(params.get('bloco'));
  const setOpenId = (v: string | null) => { setOpenIdState(v); if (!v && params.has('bloco')) { params.delete('bloco'); setParams(params, { replace: true }); } };
  const metrics = useAdminMutation(agencyApi.rewardedMetrics, [qk.agencyRewarded(siteId)]);
  const open = data.blocks.find((x) => x.id === openId) ?? null;
  const pending = data.blocks.filter((x) => x.status === 'review').length;
  const auto = data.publenoSync === 'auto';
  const failed = data.blocks.filter((x) => x.status !== 'archived' && x.publeno.error).length;
  // LPs sem bloco de alguma versão do teste em andamento
  const missing = useMemo(() => {
    if (!data.runningTest) return [];
    const byLp = new Map<string, { lpUrl: string; triggers: Set<ArbTrigger> }>();
    for (const b of data.blocks) {
      if (b.status === 'archived') continue;
      const e = byLp.get(b.lpPath) ?? { lpUrl: b.lpUrl, triggers: new Set<ArbTrigger>() };
      e.triggers.add(b.trigger); byLp.set(b.lpPath, e);
    }
    return [...byLp.entries()].map(([lpPath, e]) => ({ lpPath, lpUrl: e.lpUrl, missing: data.runningTest!.arms.filter((a) => !e.triggers.has(a)) })).filter((x) => x.missing.length);
  }, [data]);

  return (
    <Box>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} sx={{ mb: 1.25, justifyContent: 'space-between', alignItems: { md: 'flex-end' } }}>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h3">Blocos rewarded das LPs</Typography>
          <Typography variant="caption" component="div">O bloco que o visitante vê primeiro. Cada LP (e cada variante do teste de LP) tem o seu.</Typography>
        </Box>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          <Button component={RouterLink} to="/agencia/testes-rewarded" startIcon={<ScienceOutlinedIcon />}>Testes de gatilho</Button>
          <Button variant="outlined" startIcon={metrics.isPending ? <CircularProgress size={16} /> : <InsightsRoundedIcon />} disabled={metrics.isPending || !data.blocks.length}
            onClick={() => metrics.mutate(siteId, {
              onSuccess: (r) => setToast(`Funil atualizado: ${r.found} de ${r.updated} blocos com dados no Journey 360 (últimos 7 dias).`),
              onError: (e) => setToast(errMsg(e, 'Não foi possível ler o Journey 360 da Publeno.')),
            })}>Atualizar funil</Button>
          {isSuperAdmin && <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setCreating({})}>Novo bloco</Button>}
        </Stack>
      </Stack>

      <Alert severity="info" variant="outlined" sx={{ mb: 1.75 }}>
        Gatilho padrão das LPs novas: <b>{TRIGGER_LABEL[data.defaultTrigger.trigger]}</b> ({SOURCE_LABEL[data.defaultTrigger.source]}).
        {auto ? <>
          Envio automático pela API da Publeno: os blocos das variantes de cada LP em teste são criados e ligados na Publeno assim que ficam prontos, e passam a <b>Ativo na Publeno</b> sozinhos.
          Nos demais, um SuperAdmin usa <b>Ativar na Publeno</b>. Bloco arquivado (fim do teste da LP, ou à mão) é desligado na Publeno (status Inativo, sem apagar).
          O bloco com “Apenas Páginas” vale só para a LP; o bloco padrão do site segue no resto. O Orquestrador só abre a campanha de uma variante com o bloco dela ativo.
        </> : <>
          Envio manual (parâmetro publenoSync da Skill): <b>Rascunho</b> → <b>Configurar na Publeno</b> (alguém adiciona o bloco no painel, em <b>Configurar Rewarded Video</b>,
          seguindo a aba “Copiar para a Publeno”) → <b>Ativo na Publeno</b> (um SuperAdmin confirma). O bloco com “Apenas Páginas” vale só para a LP; o bloco padrão do site segue no resto.
          A cada LP publicada pela cadeia de conteúdo, os blocos das variantes chegam prontos em “Configurar na Publeno” e quem cadastrou o site recebe o aviso. O Orquestrador só abre a campanha de uma variante com o bloco dela ativo.
        </>}
      </Alert>
      {data.runningTest && <Alert severity={missing.length ? 'warning' : 'success'} sx={{ mb: 1.75 }}
        action={<Button color="inherit" size="small" component={RouterLink} to="/agencia/testes-rewarded">Ver teste</Button>}>
        Teste em andamento: <b>{data.runningTest.name}</b> ({data.runningTest.arms.map((a) => TRIGGER_SHORT[a]).join(' × ')}).
        {missing.length ? ' Estas LPs ainda não têm todas as versões:' : ' Todas as LPs têm um bloco de cada versão.'}
        {missing.length > 0 && <Stack spacing={0.5} sx={{ mt: 0.75 }}>
          {missing.map((m) => <Stack key={m.lpPath} direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
            <span>{m.lpPath}</span>
            {m.missing.map((t) => isSuperAdmin
              ? <Button key={t} size="small" variant="outlined" color="inherit" onClick={() => setCreating({ lpUrl: m.lpUrl, trigger: t })}>+ {TRIGGER_SHORT[t]}</Button>
              : <Tag key={t} tone="warn">falta {TRIGGER_SHORT[t]}</Tag>)}
          </Stack>)}
        </Stack>}
      </Alert>}
      {failed > 0 && <Alert severity="error" sx={{ mb: 1.75 }}>{failed === 1 ? '1 bloco não foi aceito' : `${failed} blocos não foram aceitos`} pela Publeno no último envio. Abra o bloco para ver o motivo.</Alert>}
      {pending > 0 && <Alert severity="warning" sx={{ mb: 1.75 }}>{pending === 1 ? '1 bloco aguarda' : `${pending} blocos aguardam`} {auto ? 'o envio à Publeno' : 'configuração no painel da Publeno'}.</Alert>}

      <Card><CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
        {!data.blocks.length
          ? <Typography sx={{ p: 2.5 }} color="text.secondary">Nenhum bloco ainda. {isSuperAdmin ? 'Use “Novo bloco” e informe a URL da LP.' : ''}</Typography>
          : <Box sx={{ overflowX: 'auto' }}><Table size="small">
            <TableHead><TableRow>
              <TableCell>LP</TableCell><TableCell>Gatilho</TableCell><TableCell>Situação</TableCell><TableCell>Origem</TableCell>
              <TableCell align="right">Pageviews da LP</TableCell><TableCell align="right">Rewarded concluído</TableCell><TableCell>Atualizado</TableCell>
            </TableRow></TableHead>
            <TableBody>
              {data.blocks.map((x) => (
                <TableRow key={x.id} hover sx={{ cursor: 'pointer', opacity: x.status === 'archived' ? 0.6 : 1 }} onClick={() => setOpenId(x.id)}>
                  <TableCell sx={{ maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.lpPath}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{TRIGGER_SHORT[x.trigger]}</TableCell>
                  <TableCell><Stack direction="row" spacing={0.75}><Tag tone={statusOf(x.status, auto).tone}>{statusOf(x.status, auto).label}</Tag>
                    {auto && x.status === 'active' && (!x.publeno.configId || x.publeno.state !== 'on') && <Tooltip title="Ativo no Pluto, mas sem o vínculo com o bloco da Publeno (id e estado ligado). O A/B da LP refaz o vínculo pelo nome do bloco ao ser gerado.">
                      <span><Tag tone="warn">sem vínculo</Tag></span></Tooltip>}
                    {x.check.errors.length > 0 && <Tag tone="neg">{x.check.errors.length} problema{x.check.errors.length > 1 ? 's' : ''}</Tag>}
                    {x.status !== 'archived' && x.publeno.error && <Tag tone="neg">envio falhou</Tag>}
                    {x.abTest && <Tag tone="accent">em teste A/B</Tag>}</Stack></TableCell>
                  <TableCell>{x.source === 'ai' ? `IA${x.skillVersion ? ` · Skill v${x.skillVersion}` : ''}` : 'Manual'}</TableCell>
                  <TableCell align="right">{x.metrics ? (x.metrics.found ? x.metrics.pageViews.toLocaleString('pt-BR') : 'sem dados') : '—'}</TableCell>
                  <TableCell align="right">{pct(x.metrics?.rewardedCompletionPct)}</TableCell>
                  <TableCell>{relTime(x.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></Box>}
      </CardContent></Card>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
        Pageviews e rewarded concluído são da página inteira (somam os gatilhos ativos nela). A comparação entre gatilhos fica em Testes de gatilho.
      </Typography>

      {creating && <CreateDialog siteId={siteId} initial={creating} defaultTrigger={data.defaultTrigger.trigger} onClose={() => setCreating(null)}
        onCreated={(b) => { setCreating(null); setOpenId(b.id); }} />}
      {open && <BlockDialog key={`${open.id}-${open.updatedAt}`} block={open} siteId={siteId} limits={data.limits} auto={auto} onClose={() => setOpenId(null)} toast={setToast} />}
      <Snackbar open={!!toast} autoHideDuration={6000} onClose={() => setToast('')} message={toast} />
    </Box>
  );
}

function CreateDialog({ siteId, initial, defaultTrigger, onClose, onCreated }: { siteId: string; initial: { lpUrl?: string; trigger?: ArbTrigger }; defaultTrigger: ArbTrigger; onClose: () => void; onCreated: (b: ArbRewardedBlock) => void }) {
  const [lpUrl, setLpUrl] = useState(initial.lpUrl ?? '');
  const [trigger, setTrigger] = useState<ArbTrigger>(initial.trigger ?? defaultTrigger);
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const inv = [qk.agencyRewarded(siteId)];
  const gen = useAdminMutation(agencyApi.generateBlock, inv);
  const blank = useAdminMutation(agencyApi.createBlock, inv);
  const busy = gen.isPending || blank.isPending;
  const fail = (e: unknown) => setErr(errMsg(e, 'Não foi possível criar o bloco.'));
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Novo bloco rewarded</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="URL da LP" placeholder="https://…" value={lpUrl} onChange={(e) => setLpUrl(e.target.value)} autoFocus={!initial.lpUrl} fullWidth size="small"
            helperText="Página já publicada, no domínio do site. O bloco fica preso a este caminho." />
          <TextField select label="Gatilho" value={trigger} onChange={(e) => setTrigger(e.target.value as ArbTrigger)} fullWidth size="small" helperText={TRIGGER_HELP[trigger]}>
            {TRIGGERS.map((t) => <MenuItem key={t} value={t}>{TRIGGER_LABEL[t]}{t === defaultTrigger ? ' (padrão)' : ''}</MenuItem>)}
          </TextField>
          <TextField label="Observações para a IA (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} fullWidth size="small" multiline minRows={2}
            helperText="Ex.: ângulo do anúncio que leva a esta LP. A IA segue a Skill “Configurador do rewarded”." />
          {err && <Alert severity="error">{err}</Alert>}
          {gen.isPending && <Alert severity="info" icon={<CircularProgress size={18} />}>Lendo a LP e gerando o bloco com a chave do Claude do site…</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button disabled={busy || !lpUrl.trim()} onClick={() => { setErr(''); blank.mutate({ siteId, lpUrl: lpUrl.trim(), trigger }, { onSuccess: onCreated, onError: fail }); }}>Em branco</Button>
        <Button variant="contained" startIcon={<AutoAwesomeRoundedIcon />} disabled={busy || !lpUrl.trim()}
          onClick={() => { setErr(''); gen.mutate({ siteId, lpUrl: lpUrl.trim(), trigger, notes: notes.trim() || undefined }, { onSuccess: onCreated, onError: fail }); }}>Gerar com IA</Button>
      </DialogActions>
    </Dialog>
  );
}

function BlockDialog({ block, siteId, limits, auto, onClose, toast }: { block: ArbRewardedBlock; siteId: string; limits: ArbRewardedList['limits']; auto: boolean; onClose: () => void; toast: (m: string) => void }) {
  const { isSuperAdmin } = useAuth();
  const ro = !isSuperAdmin || block.status === 'archived';
  const [tab, setTab] = useState<'edit' | 'sheet'>(block.status === 'review' && !auto ? 'sheet' : 'edit');
  const [confirmManual, setConfirmManual] = useState(false);
  const [c, setC] = useState<ArbBlockConfig>(block.config);
  const [del, setDel] = useState(false);
  const [confirmActive, setConfirmActive] = useState(false);
  const inv = [qk.agencyRewarded(siteId)];
  const save = useAdminMutation(agencyApi.saveBlock, inv);
  const status = useAdminMutation(agencyApi.setBlockStatus, inv);
  const regen = useAdminMutation(agencyApi.generateBlock, inv);
  const remove = useAdminMutation(agencyApi.deleteBlock, inv);
  const dirty = JSON.stringify(c) !== JSON.stringify(block.config);
  const busy = save.isPending || status.isPending || regen.isPending || remove.isPending;
  const fail = (m: string) => (e: unknown) => toast(errMsg(e, m));
  const doSave = () => save.mutate({ id: block.id, config: c }, { onSuccess: () => toast(block.status === 'active'
    ? (auto ? 'Salvo. O bloco voltou para “Aguardando envio”: a Publeno segue com a versão anterior até o próximo envio.' : 'Salvo. Como o bloco estava ativo, voltou para “Configurar na Publeno”.')
    : 'Bloco salvo.'), onError: fail('Não foi possível salvar.') });
  const doStatus = (s: ArbQuizStatus, msg: string, manual?: boolean) => status.mutate({ id: block.id, status: s, manual },
    { onSuccess: (r) => toast(r.warning ? `${msg} ${r.warning}` : msg), onError: fail(s === 'active' && auto && !manual ? 'A Publeno não aceitou o bloco.' : 'Não foi possível mudar a situação.') });
  const tf = { size: 'small' as const, fullWidth: true, disabled: ro };
  const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => toast('Copiado.')).catch(() => toast('Não foi possível copiar.')); };
  const set = (patch: Partial<ArbBlockConfig>) => setC((x) => ({ ...x, ...patch }) as ArbBlockConfig);

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="lg" fullWidth>
      <DialogTitle>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{block.lpPath}</span><Tag tone="accent">{TRIGGER_SHORT[block.trigger]}</Tag><Tag tone={statusOf(block.status, auto).tone}>{statusOf(block.status, auto).label}</Tag>
        </Stack>
        <Typography variant="caption" color="text.secondary" component="div">
          <Box component="a" href={block.lpUrl} target="_blank" rel="noreferrer" sx={{ color: 'inherit' }}>{block.lpUrl}</Box>
          {block.source === 'ai' && ` · gerado pela IA${block.skillVersion ? ` (Skill v${block.skillVersion})` : ''}`}
          {block.activatedAt && (block.publeno.syncedAt
            ? ` · ligado na Publeno ${relTime(block.activatedAt)}${block.activatedBy ? ` por ${block.activatedBy}` : ' pelo Pluto'}`
            : ` · confirmado ativo ${relTime(block.activatedAt)}${block.activatedBy ? ` por ${block.activatedBy}` : ''}`)}
          {block.publeno.configId && ` · bloco ${block.publeno.configId} na Publeno (${block.publeno.state === 'on' ? 'ligado' : block.publeno.state === 'off' ? 'desligado' : '—'}${block.publeno.syncedAt ? `, enviado ${relTime(block.publeno.syncedAt)}` : ''})`}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
          <Tab value="edit" label={TRIGGER_LABEL[block.trigger]} />
          <Tab value="sheet" label="Copiar para a Publeno" />
        </Tabs>

        {block.abTest && <Alert severity="info" sx={{ mb: 1.5 }}>
          Esta LP está no teste de gatilho <b>{block.abTest.name}</b>, no A/B da Publeno. Os blocos dela ficam travados até o teste terminar (o Pluto decide e aplica o vencedor). Para liberar, cancele o teste em <RouterLink to="/agencia/testes-rewarded">Testes de gatilho</RouterLink>.
        </Alert>}
        {block.publeno.error && block.status !== 'archived' && <Alert severity="error" sx={{ mb: 1.5 }}>
          <b>A Publeno não aceitou o último envio</b>{block.publeno.attempts > 1 ? ` (${block.publeno.attempts} tentativas)` : ''}: {block.publeno.error}
        </Alert>}
        {block.aiRationale && tab === 'edit' && <Alert severity="info" variant="outlined" sx={{ mb: 1.5 }}>IA: {block.aiRationale}</Alert>}
        {block.check.errors.length > 0 && <Alert severity="error" sx={{ mb: 1.5 }}><b>A Publeno recusaria este bloco:</b><br />{block.check.errors.join(' · ')}</Alert>}
        {block.check.warnings.length > 0 && <Alert severity="warning" variant="outlined" sx={{ mb: 1.5 }}>{block.check.warnings.join(' · ')}</Alert>}
        {dirty && <Alert severity="info" sx={{ mb: 1.5 }}>Alterações não salvas: a conferência e o roteiro valem para a versão salva.</Alert>}
        {block.metrics && tab === 'edit' && <Alert severity={block.metrics.found ? 'success' : 'info'} variant="outlined" sx={{ mb: 1.5 }}>
          {block.metrics.found
            ? <>Journey 360 da LP ({block.metrics.period.start} a {block.metrics.period.end}): {block.metrics.pageViews.toLocaleString('pt-BR')} pageviews · rewarded concluído {pct(block.metrics.rewardedCompletionPct)} · rolagem média {pct(block.metrics.avgScrollPct)}</>
            : <>Sem dados desta LP no Journey 360 entre {block.metrics.period.start} e {block.metrics.period.end}{block.metrics.truncated ? ' (a Publeno só devolve as 500 páginas mais vistas)' : ''}.</>}
          {block.metricsAt && <Typography variant="caption" component="span"> · lido {relTime(block.metricsAt)}</Typography>}
        </Alert>}

        {tab === 'edit' ? (
          <Stack spacing={2}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 5 }}><TextField {...tf} label="Nome do bloco na Publeno" value={c.config_name} onChange={(e) => set({ config_name: e.target.value })} /></Grid>
              <Grid size={{ xs: 6, sm: 2 }}><TextField {...tf} select label="Status" value={c.status} onChange={(e) => set({ status: e.target.value as '0' | '1' })}>
                <MenuItem value="1">Ativo</MenuItem><MenuItem value="0">Inativo</MenuItem></TextField></Grid>
              <Grid size={{ xs: 6, sm: 3 }}><TextField {...tf} select label="Frequência" value={c.frequency} onChange={(e) => set({ frequency: e.target.value as ArbBlockConfig['frequency'] })}>
                <MenuItem value="0">A cada atualização</MenuItem><MenuItem value="1">1 minuto</MenuItem><MenuItem value="5">5 minutos</MenuItem>
                <MenuItem value="10">10 minutos</MenuItem><MenuItem value="30">30 minutos</MenuItem><MenuItem value="60">1 hora</MenuItem></TextField></Grid>
              {c.trigger !== 'element_custom_user' && <Grid size={{ xs: 6, sm: 2 }}><TextField {...tf} select label="Dispositivo" value={c.device} onChange={(e) => set({ device: e.target.value as ArbQuizConfig['device'] })}>
                <MenuItem value="all">Todos</MenuItem><MenuItem value="desktop">Desktop</MenuItem><MenuItem value="smartphone">Mobile</MenuItem></TextField></Grid>}
              <Grid size={{ xs: 6, sm: 3 }}><TextField {...tf} select label="Tempo máximo do vídeo" value={c.video_max_duration ?? '0'} onChange={(e) => set({ video_max_duration: e.target.value })}
                helperText="Vídeo premiado; display segue com 7 s">
                {VIDEO_DURATIONS.map((v) => <MenuItem key={v} value={v}>{videoLabel(v)}</MenuItem>)}</TextField></Grid>
            </Grid>
            {c.trigger === 'quiz' && <QuizEditor c={c} setC={(f) => setC((x) => f(x as ArbQuizConfig))} tf={tf} ro={ro} limits={limits} />}
            {c.trigger === 'element_custom' && <CardEditor c={c} set={(p) => set(p)} tf={tf} />}
            {c.trigger === 'element_custom_user' && <OwnEditor c={c} set={(p) => set(p)} tf={tf} html={block.ownElementHtml} copy={copy} />}
            {c.trigger !== 'element_custom_user' && <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 4 }}><TextField size="small" fullWidth label="Apenas Páginas" value={new URL(block.lpUrl).pathname} disabled /></Grid>
              <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} select label="Botão de fechar" value={c.show_modal_close_button} onChange={(e) => set({ show_modal_close_button: e.target.value as '0' | '1' })}
                helperText="Mantenha visível: o visitante precisa poder recusar."><MenuItem value="1">Exibir</MenuItem><MenuItem value="0">Ocultar</MenuItem></TextField></Grid>
              {c.trigger === 'element_custom' && c.card_theme && <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} select label="Botão “Agora não”" value={c.show_later_button}
                onChange={(e) => set({ show_later_button: e.target.value as '0' | '1' })}
                helperText={c.show_later_button === '0' && c.show_modal_close_button === '0' ? 'Sem X e sem “Agora não”, o visitante só sai vendo o anúncio.' : 'Embaixo do botão do modelo (Janela e rodapé).'}>
                <MenuItem value="1">Exibir</MenuItem><MenuItem value="0">Ocultar</MenuItem></TextField></Grid>}
              <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} select label="Links de política e termos" value={c.show_policy_links} onChange={(e) => set({ show_policy_links: e.target.value as '0' | '1' })}>
                <MenuItem value="1">Exibir</MenuItem><MenuItem value="0">Ocultar</MenuItem></TextField></Grid>
              {c.show_policy_links === '1' && <>
                <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Texto do link de privacidade" value={c.privacy_link_text} onChange={(e) => set({ privacy_link_text: e.target.value })} /></Grid>
                <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Texto do link de termos" value={c.terms_link_text} onChange={(e) => set({ terms_link_text: e.target.value })} /></Grid>
              </>}
              <Grid size={12}><TextField {...tf} multiline minRows={2} label="Texto do rodapé" value={c.footer_text} onChange={(e) => set({ footer_text: e.target.value })}
                helperText="O mesmo do bloco padrão do site. Preenchido uma vez, segue nos blocos novos deste site." /></Grid>
            </Grid>}
            <Typography variant="caption" color="text.secondary">
              Textos aceitam parâmetros do link do anúncio: {'{dor}'}, {'{cidade|your area}'}… (o valor depois da barra é usado quando o link não traz o parâmetro).
            </Typography>
          </Stack>
        ) : (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              No painel da Publeno: Domínio → <b>Configurar Rewarded Video</b> → adicionar bloco. Siga os cards abaixo, na ordem da tela: copie cada texto para o campo de mesmo nome e escolha as opções indicadas nos seletores. O que não aparece aqui fica como o painel traz.
              {block.trigger === 'quiz' && ' Perguntas, respostas e destino padrão vão em “Abrir fluxograma”.'}
              {block.trigger === 'element_custom_user' && ' O botão da seção “Na LP” vai na página, no WordPress.'}
              {auto
                ? <>{' '}Com o envio automático, use este roteiro só se a Publeno não aceitar o envio: depois de salvar lá, volte aqui e use <b>Configurei à mão</b>.</>
                : <>{' '}Depois de salvar lá, volte aqui e use <b>Confirmar ativo na Publeno</b>.</>}
            </Typography>
            <SheetCards key={block.id + block.updatedAt} rows={block.sheet} copy={copy} />
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        {isSuperAdmin && !block.abTest && (block.status === 'draft' || block.status === 'archived') && <Button color="error" disabled={busy} onClick={() => setDel(true)}>Apagar</Button>}
        {isSuperAdmin && !block.abTest && block.status !== 'archived' && <Button startIcon={regen.isPending ? <CircularProgress size={16} /> : <AutoAwesomeRoundedIcon />} disabled={busy || dirty}
          title={dirty ? 'Salve ou descarte as alterações antes' : 'Substitui o bloco por uma nova versão da IA'}
          onClick={() => regen.mutate({ siteId, quizId: block.id }, { onSuccess: () => toast('Bloco refeito pela IA.'), onError: fail('Não foi possível refazer com a IA.') })}>Refazer com IA</Button>}
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose} disabled={busy}>Fechar</Button>
        {isSuperAdmin && !block.abTest && block.status !== 'archived' && <Button variant="outlined" disabled={!dirty || busy} onClick={doSave}>{save.isPending ? 'Salvando…' : 'Salvar'}</Button>}
        {isSuperAdmin && !block.abTest && auto && block.status === 'review' && <Button disabled={busy || dirty || block.check.errors.length > 0} onClick={() => setConfirmManual(true)}>Configurei à mão</Button>}
        {isSuperAdmin && !block.abTest && <StatusButtons status={block.status} auto={auto} busy={busy || dirty} hasErrors={block.check.errors.length > 0}
          go={(s, msg) => (s === 'active' ? setConfirmActive(true) : doStatus(s, msg))} />}
      </DialogActions>

      {auto
        ? <ConfirmDialog open={confirmActive} title="Ativar na Publeno" confirmLabel="Enviar e ativar" danger={false} busy={status.isPending}
          onClose={() => setConfirmActive(false)} onConfirm={() => { setConfirmActive(false); doStatus('active', 'Bloco enviado e ligado na Publeno.'); }}>
          O Pluto vai {block.publeno.configId ? `atualizar o bloco ${block.publeno.configId}` : 'criar o bloco'} “{block.config.config_name}” na Publeno com estes valores, segmentação “Somente” em {new URL(block.lpUrl).pathname} e
          status {block.config.status === '1' ? 'Ativo' : 'Inativo'}. Os visitantes passam a vê-lo em cerca de 1 minuto
          {block.trigger === 'element_custom_user' ? ' (o anúncio só abre se o botão com a classe swp-run-rewarded estiver publicado na LP)' : ''}. A partir daqui a LP pode receber campanha.
        </ConfirmDialog>
        : <ConfirmDialog open={confirmActive} title="Confirmar ativo na Publeno" confirmLabel="Confirmar" danger={false} busy={status.isPending}
          onClose={() => setConfirmActive(false)} onConfirm={() => { setConfirmActive(false); doStatus('active', 'Bloco confirmado como ativo na Publeno.'); }}>
          Confirme que o bloco “{block.config.config_name}” foi salvo no painel da Publeno com estes valores, com segmentação “Somente” em {block.lpPath} e status Ativo
          {block.trigger === 'element_custom_user' ? ', e que o botão com a classe swp-run-rewarded está publicado na LP' : ''}. A partir daqui a LP pode receber campanha.
        </ConfirmDialog>}
      <ConfirmDialog open={confirmManual} title="Configurei à mão na Publeno" confirmLabel="Confirmar" danger={false} busy={status.isPending}
        onClose={() => setConfirmManual(false)} onConfirm={() => { setConfirmManual(false); doStatus('active', 'Bloco confirmado como ativo na Publeno (configurado à mão).', true); }}>
        Confirme que o bloco “{block.config.config_name}” foi salvo no painel da Publeno pelo roteiro “Copiar para a Publeno”, com segmentação “Somente” em {block.lpPath} e status Ativo.
        Nada é enviado pela API. Ao arquivar, o Pluto procura o bloco pelo nome para desligá-lo.
      </ConfirmDialog>
      <ConfirmDialog open={del} title="Apagar bloco" busy={remove.isPending} onClose={() => setDel(false)}
        onConfirm={() => remove.mutate(block.id, { onSuccess: () => { setDel(false); toast('Bloco apagado.'); onClose(); }, onError: fail('Não foi possível apagar.') })}>
        O bloco {TRIGGER_SHORT[block.trigger]} de {block.lpPath} será apagado do Pluto. Isto não mexe no painel da Publeno{block.publeno.configId ? ` (o bloco ${block.publeno.configId} continua lá, desligado)` : ''}.
      </ConfirmDialog>
    </Dialog>
  );
}

type TF = { size: 'small'; fullWidth: boolean; disabled: boolean };
const ALPHA = 'abcdefghijklmnopqrstuvwxyz0123456789';
function newId(prefix: 'q' | 'a', qs: ArbQuizQuestion[]) {
  const taken = new Set(qs.flatMap((q) => [q.id, ...q.alternatives.map((a) => a.id)]));
  for (;;) { let s = prefix; for (let i = 0; i < 6; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)]; if (!taken.has(s)) return s; }
}
function ColorField({ label, value, onChange, tf }: { label: string; value: string; onChange: (v: string) => void; tf: TF }) {
  return <TextField {...tf} label={label} placeholder="#RRGGBB" value={value} onChange={(e) => onChange(e.target.value.trim())}
    slotProps={{ input: { startAdornment: /^#[0-9a-fA-F]{6}$/.test(value) ? <Box sx={{ width: 14, height: 14, borderRadius: 0.5, bgcolor: value, mr: 1, flex: 'none', border: 1, borderColor: 'divider' }} /> : undefined } }} />;
}

function QuizEditor({ c, setC, tf, ro, limits }: { c: ArbQuizConfig; setC: (f: (x: ArbQuizConfig) => ArbQuizConfig) => void; tf: TF; ro: boolean; limits: ArbRewardedList['limits'] }) {
  const set = <K extends keyof ArbQuizConfig>(k: K, v: ArbQuizConfig[K]) => setC((x) => ({ ...x, [k]: v }));
  const setQ = (i: number, f: (q: ArbQuizQuestion) => ArbQuizQuestion) => setC((x) => ({ ...x, questions: x.questions.map((q, k) => (k === i ? f(q) : q)) }));
  return (
    <Stack spacing={2}>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} select label="Quando exibir o quiz" value={c.quiz_wait_ad_ready} onChange={(e) => set('quiz_wait_ad_ready', e.target.value as '0' | '1')}>
          <MenuItem value="0">Na hora (recomendado)</MenuItem><MenuItem value="1">Só com o anúncio pronto</MenuItem></TextField></Grid>
      </Grid>
      <Typography variant="h3">Perguntas ({c.questions.length} de {limits.maxQuestions})</Typography>
      {c.questions.map((q, i) => (
        <Card key={q.id} variant="outlined"><CardContent>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
            <TextField {...tf} label={`Pergunta ${i + 1}`} value={q.question} onChange={(e) => setQ(i, (x) => ({ ...x, question: e.target.value }))}
              helperText={`${[...q.question].length}/${limits.maxQuestionLength}`} />
            {!ro && <Tooltip title="Remover pergunta"><span><IconButton disabled={c.questions.length <= 1}
              onClick={() => setC((x) => ({ ...x, questions: x.questions.filter((_, k) => k !== i).map((y) => ({ ...y, alternatives: y.alternatives.map((a) => (a.goto === q.id ? { ...a, goto: '' } : a)) })) }))}>
              <DeleteOutlineRoundedIcon /></IconButton></span></Tooltip>}
          </Stack>
          <Stack spacing={1} sx={{ mt: 1, pl: { sm: 2 } }}>
            {q.alternatives.map((a, k) => (
              <Grid container spacing={1} key={a.id} sx={{ alignItems: 'center' }}>
                <Grid size={{ xs: 12, sm: 5 }}><TextField {...tf} label={`Alternativa ${k + 1}`} value={a.text}
                  onChange={(e) => setQ(i, (x) => ({ ...x, alternatives: x.alternatives.map((y, m) => (m === k ? { ...y, text: e.target.value } : y)) }))} /></Grid>
                <Grid size={{ xs: 10, sm: a.goto === 'url' ? 3 : 6 }}><TextField {...tf} select label="Depois desta resposta" value={a.goto} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
                  onChange={(e) => setQ(i, (x) => ({ ...x, alternatives: x.alternatives.map((y, m) => (m === k ? { ...y, goto: e.target.value, url: e.target.value === 'url' ? y.url : '' } : y)) }))}>
                  <MenuItem value="">{i === c.questions.length - 1 ? 'Finalizar (destino padrão)' : 'Próxima pergunta'}</MenuItem>
                  {c.questions.map((o, n) => (n !== i ? <MenuItem key={o.id} value={o.id}>Ir para a pergunta {n + 1}</MenuItem> : null))}
                  <MenuItem value="end">Finalizar (destino padrão)</MenuItem>
                  <MenuItem value="url">Finalizar num link</MenuItem>
                </TextField></Grid>
                {a.goto === 'url' && <Grid size={{ xs: 10, sm: 3 }}><TextField {...tf} label="Link" placeholder="https://…" value={a.url}
                  onChange={(e) => setQ(i, (x) => ({ ...x, alternatives: x.alternatives.map((y, m) => (m === k ? { ...y, url: e.target.value } : y)) }))} /></Grid>}
                {!ro && <Grid size={{ xs: 2, sm: 1 }}><IconButton size="small" disabled={q.alternatives.length <= 1} aria-label="Remover alternativa"
                  onClick={() => setQ(i, (x) => ({ ...x, alternatives: x.alternatives.filter((_, m) => m !== k) }))}><DeleteOutlineRoundedIcon fontSize="small" /></IconButton></Grid>}
              </Grid>
            ))}
            {!ro && <Box><Button size="small" startIcon={<AddRoundedIcon />} disabled={q.alternatives.length >= limits.maxAlternatives}
              onClick={() => setQ(i, (x) => ({ ...x, alternatives: [...x.alternatives, { id: newId('a', c.questions), text: '', goto: '', url: '' }] }))}>Alternativa</Button></Box>}
          </Stack>
        </CardContent></Card>
      ))}
      {!ro && <Box><Button startIcon={<AddRoundedIcon />} disabled={c.questions.length >= limits.maxQuestions}
        onClick={() => setC((x) => ({ ...x, questions: [...x.questions, { id: newId('q', x.questions), question: '', alternatives: [{ id: newId('a', x.questions), text: '', goto: '', url: '' }] }] }))}>Pergunta</Button></Box>}

      <Typography variant="h3">Textos</Typography>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Mensagem de carregamento" value={c.message_loading} onChange={(e) => set('message_loading', e.target.value)} /></Grid>
        <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Mensagem do anúncio" value={c.message_view_ad} onChange={(e) => set('message_view_ad', e.target.value)} /></Grid>
        <Grid size={{ xs: 12, sm: 8 }}><TextField {...tf} label="Mensagem da tela final" value={c.message_congratulation} onChange={(e) => set('message_congratulation', e.target.value)} /></Grid>
        <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="Botão da tela final" value={c.button_text_congratulation} onChange={(e) => set('button_text_congratulation', e.target.value)} /></Grid>
      </Grid>

      <Typography variant="h3">Destino</Typography>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} select label="Destino padrão" value={c.quiz_destination_mode} onChange={(e) => set('quiz_destination_mode', e.target.value as 'link' | 'replace')}>
          <MenuItem value="link">Link fixo</MenuItem><MenuItem value="replace">Substituir trecho da URL atual</MenuItem></TextField></Grid>
        {c.quiz_destination_mode === 'link'
          ? <Grid size={{ xs: 12, sm: 8 }}><TextField {...tf} label="Link de destino" placeholder="Vazio: o visitante continua na LP" value={c.quiz_destination_link} onChange={(e) => set('quiz_destination_link', e.target.value)} /></Grid>
          : <>
            <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} label="Trecho a buscar" value={c.quiz_url_search} onChange={(e) => set('quiz_url_search', e.target.value)} /></Grid>
            <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} label="Substituir por" placeholder="(vazio = remover)" value={c.quiz_url_replace} onChange={(e) => set('quiz_url_replace', e.target.value)} /></Grid>
          </>}
      </Grid>

      <Typography variant="h3">Cores (em branco = padrão da Publeno)</Typography>
      <Grid container spacing={1.5}>
        {([['color_button', 'Botão'], ['color_text_button', 'Texto do botão'], ['color_quiz_background', 'Fundo do card'],
          ['color_quiz_overlay', 'Fundo da tela'], ['color_quiz_progress', 'Barra de progresso'], ['color_quiz_text', 'Texto da pergunta']] as const).map(([k, label]) => (
          <Grid key={k} size={{ xs: 6, sm: 4, md: 2 }}><ColorField tf={tf} label={label} value={c[k]} onChange={(v) => set(k, v)} /></Grid>
        ))}
      </Grid>
    </Stack>
  );
}

/** 0.18.90 · campo de lista (uma linha por item) dos modelos do card */
function LinesField({ tf, label, value, max, chars, onChange }: { tf: TF; label: string; value: string[]; max: number; chars: number; onChange: (v: string[]) => void }) {
  return <TextField {...tf} multiline minRows={2} label={label} value={(value ?? []).join('\n')} onChange={(e) => onChange(e.target.value.split('\n').slice(0, max))}
    helperText={`Um item por linha: até ${max}, com até ${chars} caracteres. Em branco = texto do modelo (em português).`} />;
}

function CardEditor({ c, set, tf }: { c: ArbCardConfig; set: (p: Partial<ArbCardConfig>) => void; tf: TF }) {
  const theme = CARD_THEMES.find((t) => t.value === (c.card_theme ?? '')) ?? CARD_THEMES[0];
  const uses = (f: (typeof theme.fields)[number]) => theme.fields.includes(f);
  return (
    <Stack spacing={2}>
      <Typography variant="h3">Modelo do card</Typography>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 12, sm: 5 }}><TextField {...tf} select label="Modelo" value={c.card_theme ?? ''} slotProps={{ select: { displayEmpty: true }, inputLabel: { shrink: true } }}
          onChange={(e) => set({ card_theme: e.target.value as ArbCardConfig['card_theme'] })}
          helperText={theme.risky ? 'Parece prêmio, promessa ou interface: evite em vagas e benefícios.' : 'O desenho do card enquanto o anúncio carrega.'}>
          {CARD_THEMES.map((t) => <MenuItem key={t.value || 'default'} value={t.value}>{t.label}{t.risky ? ' ⚠' : ''}</MenuItem>)}</TextField></Grid>
        {c.card_theme && <Grid size={{ xs: 6, sm: 3 }}><ColorField tf={tf} label="Cor de destaque" value={c.color_accent ?? ''} onChange={(v) => set({ color_accent: v })} /></Grid>}
        {uses('color_backdrop') && <Grid size={{ xs: 6, sm: 3 }}><ColorField tf={tf} label="Cor do fundo" value={c.color_backdrop ?? ''} onChange={(v) => set({ color_backdrop: v })} /></Grid>}
        {uses('kicker') && <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Sobretítulo" value={c.kicker ?? ''} onChange={(e) => set({ kicker: e.target.value })}
          helperText={`${[...(c.kicker ?? '')].length}/40 · em branco = texto do modelo (em português)`} /></Grid>}
        {uses('highlight_word') && <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Palavra destacada" value={c.highlight_word ?? ''} onChange={(e) => set({ highlight_word: e.target.value })}
          helperText="Uma palavra do título" /></Grid>}
        {uses('chat_messages') && <Grid size={12}><LinesField tf={tf} label="Mensagens da conversa" value={c.chat_messages} max={2} chars={120} onChange={(v) => set({ chat_messages: v })} /></Grid>}
        {uses('step_labels') && <Grid size={12}><LinesField tf={tf} label="Etapas" value={c.step_labels} max={3} chars={40} onChange={(v) => set({ step_labels: v })} /></Grid>}
        {uses('question_options') && <Grid size={12}><LinesField tf={tf} label="Opções da pergunta" value={c.question_options} max={3} chars={60} onChange={(v) => set({ question_options: v })} /></Grid>}
      </Grid>
      <Typography variant="h3">Onde o card aparece</Typography>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 12, sm: 5 }}><TextField {...tf} label="Elemento (seletor CSS)" value={c.element_custom} onChange={(e) => set({ element_custom: e.target.value })}
          helperText='"body" = página inteira; ".entry-content" = o artigo' /></Grid>
        <Grid size={{ xs: 6, sm: 3 }}><TextField {...tf} type="number" label="Recuo do topo (%)" value={c.element_custom_offset}
          onChange={(e) => set({ element_custom_offset: Math.max(0, Math.min(100, Math.round(Number(e.target.value) || 0))) })} slotProps={{ htmlInput: { min: 0, max: 100 } }} /></Grid>
        <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} select label="Travar rolagem" value={c.element_custom_lock_scroll} onChange={(e) => set({ element_custom_lock_scroll: e.target.value as '0' | '1' })}>
          <MenuItem value="0">Não travar (recomendado)</MenuItem><MenuItem value="1">Travar enquanto o card estiver na tela</MenuItem></TextField></Grid>
      </Grid>
      <Typography variant="h3">Textos do card</Typography>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 12, sm: 8 }}><TextField {...tf} label="Título" value={c.title} onChange={(e) => set({ title: e.target.value })} helperText={`${[...c.title].length} caracteres (ideal: até 70)`} /></Grid>
        <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} label="Texto do botão" value={c.text_button} onChange={(e) => set({ text_button: e.target.value })} /></Grid>
        <Grid size={12}><TextField {...tf} label="Descrição" value={c.description} onChange={(e) => set({ description: e.target.value })} multiline minRows={2} /></Grid>
        <Grid size={{ xs: 12, sm: 5 }}><TextField {...tf} label="Texto do carregamento" value={c.message_loading} onChange={(e) => set({ message_loading: e.target.value })} /></Grid>
        <Grid size={{ xs: 12, sm: 5 }}><TextField {...tf} label="Mensagem do anúncio" value={c.message_view_ad} onChange={(e) => set({ message_view_ad: e.target.value })} /></Grid>
        <Grid size={{ xs: 12, sm: 2 }}><TextField {...tf} label="Ícone (emoji)" value={c.icon} onChange={(e) => set({ icon: e.target.value, icon_type: e.target.value.trim() ? 'emoji' : '' })} /></Grid>
      </Grid>
      <Typography variant="h3">Aparência</Typography>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 6, sm: 3 }}><TextField {...tf} select label="Tamanho do botão" value={c.button_size} onChange={(e) => set({ button_size: e.target.value as ArbCardConfig['button_size'] })}>
          <MenuItem value="normal">Normal</MenuItem><MenuItem value="large">Grande</MenuItem><MenuItem value="full">Largura total</MenuItem></TextField></Grid>
        <Grid size={{ xs: 6, sm: 3 }}><TextField {...tf} select label="Cantos do botão" value={c.button_shape} onChange={(e) => set({ button_shape: e.target.value as ArbCardConfig['button_shape'] })}>
          <MenuItem value="rounded">Arredondados</MenuItem><MenuItem value="square">Retos</MenuItem></TextField></Grid>
        <Grid size={{ xs: 6, sm: 3 }}><TextField {...tf} select label="Contorno do botão" value={c.button_border} onChange={(e) => set({ button_border: e.target.value as '0' | '1' })}>
          <MenuItem value="0">Sem contorno</MenuItem><MenuItem value="1">Com contorno</MenuItem></TextField></Grid>
        {c.button_border === '1' && <Grid size={{ xs: 6, sm: 3 }}><ColorField tf={tf} label="Cor do contorno" value={c.button_border_color} onChange={(v) => set({ button_border_color: v })} /></Grid>}
        {([['element_custom_background', 'Fundo do bloco'], ['color_button', 'Botão'], ['color_text_button', 'Texto do botão'], ['color_title', 'Título'],
          ['color_description', 'Descrição'], ['color_ad_message', 'Mensagem do anúncio']] as const).map(([k, label]) => (
          <Grid key={k} size={{ xs: 6, sm: 4, md: 2 }}><ColorField tf={tf} label={label} value={c[k]} onChange={(v) => set({ [k]: v } as Partial<ArbCardConfig>)} /></Grid>
        ))}
      </Grid>
    </Stack>
  );
}

function OwnEditor({ c, set, tf, html, copy }: { c: ArbOwnConfig; set: (p: Partial<ArbOwnConfig>) => void; tf: TF; html: string | null; copy: (v: string) => void }) {
  return (
    <Stack spacing={2}>
      <Alert severity="info" variant="outlined">
        Na Publeno, este gatilho só tem nome, segmentação, status e frequência. O que faz o anúncio abrir é o botão abaixo,
        publicado na LP com a classe <code>swp-run-rewarded</code>.
      </Alert>
      <Typography variant="h3">Botão na LP</Typography>
      <Grid container spacing={1.5}>
        <Grid size={{ xs: 12, sm: 5 }}><TextField {...tf} label="Texto do botão" value={c.pluto_label} onChange={(e) => set({ pluto_label: e.target.value })} helperText="Ex.: See open cleaning jobs" /></Grid>
        <Grid size={{ xs: 12, sm: 7 }}><TextField {...tf} select label="Onde colocar" value={c.pluto_placement} onChange={(e) => set({ pluto_placement: e.target.value as ArbOwnConfig['pluto_placement'] })}>
          <MenuItem value="more_link">No link para o “algo a mais” (ex.: ver vagas da área)</MenuItem>
          <MenuItem value="after_intro">Logo depois da introdução</MenuItem><MenuItem value="end">No fim do conteúdo</MenuItem></TextField></Grid>
        <Grid size={12}><TextField {...tf} label="Link do botão (opcional)" placeholder="https://… (vazio = não sai da página)" value={c.pluto_href} onChange={(e) => set({ pluto_href: e.target.value })} /></Grid>
      </Grid>
      {html && <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Box component="code" sx={{ p: 1, borderRadius: 1, bgcolor: 'action.hover', flex: 1, wordBreak: 'break-all', fontSize: 13 }}>{html}</Box>
        <IconButton aria-label="Copiar HTML" onClick={() => copy(html)}><ContentCopyRoundedIcon fontSize="small" /></IconButton>
      </Stack>}
      {html && <Typography variant="caption" color="text.secondary">HTML da versão salva. Cole no bloco “HTML personalizado” do WordPress, no lugar indicado.</Typography>}
    </Stack>
  );
}

function StatusButtons({ status, auto, busy, hasErrors, go }: { status: ArbQuizStatus; auto: boolean; busy: boolean; hasErrors: boolean; go: (s: ArbQuizStatus, msg: string) => void }): ReactNode {
  const why = hasErrors ? 'Corrija os problemas antes' : '';
  switch (status) {
    case 'draft': return <Button variant="contained" disabled={busy || hasErrors} title={why} onClick={() => go('review', auto ? 'Pronto para o envio à Publeno.' : 'Enviado para configuração na Publeno.')}>{auto ? 'Marcar como pronto' : 'Enviar para configurar na Publeno'}</Button>;
    case 'review': return <>
      <Button disabled={busy} onClick={() => go('draft', 'Voltou para rascunho.')}>Voltar para rascunho</Button>
      <Button variant="contained" color="success" disabled={busy || hasErrors} title={why} onClick={() => go('active', '')}>{auto ? 'Ativar na Publeno' : 'Confirmar ativo na Publeno'}</Button>
    </>;
    case 'active': return <Button color="warning" disabled={busy} onClick={() => go('archived', auto ? 'Bloco arquivado e desligado na Publeno.' : 'Bloco arquivado. Lembre de desativar o bloco no painel da Publeno.')}>Arquivar</Button>;
    case 'archived': return <Button disabled={busy} onClick={() => go('draft', 'Voltou para rascunho.')}>Voltar para rascunho</Button>;
  }
}

/** Campos que no painel da Publeno são seletores (escolher a opção, não colar texto). */
const SELECT_KEYS = new Set(['trigger', 'quiz_wait_ad_ready', 'segmentation_pages', 'page_type', 'device', 'element_custom_lock_scroll', 'status', 'frequency',
  'button_size', 'button_shape', 'button_border', 'show_modal_close_button', 'show_later_button', 'show_policy_links', 'quiz_lead', 'icon_type', 'quiz_destination_mode', 'pluto_placement',
  'card_theme', 'video_max_duration']);

/**
 * 0.18.46 · Roteiro em cards, um por seção da tela Configurar Rewarded Video: cada campo com o valor e o botão de copiar
 * (texto) ou a opção a escolher (seletor). O que já foi copiado fica marcado para a pessoa saber onde parou.
 */
function SheetCards({ rows, copy }: { rows: ArbRewardedBlock['sheet']; copy: (v: string) => void }) {
  const [done, setDone] = useState<Set<number>>(new Set());
  const mark = (i: number) => setDone((d) => new Set(d).add(i));
  const sections: { name: string; items: { r: ArbRewardedBlock['sheet'][number]; i: number }[] }[] = [];
  rows.forEach((r, i) => {
    const last = sections[sections.length - 1];
    if (last && last.name === r.section) last.items.push({ r, i }); else sections.push({ name: r.section, items: [{ r, i }] });
  });
  return (
    <Stack spacing={1.25}>
      {sections.map((sec) => (
        <Card key={sec.name + sec.items[0].i} variant="outlined">
          <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
            <Typography variant="subtitle2" sx={{ mb: 0.75 }}>{sec.name}</Typography>
            <Stack spacing={0.75}>
              {sec.items.map(({ r, i }) => {
                const isSelect = SELECT_KEYS.has(r.key);
                const value = r.value.replace(/ {3}→ .*$/, '');
                const route = r.value.match(/ {3}(→ .*)$/)?.[1];
                return (
                  <Stack key={i} direction="row" spacing={1} sx={{ alignItems: 'flex-start', opacity: done.has(i) ? 0.55 : 1 }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="caption" color="text.secondary" component="div">{r.field}</Typography>
                      {isSelect
                        ? <Typography variant="body2">Escolha: <b>{r.value}</b></Typography>
                        : <Box sx={{ px: 1, py: 0.5, borderRadius: 1, bgcolor: 'action.hover', wordBreak: 'break-word', fontFamily: r.key === 'pluto_html' ? 'monospace' : undefined, fontSize: 14 }}>
                            {value || <Typography variant="caption" color="text.secondary">(deixe vazio)</Typography>}
                          </Box>}
                      {route && <Typography variant="caption" color="text.secondary">No fluxograma, esta resposta leva {route.replace(/^→ /, 'para ')}</Typography>}
                    </Box>
                    {!isSelect && value && (
                      <Tooltip title={done.has(i) ? 'Copiado' : 'Copiar'}>
                        <IconButton size="small" aria-label={`Copiar ${r.field}`} onClick={() => { copy(value); mark(i); }}>
                          {done.has(i) ? <CheckRoundedIcon fontSize="small" color="success" /> : <ContentCopyRoundedIcon fontSize="small" />}
                        </IconButton>
                      </Tooltip>
                    )}
                  </Stack>
                );
              })}
            </Stack>
          </CardContent>
        </Card>
      ))}
    </Stack>
  );
}

/* ───────── 0.18.63 · LPs em teste · 0.18.81: LP única com o A/B da Publeno + página do Elemento próprio, uma campanha por página ───────── */
const LP_TEST_STATUS: Record<ArbLpTest['status'], { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' }> = {
  testing: { label: 'Em teste', color: 'info' }, approved: { label: 'Aprovada', color: 'success' }, discarded: { label: 'Descartada', color: 'error' },
  expired: { label: 'Expirada (sem gasto)', color: 'warning' }, cancelled: { label: 'Cancelada', color: 'default' },
};
const variantName = (v: ArbLpVariant) => (v.seq === 1 && v.trigger !== 'element_custom_user' ? 'LP (A/B do rewarded)'
  : v.trigger === 'quiz' ? (v.quizQuestions ? `Quiz ${v.quizQuestions}p` : 'Quiz') : v.trigger === 'element_custom' ? 'Card' : 'Botão do site');
const AB_RUN_STATUS: Record<ArbLpAbRun['status'], { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' }> = {
  preparing: { label: 'preparando', color: 'warning' }, running: { label: 'no ar', color: 'info' }, applied: { label: 'vencedora aplicada', color: 'success' },
  stopped: { label: 'encerrado', color: 'default' }, failed: { label: 'falhou', color: 'error' },
};
const AB_DIM: Record<string, string> = { formato: 'formato', copy: 'copy', cores: 'cores', estrutura: 'estrutura', posicao: 'posição', icone: 'ícone' };
/** 0.18.81 · um experimento do A/B da LP: versões com sessões, RPM por mil sessões e chance de ser a melhor. */
function LpAbRun({ r }: { r: ArbLpAbRun }) {
  const st = AB_RUN_STATUS[r.status];
  return (
    <Box sx={{ mt: 0.75, minWidth: 0 }}>
      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Typography variant="caption" sx={{ fontWeight: 600 }}>A/B {r.cycle === 1 ? 'ciclo 1 (LP nova)' : 'ciclo 2 (LP aprovada)'}</Typography>
        <Chip size="small" variant="outlined" color={st.color} label={`${st.label}${r.winnerArm != null && r.arms[r.winnerArm] ? `: ${r.arms[r.winnerArm].name}` : ''}`} />
        {r.experimentId && <Typography variant="caption" color="text.secondary">experimento #{r.experimentId}</Typography>}
        {r.syncedAt && <Typography variant="caption" color="text.secondary">atualizado {relTime(r.syncedAt)}</Typography>}
        {r.error && <Typography variant="caption" color="error" title={r.error}>{r.error.slice(0, 80)}{r.error.length > 80 ? '…' : ''}</Typography>}
      </Stack>
      <Stack direction="row" spacing={0.75} useFlexGap sx={{ mt: 0.5, flexWrap: 'wrap' }}>{r.arms.map((a, i) => {
        const x = r.results?.[String(i)];
        const rpm = x && x.sessions > 0 ? (x.revenueUsd / x.sessions) * 1000 : null;
        return (
          <Chip key={i} size="small" variant={r.winnerArm === i ? 'filled' : 'outlined'} color={r.winnerArm === i ? 'success' : 'default'}
            label={`${i === 0 ? 'controle' : a.name} · ${TRIGGER_SHORT[a.trigger]}${x ? ` · ${x.sessions.toLocaleString('pt-BR')} sess.` : ''}${rpm != null ? ` · US$ ${rpm.toFixed(2)}` : ''}${x?.probBest != null ? ` · ${(x.probBest * 100).toFixed(0)}%` : ''}`}
            title={[i === 0 ? `Controle: ${a.name}` : null, a.dims.length ? `Muda: ${a.dims.map((d) => AB_DIM[d] ?? d).join(', ')}` : null, a.hypothesis || null].filter(Boolean).join(' · ') || undefined} />
        );
      })}</Stack>
    </Box>
  );
}
function variantState(v: ArbLpVariant): { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' } {
  if (v.status === 'launched') return v.metaCampaignId ? { label: `campanha ${v.metaCampaignId}`, color: 'success' } : { label: v.taskStatus === 'review' ? 'anúncios em revisão' : v.taskStatus === 'failed' ? 'campanha falhou' : 'campanha na fila', color: v.taskStatus === 'failed' ? 'error' : 'info' };
  if (v.status === 'pending') return { label: 'preparando página e bloco', color: 'default' };
  if (v.status === 'failed') return { label: 'falhou', color: 'error' };
  if (v.status === 'skipped') return { label: 'sem campanha', color: 'default' };
  return v.blockStatus === 'active' ? { label: 'pronta (bloco ativo)', color: 'success' } : { label: 'bloco aguardando a Publeno', color: 'warning' };
}
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dm = (iso: string | null) => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : '—');

export function LpTestsCard({ tests, siteId, isSuperAdmin, onMsg }: { tests: ArbLpTest[]; siteId: string; isSuperAdmin: boolean; onMsg: (m: string) => void }) {
  const act = useAdminMutation(agencyApi.lpTestAction, [qk.agencyActivity(siteId)]);
  const [cancel, setCancel] = useState<ArbLpTest | null>(null);
  // 0.18.92 · A/B do rewarded gerado à mão quando o agente não criou
  const ab = useAdminMutation(agencyApi.lpRewardedAb, [qk.agencyActivity(siteId)]);
  const [abFor, setAbFor] = useState<ArbLpTest | null>(null);
  const genAb = (t: ArbLpTest) => ab.mutate(t.id, {
    onSuccess: (r) => onMsg(r.warning ?? `A/B da LP "${t.title}" no ar na Publeno (experimento #${r.experimentId}, ${r.arms.length} versões: ${r.arms.join('; ')}).`),
    onError: (e) => onMsg(errMsg(e, 'Não foi possível gerar o A/B.')),
  });
  const abLive = (t: ArbLpTest) => (t.ab ?? []).some((r) => r.status === 'preparing' || r.status === 'running');
  const run = (t: ArbLpTest, action: 'restart' | 'cancel') => act.mutate({ id: t.id, action }, {
    onSuccess: () => onMsg(action === 'restart' ? `Teste da LP "${t.title}" reiniciado: a primeira campanha é criada no próximo dia de trabalho (domingo a quinta) com a página pronta e começa no dia seguinte.` : `Teste da LP "${t.title}" encerrado: nenhuma campanha nova será aberta para ela.`),
    onError: (e) => onMsg(errMsg(e, 'Não foi possível alterar o teste.')),
  });
  return (
    <Card><CardContent>
      <Typography variant="h3" sx={{ mb: 0.5 }}>LPs em teste</Typography>
      <Typography variant="caption" component="div" sx={{ mb: 1 }}>
        Cada LP nova fica uma semana em teste com uma campanha por página: a própria LP, com o A/B da Publeno (bloco atual, o outro formato e versões de copy, cores e estrutura), e uma segunda página
        só do Botão do meu site. Campanha nova para a mesma página só quando o Otimizador encerrou a anterior, num dia de campanha (domingo a quinta) dentro da janela. No fim, ROI da LP ≥ ROI mínimo do site → aprovada
        (e abre o ciclo 2 do A/B, com mais versões); abaixo → descartada. A página do Botão do meu site recebe noindex e canonical para a LP original e volta a rascunho no fim do teste se não tiver campanha ativa.
      </Typography>
      {!tests.length ? <Typography variant="caption">Nenhuma LP em teste ainda: o teste abre quando uma LP nova é publicada.</Typography> : (
        <Stack spacing={1.25} divider={<Divider flexItem />}>{tests.map((t) => {
          const n = t.status === 'testing' ? t.numbers : t.result;
          return (
            <Box key={t.id} sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip size="small" variant="outlined" label={LP_TEST_STATUS[t.status].label} color={LP_TEST_STATUS[t.status].color} />
                <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}><a href={t.lpUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit' }}>{t.title}</a></Typography>
                <Typography variant="caption" color="text.secondary">
                  {t.startedOn ? `janela ${dm(t.startedOn)} a ${dm(t.endsOn)}` : 'aguardando a primeira campanha'}
                  {n ? ` · ROI ${n.roiPct == null ? '—' : `${n.roiPct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`} · gasto ${brl(n.spendBrl)} · receita ${brl(n.revenueBrl)}` : ''}
                </Typography>
                {isSuperAdmin && t.status === 'expired' && <Button size="small" disabled={act.isPending} onClick={() => run(t, 'restart')}>Reiniciar teste</Button>}
                {isSuperAdmin && t.status === 'testing' && <Button size="small" color="inherit" disabled={act.isPending} onClick={() => setCancel(t)}>Encerrar teste</Button>}
                {t.inCycle && <Chip size="small" color="info" variant="outlined" label="no ciclo de LPs" />}
                {isSuperAdmin && t.status !== 'cancelled' && !abLive(t) && <Button size="small" disabled={ab.isPending} onClick={() => setAbFor(t)}
                  startIcon={ab.isPending && ab.variables === t.id ? <CircularProgress size={14} /> : undefined}>Gerar teste A/B na Publeno</Button>}
              </Stack>
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ mt: 0.75, flexWrap: 'wrap' }}>{t.variants.map((v) => {
                const st = variantState(v);
                return (
                  <Chip key={v.id} size="small" variant="outlined" color={st.color}
                    label={`${v.seq}. ${variantName(v)} · ${st.label}${(v.campaigns ?? 0) > 1 ? ` · ${v.campaigns} campanhas` : ''}${v.launchedOn ? ` · ${dm(v.launchedOn)}` : ''}${v.retiredAt ? ' · em rascunho' : ''}${v.seq > 1 && v.seoStatus === 'ok' ? ' · noindex' : ''}`}
                    title={[v.error, v.lpUrl, v.seq > 1 && v.seoStatus && v.seoStatus !== 'ok' ? `SEO: ${v.seoStatus === 'unsupported' ? 'sem o plugin Sepe noindex/canonical pages, Rank Math ou Yoast: página indexável' : `noindex/canonical não confirmado (${v.seoNote ?? ''})`}` : null,
                      v.retiredAt ? 'Voltou a rascunho no fim do teste (sem campanha ativa)' : null].filter(Boolean).join(' · ') || undefined} />
                );
              })}</Stack>
              {(t.ab ?? []).map((r) => <LpAbRun key={r.id} r={r} />)}
              {!abLive(t) && t.abError && <Typography variant="caption" component="div" color="warning.main" sx={{ mt: 0.75, overflowWrap: 'anywhere' }}>
                A/B do rewarded não saiu ({new Date(t.abError.at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}): {t.abError.message}</Typography>}
            </Box>
          );
        })}</Stack>
      )}
      <ConfirmDialog open={!!abFor} title="Gerar o A/B do rewarded na Publeno?" confirmLabel="Gerar e iniciar" busy={ab.isPending}
        onClose={() => setAbFor(null)} onConfirm={() => { if (abFor) { onMsg(`Gerando o A/B de "${abFor.title}": a IA prepara as versões e o experimento é criado na Publeno. Pode levar alguns minutos; não feche esta página.`); genAb(abFor); } setAbFor(null); }}>
        As versões de "{abFor?.title ?? ''}" são geradas com a IA (formato, copy, modelo do card, saída e vídeo) e o experimento já começa a dividir o tráfego da LP na Publeno.
        Se a LP usa o Botão do meu site, o quiz ou o card dela é ligado no lugar (o A/B da Publeno só testa esses dois), e o botão no texto da LP deixa de abrir o anúncio.
        Pode levar alguns minutos.
      </ConfirmDialog>
      <ConfirmDialog open={!!cancel} title="Encerrar o teste da LP?" confirmLabel="Encerrar teste" busy={act.isPending}
        onClose={() => setCancel(null)} onConfirm={() => { if (cancel) run(cancel, 'cancel'); setCancel(null); }}>
        "{cancel?.title ?? ''}" não recebe mais campanhas de teste. As campanhas que já existem seguem com o Otimizador.
      </ConfirmDialog>
    </CardContent></Card>
  );
}
