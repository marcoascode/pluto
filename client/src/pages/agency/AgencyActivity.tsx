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
const AGENT_LABEL: Record<string, string> = { orchestrator: 'Orquestrador', optimizer: 'Otimizador', 'media-buyer': 'Gestor de mídia', 'risk-guardian': 'Guardião de risco', 'keyword-research': 'Pesquisa de palavras-chave' };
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
const JOB_LABEL: Record<ArbAgentJob['id'], string> = { 'agency.orchestrator': 'Orquestrador', 'agency.optimizer': 'Otimizador', 'agency.media-buyer': 'Gestor de mídia', 'agency.risk-guardian': 'Guardião de risco' };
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
  const doTask = (t: ArbTask, status: Exclude<ArbTaskStatus, 'failed' | 'review'>) => setTask.mutate({ id: t.id, status }, { onError: (e) => setMsg(errMsg(e, 'Não foi possível alterar a tarefa.')) });

  return (
    <Card><CardContent>
      <Typography variant="h3" sx={{ mb: 0.5 }}>Atividade dos agentes</Typography>
      <Typography variant="caption" component="div" sx={{ mb: 1.5 }}>
        O Orquestrador mantém o portfólio de testes do site e abre tarefas para os outros agentes; o Gestor de mídia escreve os anúncios, gera as imagens e, depois da sua aprovação, cria a campanha na Meta; o Otimizador pausa o anúncio de maior gasto
        e encerra a campanha quando o ROI fica abaixo do mínimo, e escala (aumenta o orçamento ou duplica a campanha) quando o ROI passa do ROI de escala. Parâmetros em <Box component={RouterLink} to="/agencia/skills" sx={{ color: 'inherit' }}>Skills dos agentes</Box>.
      </Typography>
      {!siteActive && <Alert severity="info" variant="outlined" sx={{ mb: 1.5 }}>O site não está em operação: os agentes não agem nele.</Alert>}
      {msg && <Alert severity="info" variant="outlined" onClose={() => setMsg('')} sx={{ mb: 1.5 }}>{msg}</Alert>}
      {error ? <ErrorBox error={error} retry={() => refetch()} /> : isLoading || !data ? <CircularProgress size={20} /> : (
        <Stack spacing={2}>
          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
            {data.jobs.map((j) => (
              <Box key={j.id} sx={{ flex: '1 1 220px', border: 1, borderColor: 'divider', borderRadius: 1, p: 1.25, minWidth: 0 }}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{JOB_LABEL[j.id]}</Typography>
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
                  const open = t.status === 'pending' || t.status === 'in_progress' || t.status === 'review';
                  return (
                    <TableRow key={t.id}>
                      <TableCell sx={{ minWidth: 220 }}>
                        <Typography variant="body2">#{t.id} · {t.title}</Typography>
                        <TaskDetail t={t} />
                        {t.error && <Typography variant="caption" component="div" color="error" sx={{ overflowWrap: 'anywhere' }}>{t.error}</Typography>}
                        {t.result?.metaCampaignId && <Typography variant="caption" component="div" color="success.main">Campanha {t.result.metaCampaignId} · início {t.result.startTime}</Typography>}
                        {t.kind === 'new_test' && t.drafts.length > 0 && <AdReview t={t} siteId={siteId} canAct={isSuperAdmin} onMsg={setMsg} />}
                      </TableCell>
                      <TableCell>{AGENT_LABEL[t.agent] ?? t.agent}</TableCell>
                      <TableCell><Chip size="small" label={TASK_STATUS[t.status].label} color={TASK_STATUS[t.status].color} variant="outlined" /></TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(t.createdAt)}</TableCell>
                      {isSuperAdmin && <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{open && <>
                        {t.status === 'pending' && <Button size="small" disabled={setTask.isPending} onClick={() => doTask(t, 'in_progress')}>Assumir</Button>}
                        {t.status !== 'review' && <Button size="small" color="success" disabled={setTask.isPending} onClick={() => doTask(t, 'done')}>Concluir</Button>}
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
