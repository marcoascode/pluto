import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogContent, DialogTitle, Divider, IconButton, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography, useMediaQuery, type Theme } from '@mui/material';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import ReplayRoundedIcon from '@mui/icons-material/ReplayRounded';
import { Fragment, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyActivity } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ConfirmDialog, ErrorBox } from '@/components/ui/States';
import type { ArbAgentEvent, ArbAgentJob, ArbLpTest, ArbLpVariant, ArbOptimizerAction, ArbTask, ArbTaskStatus } from '@/types/api';
import { errMsg } from './shared';

/**
 * 0.18.39 · Atividade dos agentes de um site (dentro de /agencia/sites/:id).
 * Orquestrador (a cada 15 min) e Otimizador (a cada hora) rodam no agendador; aqui ficam a fila de tarefas que o
 * Orquestrador abriu, o que cada agente decidiu e as ações do Otimizador na Meta.
 * 0.18.56 · fica na aba "Atividade dos agentes" do site, em cartões separados: agentes, o que aguarda revisão, fila,
 * ações do Otimizador e registro de decisões.
 */
const AGENT_LABEL: Record<string, string> = { orchestrator: 'Orquestrador', optimizer: 'Otimizador', 'media-buyer': 'Gestor de mídia', 'risk-guardian': 'Guardião de risco', content: 'Cadeia de conteúdo', writer: 'Redator', 'keyword-research': 'Pesquisa de palavras-chave' };
const TASK_STATUS: Record<ArbTaskStatus, { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' }> = {
  pending: { label: 'Na fila', color: 'warning' }, in_progress: { label: 'Em andamento', color: 'info' }, review: { label: 'Aguardando revisão', color: 'warning' }, done: { label: 'Concluída', color: 'success' },
  failed: { label: 'Falhou', color: 'error' }, cancelled: { label: 'Cancelada', color: 'default' },
};
const LEVEL: Record<ArbAgentEvent['level'], { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' }> = {
  info: { label: 'info', color: 'default' }, action: { label: 'ação', color: 'success' }, warn: { label: 'aviso', color: 'warning' }, error: { label: 'erro', color: 'error' },
};
const ACTION_LABEL: Record<ArbOptimizerAction['action'], string> = {
  pause_ad: 'Anúncio pausado', end_campaign: 'Campanha encerrada', scale_up: 'Orçamento aumentado', scale_revert: 'Orçamento de volta ao anterior', scale_pause: 'Escala pausada', scale_duplicate: 'Campanha duplicada',
};
const JOB_LABEL: Record<ArbAgentJob['id'], string> = { 'agency.orchestrator': 'Orquestrador', 'agency.optimizer': 'Otimizador', 'agency.media-buyer': 'Gestor de mídia', 'agency.risk-guardian': 'Guardião de risco', 'agency.content': 'Cadeia de conteúdo' };
/** 0.18.58 · o que cada tipo de tarefa entrega; tarefa encerrada sem isso pode rodar de novo (mesma regra do servidor). */
const OUTCOME: Record<ArbTask['kind'], [key: string, missing: string]> = {
  new_test: ['metaCampaignId', 'sem campanha criada'], new_lp: ['url', 'sem LP publicada'], new_topic: ['chosen', 'sem pauta escolhida'],
};
const delivered = (t: ArbTask) => t.status === 'done' && !!t.result && OUTCOME[t.kind][0] in t.result;
const canRerun = (t: ArbTask) => ['failed', 'cancelled', 'done'].includes(t.status) && !delivered(t);
const fmtDate = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function AgencyActivity({ siteId, siteActive }: { siteId: string; siteActive: boolean }) {
  const { isSuperAdmin } = useAuth();
  const { data, error, refetch, isLoading } = useAgencyActivity(siteId);
  const [msg, setMsg] = useState('');
  const inv = [qk.agencyActivity(siteId)];
  const run = useAdminMutation(agencyApi.runAgent, inv);
  const setTask = useAdminMutation(agencyApi.setTaskStatus, inv);
  const topic = useAdminMutation(agencyApi.requestTopic, inv);
  const doTopic = () => topic.mutate({ siteId, needed: 1 }, {
    onSuccess: (r) => { setMsg(`Pesquisa de pauta pedida (tarefa #${r.taskId}). A cadeia de conteúdo já começou: a pauta escolhida e a LP aparecem na fila em alguns minutos.`); setTimeout(() => refetch(), 5000); },
    onError: (e) => setMsg(errMsg(e, 'Não foi possível pedir a pauta.')),
  });

  const doRun = (job: ArbAgentJob['id']) => run.mutate(job, {
    onSuccess: () => { setMsg('Execução iniciada. A atividade atualiza em instantes.'); setTimeout(() => refetch(), 5000); },
    onError: (e) => setMsg(errMsg(e, 'Não foi possível iniciar.')),
  });
  const doTask = (t: ArbTask, status: Exclude<ArbTaskStatus, 'failed' | 'review'>) => setTask.mutate({ id: t.id, status }, { onError: (e) => setMsg(errMsg(e, 'Não foi possível alterar a tarefa.')) });
  const rerun = useAdminMutation(agencyApi.rerunTask, inv);
  const doRerun = (t: ArbTask) => rerun.mutate(t.id, {
    onSuccess: () => { setMsg(`Tarefa #${t.id} de volta à fila. O agente já começou: o resultado aparece aqui em alguns minutos.`); setTimeout(() => refetch(), 5000); },
    onError: (e) => setMsg(errMsg(e, 'Não foi possível rodar a tarefa de novo.')),
  });
  // "Concluir" fecha a tarefa sem o agente entregar: pede confirmação
  const [closing, setClosing] = useState<ArbTask | null>(null);

  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (isLoading || !data) return <Card><CardContent><CircularProgress size={20} /></CardContent></Card>;
  const inReview = data.tasks.filter((t) => t.status === 'review');
  const others = data.tasks.filter((t) => t.status !== 'review');
  const table = { siteId, isSuperAdmin, busy: setTask.isPending || rerun.isPending, onTask: (t: ArbTask, st: Exclude<ArbTaskStatus, 'failed' | 'review'>) => (st === 'done' ? setClosing(t) : doTask(t, st)), onRerun: doRerun, onMsg: setMsg };

  return (
    <Stack spacing={1.75}>
      {!siteActive && <Alert severity="info" variant="outlined">O site não está em operação: os agentes não agem nele.</Alert>}
      {msg && <Alert severity="info" variant="outlined" onClose={() => setMsg('')}>{msg}</Alert>}

      <Card><CardContent>
        <Typography variant="h3" sx={{ mb: 0.5 }}>Agentes</Typography>
        <Typography variant="caption" component="div" sx={{ mb: 1.5 }}>
          Quando cada agente rodou e o que encontrou. Regras e parâmetros em <Box component={RouterLink} to="/agencia/skills" sx={{ color: 'inherit' }}>Skills dos agentes</Box>.
        </Typography>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
          {data.jobs.map((j) => (
            <Box key={j.id} sx={{ flex: { md: '1 1 220px' }, border: 1, borderColor: 'divider', borderRadius: 1, p: 1.25, minWidth: 0 }}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{JOB_LABEL[j.id]}</Typography>
                {isSuperAdmin && <Button size="small" startIcon={<PlayArrowRoundedIcon />} disabled={run.isPending || !j.enabled} onClick={() => doRun(j.id)}>Rodar agora</Button>}
              </Stack>
              <Typography variant="caption" component="div">
                {!j.enabled ? 'Desligado no agendador.' : `A cada ${j.everyMinutes} min · última execução ${j.lastRunAt ? relTime(j.lastRunAt) : 'ainda não houve'}${j.lastStatus === 'failed' ? ' (falhou)' : ''}`}
              </Typography>
              {j.lastMessage && <Typography variant="caption" component="div" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{j.lastMessage}</Typography>}
              {j.id === 'agency.content' && isSuperAdmin && siteActive && <Button size="small" variant="outlined" sx={{ mt: 0.75 }} disabled={topic.isPending || !j.enabled} onClick={doTopic}>{topic.isPending ? 'Pedindo…' : 'Pedir pauta agora'}</Button>}
            </Box>
          ))}
        </Stack>
      </CardContent></Card>

      {inReview.length > 0 && <Card sx={{ borderColor: 'warning.main' }}><CardContent>
        <Typography variant="h3" sx={{ mb: 0.5 }}>Aguardando sua revisão ({inReview.length})</Typography>
        <Typography variant="caption" component="div" sx={{ mb: 1 }}>LPs para publicar no WordPress e anúncios para publicar na Meta. Nada vai ao ar sem a sua aprovação.</Typography>
        <TaskTable tasks={inReview} {...table} />
      </CardContent></Card>}

      <LpTestsCard tests={data.lpTests ?? []} siteId={siteId} isSuperAdmin={isSuperAdmin} onMsg={setMsg} />

      <Card><CardContent>
        <Typography variant="h3" sx={{ mb: 0.5 }}>Fila de tarefas</Typography>
        <Typography variant="caption" component="div" sx={{ mb: 1 }}>Tarefas que o Orquestrador abriu para os outros agentes (pautas, LPs e testes de campanha).</Typography>
        {!others.length ? <Typography variant="caption">{inReview.length ? 'Nenhuma outra tarefa.' : 'Nenhuma tarefa ainda.'}</Typography> : <TaskTable tasks={others} {...table} />}
      </CardContent></Card>

      <Card><CardContent>
        <Typography variant="h3" sx={{ mb: 0.5 }}>Ações do Otimizador na Meta</Typography>
        <Typography variant="caption" component="div" sx={{ mb: 1 }}>Cortes por custo, anúncios pausados por ROI, campanhas encerradas e escalas, com os números que motivaram cada decisão.</Typography>
        {!data.actions.length ? <Typography variant="caption">Nenhuma ação ainda.</Typography> : (
          <Stack spacing={0.75} divider={<Divider flexItem />}>{data.actions.map((a) => (
            <Box key={a.id}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
                <Chip size="small" variant="outlined" label={ACTION_LABEL[a.action]}
                  color={a.status === 'ok' ? 'success' : a.status === 'failed' ? 'error' : 'default'} />
                {a.status === 'suggested' && <Chip size="small" label="só sugestão" />}
                <Typography variant="caption">{fmtDate(a.createdAt)} · campanha {a.metaCampaignId}{a.metaAdId ? ` · anúncio ${a.metaAdId}` : ''}</Typography>
              </Stack>
              <Typography variant="caption" component="div" sx={{ overflowWrap: 'anywhere' }}>{a.reason}{a.error ? ` · Erro: ${a.error}` : ''}</Typography>
            </Box>
          ))}</Stack>
        )}
      </CardContent></Card>

      <Card><CardContent>
        <Typography variant="h3" sx={{ mb: 0.5 }}>Decisões e avisos</Typography>
        <Typography variant="caption" component="div" sx={{ mb: 1 }}>O registro de cada agente: o que decidiu, o que esperou e o que impediu uma ação.</Typography>
        {!data.events.length ? <Typography variant="caption">Nada registrado ainda. A primeira execução acontece em até 15 minutos depois que o site entra em operação.</Typography> : (
          <Stack spacing={0.75} sx={{ maxHeight: 420, overflowY: 'auto' }}>{data.events.map((e) => (
            <Stack key={e.id} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
              <Chip size="small" variant="outlined" label={LEVEL[e.level].label} color={LEVEL[e.level].color} sx={{ minWidth: 52 }} />
              <Box sx={{ minWidth: 0 }}>
                <Typography variant="caption" component="div" color="text.secondary">{fmtDate(e.createdAt)} · {AGENT_LABEL[e.agent] ?? e.agent}</Typography>
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{e.message}</Typography>
              </Box>
            </Stack>
          ))}</Stack>
        )}
      </CardContent></Card>

      <ConfirmDialog open={!!closing} title={`Concluir a tarefa #${closing?.id ?? ''} à mão?`} busy={setTask.isPending} confirmLabel="Concluir"
        onConfirm={() => { if (closing) doTask(closing, 'done'); setClosing(null); }} onClose={() => setClosing(null)}>
        A tarefa fecha {closing ? OUTCOME[closing.kind][1] : ''} pelo agente. Use só se você mesmo resolveu fora do Pluto. Para o agente fazer o trabalho, deixe a tarefa na fila
        (ou use "Rodar novamente" depois, se ela fechar sem resultado).
      </ConfirmDialog>
    </Stack>
  );
}

/** Tabela de tarefas; a revisão (anúncios ou LP) ocupa uma linha inteira abaixo da tarefa. */
function TaskTable({ tasks, siteId, isSuperAdmin, busy, onTask, onRerun, onMsg }: {
  tasks: ArbTask[]; siteId: string; isSuperAdmin: boolean; busy: boolean;
  onTask: (t: ArbTask, status: Exclude<ArbTaskStatus, 'failed' | 'review'>) => void; onRerun: (t: ArbTask) => void; onMsg: (m: string) => void;
}) {
  return (
    <Box sx={{ overflowX: 'auto' }}><Table size="small">
      <TableHead><TableRow><TableCell>Tarefa</TableCell><TableCell>Agente</TableCell><TableCell>Situação</TableCell><TableCell>Aberta</TableCell>{isSuperAdmin && <TableCell align="right">Ações</TableCell>}</TableRow></TableHead>
      <TableBody>{tasks.map((t) => {
        const open = t.status === 'pending' || t.status === 'in_progress' || t.status === 'review';
        // 0.18.50: a revisão (anúncios ou LP) ocupa uma linha inteira abaixo da tarefa, sem esticar as colunas
        const review = (t.kind === 'new_test' && t.drafts.length > 0) || (t.kind === 'new_lp' && !!t.lp);
        return (
          <Fragment key={t.id}>
          <TableRow sx={review ? { '& > td': { borderBottom: 0 } } : undefined}>
            <TableCell sx={{ minWidth: 260, whiteSpace: 'normal' }}>
              <Typography variant="body2">#{t.id} · {t.title}</Typography>
              <TaskDetail t={t} />
              {t.error && <Typography variant="caption" component="div" color="error" sx={{ overflowWrap: 'anywhere' }}>{t.error}</Typography>}
              {t.result?.metaCampaignId && <Typography variant="caption" component="div" color="success.main">Campanha {t.result.metaCampaignId} · início {t.result.startTime}</Typography>}
            </TableCell>
            <TableCell>{AGENT_LABEL[t.agent] ?? t.agent}</TableCell>
            <TableCell>
              <Chip size="small" label={TASK_STATUS[t.status].label} color={t.status === 'done' && !delivered(t) ? 'warning' : TASK_STATUS[t.status].color} variant="outlined" />
              {t.status === 'done' && !delivered(t) && <Typography variant="caption" component="div" color="warning.main">{OUTCOME[t.kind][1]}</Typography>}
            </TableCell>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(t.createdAt)}</TableCell>
            {isSuperAdmin && <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{open && <>
              {t.status === 'pending' && <Button size="small" disabled={busy} onClick={() => onTask(t, 'in_progress')}>Assumir</Button>}
              {t.status !== 'review' && <Button size="small" color="success" disabled={busy} onClick={() => onTask(t, 'done')}>Concluir</Button>}
              <Button size="small" color="inherit" disabled={busy} onClick={() => onTask(t, 'cancelled')}>Cancelar</Button>
            </>}
              {canRerun(t) && <Button size="small" startIcon={<ReplayRoundedIcon />} disabled={busy} onClick={() => onRerun(t)}>Rodar novamente</Button>}
            </TableCell>}
          </TableRow>
          {review && <TableRow><TableCell colSpan={isSuperAdmin ? 5 : 4} sx={{ pt: 0, whiteSpace: 'normal' }}>
            {/* largura 0 + mínimo 100%: o conteúdo da revisão quebra as linhas em vez de alargar a tabela */}
            <Box sx={{ width: 0, minWidth: '100%' }}>
              {t.kind === 'new_test' ? <AdReview t={t} siteId={siteId} canAct={isSuperAdmin} onMsg={onMsg} /> : <LpReview t={t} siteId={siteId} canAct={isSuperAdmin} onMsg={onMsg} />}
            </Box>
          </TableCell></TableRow>}
          </Fragment>
        );
      })}</TableBody>
    </Table></Box>
  );
}

const CTA_LABEL: Record<string, string> = { LEARN_MORE: 'Saiba mais', SEE_DETAILS: 'Ver detalhes', APPLY_NOW: 'Candidate-se', SIGN_UP: 'Cadastre-se', GET_OFFER: 'Obter oferta', SEE_MORE: 'Ver mais' };

/**
 * 0.18.43 · Revisão dos anúncios gerados pelo Gestor de mídia: cada anúncio entra ou não; "Publicar" cria a campanha na
 * Meta só com os aprovados; "Gerar de novo" descarta todos e devolve a tarefa à fila.
 */
function AdReview({ t, siteId, canAct, onMsg }: { t: ArbTask; siteId: string; canAct: boolean; onMsg: (m: string) => void }) {
  const review = t.status === 'review';
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(t.drafts.filter((d) => d.status !== 'rejected').map((d) => d.id)));
  const inv = [qk.agencyActivity(siteId)];
  const publish = useAdminMutation(agencyApi.publishTask, inv);
  const regen = useAdminMutation(agencyApi.regenerateTask, inv);
  const toggle = (id: string) => setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const shown = review ? t.drafts : t.drafts.filter((d) => d.status === 'approved');
  return (
    <Box sx={{ mt: 1 }}>
      <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
        {shown.map((d) => {
          const on = review ? chosen.has(d.id) : true;
          return (
            <Box key={d.id} sx={{ width: 220, border: 1, borderColor: on ? 'success.main' : 'divider', borderRadius: 1, p: 1, opacity: on ? 1 : 0.55 }}>
              {d.imageUrl && <Box component="img" src={d.imageUrl} alt="" sx={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: 0.5, display: 'block' }} />}
              <Typography variant="caption" component="div" color="text.secondary" sx={{ mt: 0.5 }}>A{d.seq} · {d.angle}</Typography>
              <Typography variant="caption" component="div" sx={{ whiteSpace: 'pre-wrap', maxHeight: 120, overflowY: 'auto' }}>{d.primaryText}</Typography>
              <Typography variant="body2" sx={{ fontWeight: 600 }}>{d.headline}</Typography>
              <Typography variant="caption" component="div" color="text.secondary">{d.description} · botão {CTA_LABEL[d.cta] ?? d.cta}</Typography>
              {review && canAct && <Button size="small" sx={{ mt: 0.5 }} color={on ? 'inherit' : 'success'} onClick={() => toggle(d.id)}>{on ? 'Tirar' : 'Incluir'}</Button>}
            </Box>
          );
        })}
      </Stack>
      {review && canAct && (
        <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center', flexWrap: 'wrap' }} useFlexGap>
          <Button size="small" variant="contained" disabled={!chosen.size || publish.isPending || regen.isPending}
            onClick={() => publish.mutate({ id: t.id, approvedIds: [...chosen] }, {
              onSuccess: (r) => onMsg(`Campanha ${r.metaCampaignId} criada na Meta com ${r.adIds.length} anúncio(s). Início ${r.startTime}.`),
              onError: (e) => onMsg(errMsg(e, 'Não foi possível publicar.')),
            })}>
            {publish.isPending ? 'Publicando…' : `Publicar ${chosen.size} anúncio(s) na Meta`}
          </Button>
          <Button size="small" color="inherit" disabled={publish.isPending || regen.isPending}
            onClick={() => regen.mutate(t.id, { onSuccess: () => onMsg('Anúncios descartados. O Gestor de mídia gera outros em instantes.'), onError: (e) => onMsg(errMsg(e, 'Não foi possível pedir outra geração.')) })}>
            Descartar e gerar de novo
          </Button>
          <Typography variant="caption" color="text.secondary">A campanha é criada ativa, com início na data e hora da tarefa (ou no mesmo horário do próximo dia, se já passou).</Typography>
        </Stack>
      )}
    </Box>
  );
}

/**
 * 0.18.45 · Revisão da LP escrita pela cadeia de conteúdo: prévia isolada (iframe sem scripts), checagem do Editor/QA,
 * "Publicar no WordPress" ou "Reescrever" com observações para o Redator.
 */
function LpReview({ t, siteId, canAct, onMsg }: { t: ArbTask; siteId: string; canAct: boolean; onMsg: (m: string) => void }) {
  const lp = t.lp!;
  const review = t.status === 'review' && lp.status === 'review';
  const [open, setOpen] = useState(false);
  const narrow = useMediaQuery((th: Theme) => th.breakpoints.down('sm'));
  const [notes, setNotes] = useState('');
  const inv = [qk.agencyActivity(siteId)];
  const publish = useAdminMutation(agencyApi.publishLp, inv);
  const rewrite = useAdminMutation(agencyApi.rewriteLp, inv);
  const esc = (x: string) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const doc = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    html{background:#fff}body{font:17px/1.7 Georgia,'Times New Roman',serif;max-width:720px;margin:0 auto;padding:24px 20px 48px;color:#1f2328}
    h1,h2,h3{font-family:system-ui,-apple-system,'Segoe UI',sans-serif;line-height:1.25;color:#111}
    h1{font-size:30px;margin:0 0 8px}h2{font-size:23px;margin:32px 0 10px}h3{font-size:19px;margin:24px 0 8px}
    p{margin:0 0 16px}ul,ol{margin:0 0 16px;padding-left:24px}li{margin:4px 0}a{color:#1565c0}strong{color:#111}
    .meta{font:14px/1.5 system-ui,sans-serif;color:#57606a;margin:0 0 24px;padding-bottom:16px;border-bottom:1px solid #d0d7de}
  </style></head><body><h1>${esc(lp.title)}</h1><div class="meta">/${esc(lp.slug)}/ · ${esc(lp.metaDescription)}</div>${lp.html}</body></html>`;
  return (
    <Box sx={{ mt: 1, border: 1, borderColor: 'divider', borderRadius: 1, p: 1, overflowWrap: 'anywhere' }}>
      <Typography variant="body2" sx={{ fontWeight: 600 }}>{lp.title}</Typography>
      <Typography variant="caption" component="div" color="text.secondary">/{lp.slug}/ · {lp.qa?.words ?? '?'} palavras · {lp.metaDescription}</Typography>
      <Typography variant="caption" component="div">Promessa: {lp.promise}</Typography>
      {lp.extraUrl && <Typography variant="caption" component="div">Algo a mais: {lp.extraLabel} → {lp.extraUrl}</Typography>}
      {lp.angles?.length > 0 && <Typography variant="caption" component="div" color="text.secondary">Ângulos de anúncio: {lp.angles.join(' · ')}</Typography>}
      {lp.qa && <Typography variant="caption" component="div" color={lp.qa.approved ? 'success.main' : 'warning.main'}>
        Editor/QA: {lp.qa.approved ? 'aprovada sem correções' : `corrigiu: ${lp.qa.issues.join('; ')}`}</Typography>}
      {lp.wpUrl && <Typography variant="caption" component="div">Publicada: <a href={lp.wpUrl} target="_blank" rel="noreferrer">{lp.wpUrl}</a>{t.result?.testError ? ` · teste da LP não aberto: ${t.result.testError}` : t.result?.lpTestId ? ` · teste de uma semana #${t.result.lpTestId} (${t.result.variants} variantes)` : t.result?.blockError ? ` · bloco rewarded não gerado: ${t.result.blockError}` : t.result?.blockId ? ' · bloco rewarded aguardando a Publeno' : ''}</Typography>}
      <Button size="small" onClick={() => setOpen(true)}>Ver prévia da LP</Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="md" fullScreen={narrow}>
        <DialogTitle sx={{ pr: 6 }}>Prévia da LP<Typography variant="caption" component="div">Como o texto fica para o leitor (o tema do WordPress muda fontes e cores).</Typography>
          <IconButton aria-label="Fechar" onClick={() => setOpen(false)} sx={{ position: 'absolute', right: 8, top: 8 }}><CloseRoundedIcon /></IconButton></DialogTitle>
        <DialogContent dividers sx={{ p: 0, bgcolor: '#fff' }}>
          <Box component="iframe" title="Prévia da LP" sandbox="" srcDoc={doc} sx={{ display: 'block', width: '100%', height: narrow ? 'calc(100vh - 140px)' : '75vh', border: 0 }} />
        </DialogContent>
      </Dialog>
      {review && canAct && (
        <Stack spacing={1} sx={{ mt: 1 }}>
          <TextField size="small" multiline minRows={1} label="Observações para reescrever (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
          <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
            <Button size="small" variant="contained" disabled={publish.isPending || rewrite.isPending}
              onClick={() => publish.mutate(t.id, { onSuccess: (r) => onMsg(`LP publicada como página: ${r.url}. ${r.lpTestId ? `Teste de uma semana aberto com ${r.variants} variantes (uma por gatilho rewarded). As páginas e os blocos das variantes ficam prontos em alguns minutos; o aviso para configurar na Publeno chega em seguida.` : `O teste da LP não foi aberto (${r.testError}).`}`), onError: (e) => onMsg(errMsg(e, 'Não foi possível publicar.')) })}>
              {publish.isPending ? 'Publicando…' : 'Publicar no WordPress'}
            </Button>
            <Button size="small" color="inherit" disabled={publish.isPending || rewrite.isPending}
              onClick={() => rewrite.mutate({ id: t.id, notes: notes.trim() || undefined }, { onSuccess: () => { setNotes(''); onMsg('LP devolvida ao Redator. A versão nova chega em instantes.'); }, onError: (e) => onMsg(errMsg(e, 'Não foi possível pedir outra versão.')) })}>
              Reescrever
            </Button>
          </Stack>
        </Stack>
      )}
    </Box>
  );
}

/** Resumo do que a tarefa pede (campos do payload que o executor precisa). */
function TaskDetail({ t }: { t: ArbTask }) {
  const p = t.payload ?? {};
  if (t.kind === 'new_test') {
    const cats: string[] = Array.isArray(p.specialAdCategories) ? p.specialAdCategories : [];
    return (
      <Typography variant="caption" component="div" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        {p.variantLabel ? `Dia ${p.testDay ?? '?'}/${p.testDays ?? 7} do teste da LP · variante ${p.variantSeq} (${p.variantLabel}) · ` : ''}{p.lpUrl} · R$ {Number(p.dailyBudgetBrl ?? 0).toFixed(2)}/dia · início {String(p.start?.date ?? '').split('-').reverse().join('/')} às {p.start?.time}
        {' '}· países {(p.countries ?? []).join(', ')}{cats.includes('EMPLOYMENT') ? ' · categoria especial Emprego (idade 18–65+, todos os gêneros)' : ''}
      </Typography>
    );
  }
  if (t.kind === 'new_lp') return <Typography variant="caption" component="div" color="text.secondary">Palavra-chave "{p.keyword}" · {p.searches ?? '?'} buscas/mês · lance de topo até {p.bidHigh ?? '?'} {p.currency ?? ''} · {p.country}</Typography>;
  return <Typography variant="caption" component="div" color="text.secondary">Pautas necessárias: {p.needed ?? 1} · países {(p.countries ?? []).join(', ')}</Typography>;
}

/* ───────── 0.18.63 · LPs em teste (uma semana, uma campanha por dia útil, cada uma num gatilho rewarded) ───────── */
const LP_TEST_STATUS: Record<ArbLpTest['status'], { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' }> = {
  testing: { label: 'Em teste', color: 'info' }, approved: { label: 'Aprovada', color: 'success' }, discarded: { label: 'Descartada', color: 'error' },
  expired: { label: 'Expirada (sem gasto)', color: 'warning' }, cancelled: { label: 'Cancelada', color: 'default' },
};
const variantName = (v: ArbLpVariant) => (v.trigger === 'quiz' ? `Quiz ${v.quizQuestions ?? '?'}p` : v.trigger === 'element_custom' ? 'Card' : 'Elemento próprio');
function variantState(v: ArbLpVariant): { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' } {
  if (v.status === 'launched') return v.metaCampaignId ? { label: `campanha ${v.metaCampaignId}`, color: 'success' } : { label: v.taskStatus === 'review' ? 'anúncios em revisão' : v.taskStatus === 'failed' ? 'campanha falhou' : 'campanha na fila', color: v.taskStatus === 'failed' ? 'error' : 'info' };
  if (v.status === 'pending') return { label: 'preparando página e bloco', color: 'default' };
  if (v.status === 'failed') return { label: 'falhou', color: 'error' };
  if (v.status === 'skipped') return { label: 'sem campanha', color: 'default' };
  return v.blockStatus === 'active' ? { label: 'pronta (bloco ativo)', color: 'success' } : { label: 'configurar bloco na Publeno', color: 'warning' };
}
const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dm = (iso: string | null) => (iso ? iso.split('-').reverse().slice(0, 2).join('/') : '—');

function LpTestsCard({ tests, siteId, isSuperAdmin, onMsg }: { tests: ArbLpTest[]; siteId: string; isSuperAdmin: boolean; onMsg: (m: string) => void }) {
  const act = useAdminMutation(agencyApi.lpTestAction, [qk.agencyActivity(siteId)]);
  const [cancel, setCancel] = useState<ArbLpTest | null>(null);
  const run = (t: ArbLpTest, action: 'restart' | 'cancel') => act.mutate({ id: t.id, action }, {
    onSuccess: () => onMsg(action === 'restart' ? `Teste da LP "${t.title}" reiniciado: a primeira campanha sai no próximo dia útil com variante pronta.` : `Teste da LP "${t.title}" encerrado: nenhuma campanha nova será aberta para ela.`),
    onError: (e) => onMsg(errMsg(e, 'Não foi possível alterar o teste.')),
  });
  return (
    <Card><CardContent>
      <Typography variant="h3" sx={{ mb: 0.5 }}>LPs em teste</Typography>
      <Typography variant="caption" component="div" sx={{ mb: 1 }}>
        Cada LP nova fica uma semana em teste: em cada dia útil ganha uma campanha com criativos novos, numa variante com outro gatilho rewarded
        (quiz de 1, 2 ou 3 perguntas, card ou elemento próprio). No fim, ROI da LP ≥ ROI mínimo do site → aprovada; abaixo → descartada.
        Os blocos das variantes ficam em <Box component={RouterLink} to={`/agencia/sites/${siteId}/rewarded`} sx={{ color: 'inherit' }}>Rewarded das LPs</Box>.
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
              </Stack>
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ mt: 0.75, flexWrap: 'wrap' }}>{t.variants.map((v) => {
                const st = variantState(v);
                return (
                  <Chip key={v.id} size="small" variant="outlined" color={st.color}
                    label={`${v.seq}. ${variantName(v)} · ${st.label}${v.launchedOn ? ` · ${dm(v.launchedOn)}` : ''}`}
                    title={v.error ?? v.lpUrl ?? undefined} />
                );
              })}</Stack>
            </Box>
          );
        })}</Stack>
      )}
      <ConfirmDialog open={!!cancel} title="Encerrar o teste da LP?" confirmLabel="Encerrar teste" busy={act.isPending}
        onClose={() => setCancel(null)} onConfirm={() => { if (cancel) run(cancel, 'cancel'); setCancel(null); }}>
        "{cancel?.title ?? ''}" não recebe mais campanhas de teste. As campanhas que já existem seguem com o Otimizador.
      </ConfirmDialog>
    </CardContent></Card>
  );
}
