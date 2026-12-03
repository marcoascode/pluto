import { Alert, Box, Button, Card, CardContent, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Grid, IconButton, MenuItem, Snackbar, Stack, Tab, Table, TableBody, TableCell, TableHead, TableRow, Tabs, TextField, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import AutoAwesomeRoundedIcon from '@mui/icons-material/AutoAwesomeRounded';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import InsightsRoundedIcon from '@mui/icons-material/InsightsRounded';
import { useState, type ReactNode } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyQuizzes } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { relTime } from '@/lib/format';
import { ConfirmDialog, ErrorBox, PageHead, PageSkeleton, Tag } from '@/components/ui/States';
import type { ArbQuiz, ArbQuizConfig, ArbQuizList, ArbQuizQuestion, ArbQuizStatus } from '@/types/api';
import { errMsg } from './shared';

/**
 * 0.18.35 · Agência Autônoma → quiz do rewarded de cada LP (/agencia/sites/:id/rewarded).
 * A Publeno ainda não grava o rewarded pela API: o agente (ou um SuperAdmin) monta o quiz aqui, alguém configura no painel
 * da Publeno seguindo a aba "Copiar para a Publeno" e um SuperAdmin confirma quando o bloco está ativo.
 * O funil (rewarded concluído por LP) vem do Journey 360 da Publeno.
 */
const STATUS: Record<ArbQuizStatus, { label: string; tone: 'na' | 'warn' | 'pos' | 'accent' }> = {
  draft: { label: 'Rascunho', tone: 'na' },
  review: { label: 'Configurar na Publeno', tone: 'warn' },
  active: { label: 'Ativo na Publeno', tone: 'pos' },
  archived: { label: 'Arquivado', tone: 'na' },
};
const pct = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(1).replace('.', ',')}%`);

export default function AgencyRewarded() {
  const { id = '' } = useParams();
  const { data, error, refetch } = useAgencyQuizzes(id);
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  return <QuizList siteId={id} data={data} />;
}

function QuizList({ siteId, data }: { siteId: string; data: ArbQuizList }) {
  const { isSuperAdmin } = useAuth();
  const [toast, setToast] = useState('');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const inv = [qk.agencyQuizzes(siteId)];
  const metrics = useAdminMutation(agencyApi.quizMetrics, inv);
  const open = data.quizzes.find((x) => x.id === openId) ?? null;
  const pending = data.quizzes.filter((x) => x.status === 'review').length;

  return (
    <>
      <PageHead crumb={<Box component={RouterLink} to={`/agencia/sites/${siteId}`} sx={{ color: 'inherit' }}>{data.hostname}</Box>} title="Quiz do rewarded"
        sub="Um quiz por landing page: é o gatilho do rewarded, o primeiro bloco que o visitante vê."
        right={<>
          <Button variant="outlined" startIcon={metrics.isPending ? <CircularProgress size={16} /> : <InsightsRoundedIcon />} disabled={metrics.isPending || !data.quizzes.length}
            onClick={() => metrics.mutate(siteId, {
              onSuccess: (r) => setToast(`Funil atualizado: ${r.found} de ${r.updated} LPs com dados no Journey 360 (últimos 7 dias).`),
              onError: (e) => setToast(errMsg(e, 'Não foi possível ler o Journey 360 da Publeno.')),
            })}>Atualizar funil</Button>
          {isSuperAdmin && <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={() => setCreating(true)}>Novo quiz</Button>}
        </>} />

      <Alert severity="info" variant="outlined" sx={{ mb: 1.75 }}>
        A Publeno ainda não aceita gravar o rewarded pela API. O caminho é: <b>Rascunho</b> (IA ou manual) → <b>Configurar na Publeno</b> (alguém cria o bloco
        no painel da Publeno, em Domínio → Rewarded, seguindo a aba “Copiar para a Publeno”) → <b>Ativo na Publeno</b> (um SuperAdmin confirma). A campanha da LP
        só deve ser criada com o quiz ativo.
      </Alert>
      {pending > 0 && <Alert severity="warning" sx={{ mb: 1.75 }}>{pending === 1 ? '1 quiz aguarda' : `${pending} quizzes aguardam`} configuração no painel da Publeno.</Alert>}

      <Card><CardContent sx={{ p: 0, '&:last-child': { pb: 0 } }}>
        {!data.quizzes.length
          ? <Typography sx={{ p: 2.5 }} color="text.secondary">Nenhum quiz ainda. {isSuperAdmin ? 'Use “Novo quiz” e informe a URL da LP.' : ''}</Typography>
          : <Box sx={{ overflowX: 'auto' }}><Table size="small">
            <TableHead><TableRow>
              <TableCell>LP</TableCell><TableCell>Situação</TableCell><TableCell>Origem</TableCell><TableCell align="right">Perguntas</TableCell>
              <TableCell align="right">Pageviews</TableCell><TableCell align="right">Rewarded concluído</TableCell><TableCell>Atualizado</TableCell>
            </TableRow></TableHead>
            <TableBody>
              {data.quizzes.map((x) => (
                <TableRow key={x.id} hover sx={{ cursor: 'pointer', opacity: x.status === 'archived' ? 0.6 : 1 }} onClick={() => setOpenId(x.id)}>
                  <TableCell sx={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{x.lpPath}</TableCell>
                  <TableCell><Stack direction="row" spacing={0.75}><Tag tone={STATUS[x.status].tone}>{STATUS[x.status].label}</Tag>
                    {x.check.errors.length > 0 && <Tag tone="neg">{x.check.errors.length} problema{x.check.errors.length > 1 ? 's' : ''}</Tag>}</Stack></TableCell>
                  <TableCell>{x.source === 'ai' ? `IA${x.skillVersion ? ` · Skill v${x.skillVersion}` : ''}` : 'Manual'}</TableCell>
                  <TableCell align="right">{x.config.questions.length}</TableCell>
                  <TableCell align="right">{x.metrics ? (x.metrics.found ? x.metrics.pageViews.toLocaleString('pt-BR') : 'sem dados') : '—'}</TableCell>
                  <TableCell align="right">{pct(x.metrics?.rewardedCompletionPct)}</TableCell>
                  <TableCell>{relTime(x.updatedAt)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></Box>}
      </CardContent></Card>

      {creating && <CreateDialog siteId={siteId} onClose={() => setCreating(false)} onCreated={(q) => { setCreating(false); setOpenId(q.id); }} />}
      {open && <QuizDialog key={`${open.id}-${open.updatedAt}`} quiz={open} siteId={siteId} limits={data.limits} onClose={() => setOpenId(null)} toast={setToast} />}
      <Snackbar open={!!toast} autoHideDuration={6000} onClose={() => setToast('')} message={toast} />
    </>
  );
}

function CreateDialog({ siteId, onClose, onCreated }: { siteId: string; onClose: () => void; onCreated: (q: ArbQuiz) => void }) {
  const [lpUrl, setLpUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState('');
  const inv = [qk.agencyQuizzes(siteId)];
  const gen = useAdminMutation(agencyApi.generateQuiz, inv);
  const blank = useAdminMutation(agencyApi.createQuiz, inv);
  const busy = gen.isPending || blank.isPending;
  const fail = (e: unknown) => setErr(errMsg(e, 'Não foi possível criar o quiz.'));
  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth>
      <DialogTitle>Novo quiz do rewarded</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField label="URL da LP" placeholder="https://…" value={lpUrl} onChange={(e) => setLpUrl(e.target.value)} autoFocus fullWidth size="small"
            helperText="Página já publicada, no domínio do site. O quiz fica preso a este caminho." />
          <TextField label="Observações para a IA (opcional)" value={notes} onChange={(e) => setNotes(e.target.value)} fullWidth size="small" multiline minRows={2}
            helperText="Ex.: ângulo do anúncio que leva a esta LP. A IA segue a Skill “Configurador do rewarded”." />
          {err && <Alert severity="error">{err}</Alert>}
          {gen.isPending && <Alert severity="info" icon={<CircularProgress size={18} />}>Lendo a LP e gerando o quiz com a chave do Claude do site…</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button disabled={busy || !lpUrl.trim()} onClick={() => { setErr(''); blank.mutate({ siteId, lpUrl: lpUrl.trim() }, { onSuccess: onCreated, onError: fail }); }}>Em branco</Button>
        <Button variant="contained" startIcon={<AutoAwesomeRoundedIcon />} disabled={busy || !lpUrl.trim()}
          onClick={() => { setErr(''); gen.mutate({ siteId, lpUrl: lpUrl.trim(), notes: notes.trim() || undefined }, { onSuccess: onCreated, onError: fail }); }}>Gerar com IA</Button>
      </DialogActions>
    </Dialog>
  );
}

const ALPHA = 'abcdefghijklmnopqrstuvwxyz0123456789';
function newId(prefix: 'q' | 'a', qs: ArbQuizQuestion[]) {
  const taken = new Set(qs.flatMap((q) => [q.id, ...q.alternatives.map((a) => a.id)]));
  for (;;) { let s = prefix; for (let i = 0; i < 6; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)]; if (!taken.has(s)) return s; }
}

function QuizDialog({ quiz, siteId, limits, onClose, toast }: { quiz: ArbQuiz; siteId: string; limits: ArbQuizList['limits']; onClose: () => void; toast: (m: string) => void }) {
  const { isSuperAdmin } = useAuth();
  const ro = !isSuperAdmin || quiz.status === 'archived';
  const [tab, setTab] = useState<'edit' | 'sheet'>(quiz.status === 'review' ? 'sheet' : 'edit');
  const [c, setC] = useState<ArbQuizConfig>(quiz.config);
  const [del, setDel] = useState(false);
  const [confirmActive, setConfirmActive] = useState(false);
  const inv = [qk.agencyQuizzes(siteId)];
  const save = useAdminMutation(agencyApi.saveQuiz, inv);
  const status = useAdminMutation(agencyApi.setQuizStatus, inv);
  const regen = useAdminMutation(agencyApi.generateQuiz, inv);
  const remove = useAdminMutation(agencyApi.deleteQuiz, inv);
  const dirty = JSON.stringify(c) !== JSON.stringify(quiz.config);
  const busy = save.isPending || status.isPending || regen.isPending || remove.isPending;
  const set = <K extends keyof ArbQuizConfig>(k: K, v: ArbQuizConfig[K]) => setC((x) => ({ ...x, [k]: v }));
  const setQ = (i: number, f: (q: ArbQuizQuestion) => ArbQuizQuestion) => setC((x) => ({ ...x, questions: x.questions.map((q, k) => (k === i ? f(q) : q)) }));
  const fail = (m: string) => (e: unknown) => toast(errMsg(e, m));
  const doSave = () => save.mutate({ id: quiz.id, config: c }, { onSuccess: () => toast(quiz.status === 'active' ? 'Salvo. Como o quiz estava ativo, voltou para “Configurar na Publeno”.' : 'Quiz salvo.'), onError: fail('Não foi possível salvar.') });
  const doStatus = (s: ArbQuizStatus, msg: string) => status.mutate({ id: quiz.id, status: s }, { onSuccess: () => toast(msg), onError: fail('Não foi possível mudar a situação.') });
  const tf = { size: 'small' as const, fullWidth: true, disabled: ro };
  const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => toast('Copiado.')).catch(() => toast('Não foi possível copiar.')); };

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="lg" fullWidth>
      <DialogTitle>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <span>{quiz.lpPath}</span><Tag tone={STATUS[quiz.status].tone}>{STATUS[quiz.status].label}</Tag>
        </Stack>
        <Typography variant="caption" color="text.secondary" component="div">
          <Box component="a" href={quiz.lpUrl} target="_blank" rel="noreferrer" sx={{ color: 'inherit' }}>{quiz.lpUrl}</Box>
          {quiz.source === 'ai' && ` · gerado pela IA${quiz.skillVersion ? ` (Skill v${quiz.skillVersion})` : ''}`}
          {quiz.activatedAt && ` · confirmado ativo ${relTime(quiz.activatedAt)}${quiz.activatedBy ? ` por ${quiz.activatedBy}` : ''}`}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
          <Tab value="edit" label="Quiz" />
          <Tab value="sheet" label="Copiar para a Publeno" />
        </Tabs>

        {quiz.aiRationale && tab === 'edit' && <Alert severity="info" variant="outlined" sx={{ mb: 1.5 }}>IA: {quiz.aiRationale}</Alert>}
        {quiz.check.errors.length > 0 && <Alert severity="error" sx={{ mb: 1.5 }}><b>A Publeno recusaria este quiz:</b><br />{quiz.check.errors.join(' · ')}</Alert>}
        {quiz.check.warnings.length > 0 && <Alert severity="warning" variant="outlined" sx={{ mb: 1.5 }}>{quiz.check.warnings.join(' · ')}</Alert>}
        {dirty && <Alert severity="info" sx={{ mb: 1.5 }}>Alterações não salvas: a conferência e o roteiro valem para a versão salva.</Alert>}
        {quiz.metrics && <Alert severity={quiz.metrics.found ? 'success' : 'info'} variant="outlined" sx={{ mb: 1.5 }}>
          {quiz.metrics.found
            ? <>Journey 360 ({quiz.metrics.period.start} a {quiz.metrics.period.end}): {quiz.metrics.pageViews.toLocaleString('pt-BR')} pageviews · rewarded concluído {pct(quiz.metrics.rewardedCompletionPct)} · rolagem média {pct(quiz.metrics.avgScrollPct)}</>
            : <>Sem dados desta LP no Journey 360 entre {quiz.metrics.period.start} e {quiz.metrics.period.end}{quiz.metrics.truncated ? ' (a Publeno só devolve as 500 páginas mais vistas)' : ''}.</>}
          {quiz.metricsAt && <Typography variant="caption" component="span"> · lido {relTime(quiz.metricsAt)}</Typography>}
        </Alert>}

        {tab === 'edit' ? (
          <Stack spacing={2}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 6 }}><TextField {...tf} label="Nome do bloco na Publeno" value={c.config_name} onChange={(e) => set('config_name', e.target.value)} /></Grid>
              <Grid size={{ xs: 6, sm: 3 }}><TextField {...tf} select label="Status" value={c.status} onChange={(e) => set('status', e.target.value as ArbQuizConfig['status'])}>
                <MenuItem value="1">Ativo</MenuItem><MenuItem value="0">Inativo</MenuItem></TextField></Grid>
              <Grid size={{ xs: 6, sm: 3 }}><TextField {...tf} select label="Quando exibir o quiz" value={c.quiz_wait_ad_ready} onChange={(e) => set('quiz_wait_ad_ready', e.target.value as '0' | '1')}>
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

            <Typography variant="h3">Destino e exibição</Typography>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 4 }}><TextField {...tf} select label="Destino padrão" value={c.quiz_destination_mode} onChange={(e) => set('quiz_destination_mode', e.target.value as 'link' | 'replace')}>
                <MenuItem value="link">Link fixo</MenuItem><MenuItem value="replace">Substituir trecho da URL atual</MenuItem></TextField></Grid>
              {c.quiz_destination_mode === 'link'
                ? <Grid size={{ xs: 12, sm: 8 }}><TextField {...tf} label="Link de destino" placeholder="Vazio: o visitante continua na LP" value={c.quiz_destination_link} onChange={(e) => set('quiz_destination_link', e.target.value)} /></Grid>
                : <>
                  <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} label="Trecho a buscar" value={c.quiz_url_search} onChange={(e) => set('quiz_url_search', e.target.value)} /></Grid>
                  <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} label="Substituir por" placeholder="(vazio = remover)" value={c.quiz_url_replace} onChange={(e) => set('quiz_url_replace', e.target.value)} /></Grid>
                </>}
              <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} select label="Dispositivo" value={c.device} onChange={(e) => set('device', e.target.value as ArbQuizConfig['device'])}>
                <MenuItem value="all">Todos</MenuItem><MenuItem value="desktop">Desktop</MenuItem><MenuItem value="smartphone">Mobile</MenuItem></TextField></Grid>
              <Grid size={{ xs: 6, sm: 4 }}><TextField {...tf} select label="Frequência" value={c.frequency} onChange={(e) => set('frequency', e.target.value as ArbQuizConfig['frequency'])}>
                <MenuItem value="0">A cada carregamento</MenuItem><MenuItem value="1">1 minuto</MenuItem><MenuItem value="5">5 minutos</MenuItem>
                <MenuItem value="10">10 minutos</MenuItem><MenuItem value="30">30 minutos</MenuItem><MenuItem value="60">1 hora</MenuItem></TextField></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField size="small" fullWidth label="Páginas (segmentação “Somente”)" value={quiz.lpPath} disabled /></Grid>
            </Grid>

            <Typography variant="h3">Cores (em branco = padrão da Publeno)</Typography>
            <Grid container spacing={1.5}>
              {([['color_button', 'Botão'], ['color_text_button', 'Texto do botão'], ['color_quiz_background', 'Fundo do card'],
                ['color_quiz_overlay', 'Fundo da tela'], ['color_quiz_progress', 'Barra de progresso'], ['color_quiz_text', 'Texto da pergunta']] as const).map(([k, label]) => (
                <Grid key={k} size={{ xs: 6, sm: 4, md: 2 }}><TextField {...tf} label={label} placeholder="#RRGGBB" value={c[k]} onChange={(e) => set(k, e.target.value.trim())}
                  slotProps={{ input: { startAdornment: /^#[0-9a-fA-F]{6}$/.test(c[k]) ? <Box sx={{ width: 14, height: 14, borderRadius: 0.5, bgcolor: c[k], mr: 1, flex: 'none', border: 1, borderColor: 'divider' }} /> : undefined } }} /></Grid>
              ))}
            </Grid>
          </Stack>
        ) : (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              No painel da Publeno: Domínio → <b>Rewarded</b> → adicionar bloco. Preencha os campos abaixo, na ordem. As perguntas vão no editor do quiz
              (“Criar perguntas” / fluxograma). Depois de salvar lá, volte aqui e use <b>Confirmar ativo na Publeno</b>.
            </Typography>
            <Box sx={{ overflowX: 'auto' }}><Table size="small">
              <TableHead><TableRow><TableCell>Seção</TableCell><TableCell>Campo</TableCell><TableCell>Valor</TableCell><TableCell /></TableRow></TableHead>
              <TableBody>
                {quiz.sheet.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{r.section}</TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>{r.field}</TableCell>
                    <TableCell sx={{ wordBreak: 'break-word' }}>{r.value || <Typography variant="caption" color="text.secondary">(vazio)</Typography>}</TableCell>
                    <TableCell padding="checkbox">{r.value && <IconButton size="small" aria-label="Copiar" onClick={() => copy(r.value.replace(/ {3}→ .*$/, ''))}><ContentCopyRoundedIcon fontSize="small" /></IconButton>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></Box>
            <Box><Button size="small" startIcon={<ContentCopyRoundedIcon />} onClick={() => copy(JSON.stringify(quiz.publenoPayload, null, 2))}>Copiar JSON do bloco (formato da Publeno)</Button></Box>
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        {isSuperAdmin && (quiz.status === 'draft' || quiz.status === 'archived') && <Button color="error" disabled={busy} onClick={() => setDel(true)}>Apagar</Button>}
        {isSuperAdmin && quiz.status !== 'archived' && <Button startIcon={regen.isPending ? <CircularProgress size={16} /> : <AutoAwesomeRoundedIcon />} disabled={busy || dirty}
          title={dirty ? 'Salve ou descarte as alterações antes' : 'Substitui o quiz por uma nova versão da IA'}
          onClick={() => regen.mutate({ siteId, quizId: quiz.id }, { onSuccess: () => toast('Quiz refeito pela IA.'), onError: fail('Não foi possível refazer com a IA.') })}>Refazer com IA</Button>}
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose} disabled={busy}>Fechar</Button>
        {isSuperAdmin && quiz.status !== 'archived' && <Button variant="outlined" disabled={!dirty || busy} onClick={doSave}>{save.isPending ? 'Salvando…' : 'Salvar'}</Button>}
        {isSuperAdmin && <StatusButtons status={quiz.status} busy={busy || dirty} hasErrors={quiz.check.errors.length > 0}
          go={(s, msg) => (s === 'active' ? setConfirmActive(true) : doStatus(s, msg))} />}
      </DialogActions>

      <ConfirmDialog open={confirmActive} title="Confirmar ativo na Publeno" confirmLabel="Confirmar" danger={false} busy={status.isPending}
        onClose={() => setConfirmActive(false)} onConfirm={() => { setConfirmActive(false); doStatus('active', 'Quiz confirmado como ativo na Publeno.'); }}>
        Confirme que o bloco “{quiz.config.config_name}” foi salvo no painel da Publeno com estes valores, com segmentação “Somente” em {quiz.lpPath} e status Ativo.
        A partir daqui a LP pode receber campanha.
      </ConfirmDialog>
      <ConfirmDialog open={del} title="Apagar quiz" busy={remove.isPending} onClose={() => setDel(false)}
        onConfirm={() => remove.mutate(quiz.id, { onSuccess: () => { setDel(false); toast('Quiz apagado.'); onClose(); }, onError: fail('Não foi possível apagar.') })}>
        O quiz de {quiz.lpPath} será apagado. Isto não mexe no painel da Publeno.
      </ConfirmDialog>
    </Dialog>
  );
}

function StatusButtons({ status, busy, hasErrors, go }: { status: ArbQuizStatus; busy: boolean; hasErrors: boolean; go: (s: ArbQuizStatus, msg: string) => void }): ReactNode {
  const why = hasErrors ? 'Corrija os problemas antes' : '';
  switch (status) {
    case 'draft': return <Button variant="contained" disabled={busy || hasErrors} title={why} onClick={() => go('review', 'Enviado para configuração na Publeno.')}>Enviar para configurar na Publeno</Button>;
    case 'review': return <>
      <Button disabled={busy} onClick={() => go('draft', 'Voltou para rascunho.')}>Voltar para rascunho</Button>
      <Button variant="contained" color="success" disabled={busy || hasErrors} title={why} onClick={() => go('active', '')}>Confirmar ativo na Publeno</Button>
    </>;
    case 'active': return <Button color="warning" disabled={busy} onClick={() => go('archived', 'Quiz arquivado. Lembre de desativar o bloco no painel da Publeno.')}>Arquivar</Button>;
    case 'archived': return <Button disabled={busy} onClick={() => go('draft', 'Voltou para rascunho.')}>Voltar para rascunho</Button>;
  }
}
