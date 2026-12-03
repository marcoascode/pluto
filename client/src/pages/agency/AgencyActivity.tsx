import { Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Divider, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyActivity } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ErrorBox } from '@/components/ui/States';
import type { ArbAgentEvent, ArbAgentJob, ArbOptimizerAction, ArbTask, ArbTaskStatus } from '@/types/api';
import { errMsg } from './shared';

/**
 * 0.18.39 · Atividade dos agentes de um site (dentro de /agencia/sites/:id).
 * Orquestrador (a cada 15 min) e Otimizador (a cada hora) rodam no agendador; aqui ficam a fila de tarefas que o
 * Orquestrador abriu, o que cada agente decidiu e as ações do Otimizador na Meta.
 */
const AGENT_LABEL: Record<string, string> = { orchestrator: 'Orquestrador', optimizer: 'Otimizador', 'media-buyer': 'Gestor de mídia', 'keyword-research': 'Pesquisa de palavras-chave' };
const TASK_STATUS: Record<ArbTaskStatus, { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' }> = {
  pending: { label: 'Na fila', color: 'warning' }, in_progress: { label: 'Em andamento', color: 'info' }, done: { label: 'Concluída', color: 'success' },
  failed: { label: 'Falhou', color: 'error' }, cancelled: { label: 'Cancelada', color: 'default' },
};
const LEVEL: Record<ArbAgentEvent['level'], { label: string; color: 'default' | 'info' | 'success' | 'error' | 'warning' }> = {
  info: { label: 'info', color: 'default' }, action: { label: 'ação', color: 'success' }, warn: { label: 'aviso', color: 'warning' }, error: { label: 'erro', color: 'error' },
};
const ACTION_LABEL: Record<ArbOptimizerAction['action'], string> = {
  pause_ad: 'Anúncio pausado', end_campaign: 'Campanha encerrada', scale_up: 'Orçamento aumentado', scale_revert: 'Orçamento de volta ao anterior', scale_pause: 'Escala pausada', scale_duplicate: 'Campanha duplicada',
};
const fmtDate = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

export function AgencyActivity({ siteId, siteActive }: { siteId: string; siteActive: boolean }) {
  const { isSuperAdmin } = useAuth();
  const { data, error, refetch, isLoading } = useAgencyActivity(siteId);
  const [msg, setMsg] = useState('');
  const inv = [qk.agencyActivity(siteId)];
  const run = useAdminMutation(agencyApi.runAgent, inv);
  const setTask = useAdminMutation(agencyApi.setTaskStatus, inv);

  const doRun = (job: ArbAgentJob['id']) => run.mutate(job, {
    onSuccess: () => { setMsg('Execução iniciada. A atividade atualiza em instantes.'); setTimeout(() => refetch(), 5000); },
    onError: (e) => setMsg(errMsg(e, 'Não foi possível iniciar.')),
  });
  const doTask = (t: ArbTask, status: Exclude<ArbTaskStatus, 'failed'>) => setTask.mutate({ id: t.id, status }, { onError: (e) => setMsg(errMsg(e, 'Não foi possível alterar a tarefa.')) });

  return (
    <Card><CardContent>
      <Typography variant="h3" sx={{ mb: 0.5 }}>Atividade dos agentes</Typography>
      <Typography variant="caption" component="div" sx={{ mb: 1.5 }}>
        O Orquestrador mantém o portfólio de testes do site e abre tarefas para os outros agentes; o Otimizador pausa o anúncio de maior gasto
        e encerra a campanha quando o ROI fica abaixo do mínimo, e escala (aumenta o orçamento ou duplica a campanha) quando o ROI passa do ROI de escala. Parâmetros em <Box component={RouterLink} to="/agencia/skills" sx={{ color: 'inherit' }}>Skills dos agentes</Box>.
      </Typography>
      {!siteActive && <Alert severity="info" variant="outlined" sx={{ mb: 1.5 }}>O site não está em operação: os agentes não agem nele.</Alert>}
      {msg && <Alert severity="info" variant="outlined" onClose={() => setMsg('')} sx={{ mb: 1.5 }}>{msg}</Alert>}
      {error ? <ErrorBox error={error} retry={() => refetch()} /> : isLoading || !data ? <CircularProgress size={20} /> : (
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5}>
            {data.jobs.map((j) => (
              <Box key={j.id} sx={{ flex: 1, border: 1, borderColor: 'divider', borderRadius: 1, p: 1.25, minWidth: 0 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{j.id === 'agency.orchestrator' ? 'Orquestrador' : 'Otimizador'}</Typography>
                  {isSuperAdmin && <Button size="small" startIcon={<PlayArrowRoundedIcon />} disabled={run.isPending || !j.enabled} onClick={() => doRun(j.id)}>Rodar agora</Button>}
                </Stack>
                <Typography variant="caption" component="div">
                  {!j.enabled ? 'Desligado no agendador.' : `A cada ${j.everyMinutes} min · última execução ${j.lastRunAt ? relTime(j.lastRunAt) : 'ainda não houve'}${j.lastStatus === 'failed' ? ' (falhou)' : ''}`}
                </Typography>
                {j.lastMessage && <Typography variant="caption" component="div" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{j.lastMessage}</Typography>}
              </Box>
            ))}
          </Stack>

          <Box>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>Fila de tarefas</Typography>
            {!data.tasks.length ? <Typography variant="caption">Nenhuma tarefa ainda.</Typography> : (
              <Box sx={{ overflowX: 'auto' }}><Table size="small">
                <TableHead><TableRow><TableCell>Tarefa</TableCell><TableCell>Agente</TableCell><TableCell>Situação</TableCell><TableCell>Aberta</TableCell>{isSuperAdmin && <TableCell align="right">Ações</TableCell>}</TableRow></TableHead>
                <TableBody>{data.tasks.map((t) => {
                  const open = t.status === 'pending' || t.status === 'in_progress';
                  return (
                    <TableRow key={t.id}>
                      <TableCell sx={{ minWidth: 220 }}>
                        <Typography variant="body2">#{t.id} · {t.title}</Typography>
                        <TaskDetail t={t} />
                      </TableCell>
                      <TableCell>{AGENT_LABEL[t.agent] ?? t.agent}</TableCell>
                      <TableCell><Chip size="small" label={TASK_STATUS[t.status].label} color={TASK_STATUS[t.status].color} variant="outlined" /></TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(t.createdAt)}</TableCell>
                      {isSuperAdmin && <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{open && <>
                        {t.status === 'pending' && <Button size="small" disabled={setTask.isPending} onClick={() => doTask(t, 'in_progress')}>Assumir</Button>}
                        <Button size="small" color="success" disabled={setTask.isPending} onClick={() => doTask(t, 'done')}>Concluir</Button>
                        <Button size="small" color="inherit" disabled={setTask.isPending} onClick={() => doTask(t, 'cancelled')}>Cancelar</Button>
                      </>}</TableCell>}
                    </TableRow>
                  );
                })}</TableBody>
              </Table></Box>
            )}
          </Box>

          {data.actions.length > 0 && <Box>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>Ações do Otimizador</Typography>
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
          </Box>}

          <Box>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>Decisões e avisos</Typography>
            {!data.events.length ? <Typography variant="caption">Nada registrado ainda. A primeira execução acontece em até 15 minutos depois que o site entra em operação.</Typography> : (
              <Stack spacing={0.75} sx={{ maxHeight: 360, overflowY: 'auto' }}>{data.events.map((e) => (
                <Stack key={e.id} direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                  <Chip size="small" variant="outlined" label={LEVEL[e.level].label} color={LEVEL[e.level].color} sx={{ minWidth: 52 }} />
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="caption" component="div" color="text.secondary">{fmtDate(e.createdAt)} · {AGENT_LABEL[e.agent] ?? e.agent}</Typography>
                    <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{e.message}</Typography>
                  </Box>
                </Stack>
              ))}</Stack>
            )}
          </Box>
        </Stack>
      )}
    </CardContent></Card>
  );
}

/** Resumo do que a tarefa pede (campos do payload que o executor precisa). */
function TaskDetail({ t }: { t: ArbTask }) {
  const p = t.payload ?? {};
  if (t.kind === 'new_test') {
    const cats: string[] = Array.isArray(p.specialAdCategories) ? p.specialAdCategories : [];
    return (
      <Typography variant="caption" component="div" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
        {p.lpUrl} · R$ {Number(p.dailyBudgetBrl ?? 0).toFixed(2)}/dia · início {String(p.start?.date ?? '').split('-').reverse().join('/')} às {p.start?.time}
        {' '}· países {(p.countries ?? []).join(', ')}{cats.includes('EMPLOYMENT') ? ' · categoria especial Emprego (idade 18–65+, todos os gêneros)' : ''}
      </Typography>
    );
  }
  return <Typography variant="caption" component="div" color="text.secondary">Pautas necessárias: {p.needed ?? 1} · países {(p.countries ?? []).join(', ')}</Typography>;
}
