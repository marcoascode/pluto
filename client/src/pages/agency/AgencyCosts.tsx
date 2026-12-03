import { Alert, Box, Button, Card, CardContent, CardHeader, CircularProgress, Grid, LinearProgress, MenuItem, Snackbar, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TablePagination, TableRow, TextField, Tooltip, Typography } from '@mui/material';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyCostCalls, useAgencyCosts } from '@/hooks/queries';
import { agencyApi } from '@/lib/api/endpoints';
import { qk } from '@/lib/api/keys';
import { ddmm, int, money, relTime } from '@/lib/format';
import { DailyChart, useChartHeight } from '@/components/charts/Charts';
import { ErrorBox, PageHead, PageSkeleton, Stat } from '@/components/ui/States';
import type { ArbCosts } from '@/types/api';
import { errMsg, StatusTag } from './shared';

/**
 * 0.18.31 · Agência Autônoma → Despesas de API (/agencia/despesas).
 * Custo do Claude por site, lido na Anthropic pela chave exclusiva de cada site (job agency.costs, a cada 6 h).
 * Valores em USD, dias em UTC. O mês atual é comparado com o teto mensal de IA do cadastro do site.
 * 0.18.37: duas tabelas — Sites (despesa por site no período) e Detalhamento das despesas (cada chamada de API do site
 * escolhido, paginada em 10/20/50/100 linhas).
 */
type Range = 'month' | 'prev' | '30d';
const RANGES: [Range, string][] = [['month', 'Mês atual'], ['prev', 'Mês anterior'], ['30d', 'Últimos 30 dias']];
const iso = (d: Date) => d.toISOString().slice(0, 10);
function period(r: Range): { from: string; to: string } {
  const n = new Date();
  const y = n.getUTCFullYear(), m = n.getUTCMonth();
  if (r === 'prev') return { from: iso(new Date(Date.UTC(y, m - 1, 1))), to: iso(new Date(Date.UTC(y, m, 0))) };
  if (r === '30d') return { from: iso(new Date(Date.UTC(y, m, n.getUTCDate() - 29))), to: iso(n) };
  return { from: iso(new Date(Date.UTC(y, m, 1))), to: iso(n) };
}
const usd = (v: number | null | undefined) => money(v, 'USD');
/** chamadas isoladas custam frações de centavo: 4 casas abaixo de US$ 1 */
const usd4 = (v: number | null | undefined) => money(v, 'USD', v != null && Math.abs(v) < 1 ? 4 : 2);
const PAGE_SIZES = [10, 20, 50, 100];
const dateTime = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function AgencyCosts() {
  const [range, setRange] = useState<Range>('month');
  const { from, to } = useMemo(() => period(range), [range]);
  const { data, error, refetch } = useAgencyCosts(from, to);
  const { isSuperAdmin } = useAuth();
  const [toast, setToast] = useState('');
  const sync = useAdminMutation(agencyApi.syncCosts, [qk.agency]);
  const doSync = () => sync.mutate(undefined, {
    onSuccess: () => { setToast('Leitura do custo iniciada. Os valores aparecem aqui em alguns instantes.'); setTimeout(() => refetch(), 8000); },
    onError: (e) => setToast(errMsg(e, 'Não foi possível iniciar a leitura.')),
  });

  return (
    <>
      <PageHead title="Despesas de API" sub="Custo do Claude por site da Agência, lido na Anthropic pela chave exclusiva de cada site. Valores em US$, dias em UTC."
        right={<>
          <TextField select size="small" value={range} onChange={(e) => setRange(e.target.value as Range)} sx={{ minWidth: 170 }} slotProps={{ htmlInput: { 'aria-label': 'Período' } }}>
            {RANGES.map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
          </TextField>
          {isSuperAdmin && <Button variant="outlined" startIcon={sync.isPending ? <CircularProgress size={16} /> : <RefreshRoundedIcon />} disabled={sync.isPending || data?.adminConfigured === false} onClick={doSync}>Atualizar custos</Button>}
        </>} />
      {error ? <ErrorBox error={error} retry={() => refetch()} /> : !data ? <PageSkeleton /> : <Body data={data} />}
      <Snackbar open={!!toast} autoHideDuration={5000} onClose={() => setToast('')} message={toast} />
    </>
  );
}

function Body({ data }: { data: ArbCosts }) {
  const h = useChartHeight(220);
  const [siteId, setSiteId] = useState('');   // '' = todos os sites
  const total = data.sites.reduce((t, s) => t + s.amountUsd, 0);
  const list = data.sites.reduce((t, s) => t + s.listAmountUsd, 0);
  const requests = data.sites.reduce((t, s) => t + s.requests, 0);
  const mtd = data.sites.reduce((t, s) => t + s.monthToDateUsd, 0);
  const caps = data.sites.reduce((t, s) => t + (s.capUsd ?? 0), 0);
  const host = new Map(data.sites.map((s) => [s.id, s.hostname]));
  const noKey = data.sites.filter((s) => !s.keyLinked);

  // série diária (total de todos os sites), com os dias sem custo zerados
  const days: string[] = [];
  for (let d = new Date(`${data.from}T00:00:00Z`); iso(d) <= data.to; d = new Date(d.getTime() + 86_400_000)) days.push(iso(d));
  const byDay = new Map<string, number>();
  const bySiteDay = new Map<string, { site: string; v: number }[]>();
  for (const r of data.daily) {
    byDay.set(r.date, (byDay.get(r.date) ?? 0) + r.amountUsd);
    bySiteDay.set(r.date, [...(bySiteDay.get(r.date) ?? []), { site: host.get(r.siteId) ?? r.siteId, v: r.amountUsd }]);
  }
  const values = days.map((d) => byDay.get(d) ?? 0);
  const tip = (i: number): [string, React.ReactNode][] => [['Total', usd(values[i])], ...(bySiteDay.get(days[i]) ?? []).sort((a, b) => b.v - a.v).map((x): [string, React.ReactNode] => [x.site, usd(x.v)])];

  return (
    <Stack spacing={1.75}>
      {!data.adminConfigured && <Alert severity="warning" variant="outlined">
        O servidor não tem a <b>ANTHROPIC_ADMIN_KEY</b> (Admin API key da organização, criada na Claude Console em Configurações → Admin keys). Sem ela o Pluto não consegue ler o custo de cada chave.
      </Alert>}
      {noKey.length > 0 && <Alert severity="info" variant="outlined">
        {noKey.length === 1 ? 'Um site ainda não tem' : `${noKey.length} sites ainda não têm`} chave do Claude testada: {noKey.map((s, i) => <span key={s.id}>{i ? ', ' : ''}<Box component={RouterLink} to={`/agencia/sites/${s.id}`} sx={{ color: 'primary.main' }}>{s.hostname}</Box></span>)}.
        {' '}Informe a chave no cadastro do site e clique em "Testar".
      </Alert>}

      <Card><CardContent>
        <Grid container spacing={2}>
          <Grid size={{ xs: 6, md: 3 }}><Stat big label="Total no período">{usd(total)}</Stat></Grid>
          <Grid size={{ xs: 6, md: 3 }}><Stat big label="Mês atual (todos os sites)">{usd(mtd)}{caps > 0 && <Typography component="span" variant="caption"> de {usd(caps)}</Typography>}</Stat></Grid>
          <Grid size={{ xs: 6, md: 3 }}><Stat big label="Requisições no período">{int(requests)}</Stat></Grid>
          <Grid size={{ xs: 6, md: 3 }}><Stat big label="Preço de tabela no período">{usd(list)}{list > total + 0.005 && <Typography component="span" variant="caption"> · desconto {usd(list - total)}</Typography>}</Stat></Grid>
        </Grid>
        <Typography variant="caption" component="div" sx={{ mt: 1.5 }}>
          {data.sync?.lastRunAt ? <>Última leitura na Anthropic {relTime(data.sync.lastRunAt)}{data.sync.lastStatus === 'failed' ? ' (falhou)' : ''}{data.sync.lastMessage ? ` · ${data.sync.lastMessage}` : ''}. </> : 'O custo ainda não foi lido na Anthropic. '}
          A Anthropic publica o custo com algumas horas de atraso: o dia de hoje vai sendo completado nas próximas leituras (a cada 6 h).
        </Typography>
      </CardContent></Card>

      <Card>
        <CardHeader title="Custo por dia" subheader="Soma de todos os sites; passe o mouse para ver cada site" />
        <CardContent>
          {total > 0 ? <DailyChart height={h} labels={days.map(ddmm)} values={values} bars name="Custo (US$)" yfmt={(v) => `US$ ${v.toFixed(v < 10 ? 2 : 0)}`} tip={tip} />
            : <Typography variant="body2" color="text.secondary">Nenhum custo registrado no período.</Typography>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader title="Sites" subheader="Despesa de cada site no período (valor faturado pela Anthropic). O mês atual é comparado com o teto mensal de IA do cadastro (texto + imagens; aqui entra só o Claude). Clique numa linha para ver o detalhamento." />
        <TableContainer><Table size="small">
          <TableHead><TableRow>
            <TableCell>Site</TableCell><TableCell>Chave do Claude</TableCell><TableCell align="right">No período</TableCell><TableCell align="right">Requisições</TableCell>
            <TableCell align="right">Mês atual</TableCell><TableCell sx={{ minWidth: 180 }}>Teto mensal</TableCell>
          </TableRow></TableHead>
          <TableBody>{data.sites.map((s) => {
            const used = s.capUsd ? (s.monthToDateUsd / s.capUsd) * 100 : null;
            return (
              <TableRow key={s.id} hover selected={siteId === s.id} onClick={() => setSiteId(s.id)} sx={{ cursor: 'pointer' }}>
                <TableCell>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Box component={RouterLink} to={`/agencia/sites/${s.id}`} onClick={(e: React.MouseEvent) => e.stopPropagation()} sx={{ fontWeight: 600, color: 'primary.main', textDecoration: 'none' }}>{s.hostname}</Box>
                    <StatusTag status={s.status} />
                  </Stack>
                </TableCell>
                <TableCell>{s.keyLinked ? s.keyName : <Typography variant="caption" color={s.hasKey ? 'warning.main' : 'text.disabled'}>{s.hasKey ? 'salva, falta testar' : 'sem chave'}</Typography>}</TableCell>
                <TableCell align="right">{usd(s.amountUsd)}</TableCell>
                <TableCell align="right">{int(s.requests)}</TableCell>
                <TableCell align="right">{usd(s.monthToDateUsd)}</TableCell>
                <TableCell>
                  {used == null ? <Typography variant="caption" color="text.disabled">sem teto</Typography> : <>
                    <Typography variant="caption" component="div">{used.toFixed(0)}% de {usd(s.capUsd)}</Typography>
                    <LinearProgress variant="determinate" value={Math.min(100, used)} color={used >= 100 ? 'error' : used >= 80 ? 'warning' : 'primary'} sx={{ mt: 0.5, borderRadius: 1 }}
                      aria-label={`${s.hostname}: ${used.toFixed(0)}% do teto mensal`} />
                  </>}
                </TableCell>
              </TableRow>
            );
          })}
            {!data.sites.length && <TableRow><TableCell colSpan={6} sx={{ color: 'text.disabled' }}>Nenhum site na Agência.</TableCell></TableRow>}
          </TableBody>
        </Table></TableContainer>
      </Card>

      <CallsCard data={data} siteId={siteId} setSiteId={setSiteId} />

      <Typography variant="caption" component="div">
        Ainda não entram aqui: o custo dos provedores de imagem (OpenAI, Google, FLUX, Ideogram). As APIs da Meta, do Google Ads e do Ad Manager não cobram por uso.
      </Typography>
    </Stack>
  );
}

/** Tabela 2 · Detalhamento das despesas: cada chamada de API do site escolhido no período, paginada no servidor. */
function CallsCard({ data, siteId, setSiteId }: { data: ArbCosts; siteId: string; setSiteId: (id: string) => void }) {
  const [limit, setLimit] = useState(20);
  const [page, setPage] = useState(0);
  const [prev, setPrev] = useState({ siteId, from: data.from, to: data.to });
  if (prev.siteId !== siteId || prev.from !== data.from || prev.to !== data.to) { setPrev({ siteId, from: data.from, to: data.to }); setPage(0); }
  const params = { siteId: siteId || undefined, from: data.from, to: data.to, limit, offset: page * limit };
  const { data: calls, error, refetch, isFetching } = useAgencyCostCalls(params);
  const rows = calls?.rows ?? [];

  return (
    <Card>
      <CardHeader title="Detalhamento das despesas" subheader="Cada chamada de API feita pelos agentes no período. A despesa é estimada pelo Pluto com a tabela de preços do modelo; o valor faturado é o da tabela Sites."
        action={<TextField select size="small" value={siteId} onChange={(e) => setSiteId(e.target.value)} sx={{ minWidth: 220, mt: 0.5 }} slotProps={{ htmlInput: { 'aria-label': 'Site do detalhamento' } }}>
          <MenuItem value="">Todos os sites</MenuItem>
          {data.sites.map((s) => <MenuItem key={s.id} value={s.id}>{s.hostname}</MenuItem>)}
        </TextField>} />
      {error ? <CardContent><ErrorBox error={error} retry={() => refetch()} /></CardContent> : <>
        {calls && calls.total > 0 && <Typography variant="caption" component="div" sx={{ px: 2, pb: 1 }}>
          {int(calls.total)} chamada(s) · {int(calls.inputTokens)} tokens de entrada · {int(calls.outputTokens)} de saída · despesa estimada {usd4(calls.estCostUsd)}
        </Typography>}
        {isFetching && <LinearProgress sx={{ height: 2 }} />}
        <TableContainer><Table size="small">
          <TableHead><TableRow>
            <TableCell>Data / hora</TableCell><TableCell>Site</TableCell><TableCell>Agente</TableCell><TableCell>Tarefa realizada</TableCell><TableCell>API usada</TableCell>
            <TableCell align="right">Tokens (input / output)</TableCell><TableCell align="right">Despesa estimada (US$)</TableCell>
          </TableRow></TableHead>
          <TableBody>
            {rows.map((r) => {
              const cached = r.cacheReadTokens + r.cacheWriteTokens;
              return (
                <TableRow key={r.id}>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{dateTime(r.createdAt)}</TableCell>
                  <TableCell>{r.hostname ?? '—'}</TableCell>
                  <TableCell>{r.agent}{r.userName && <Typography variant="caption" component="div" color="text.secondary">por {r.userName}</Typography>}</TableCell>
                  <TableCell sx={{ maxWidth: 360, wordBreak: 'break-word' }}>{r.task}</TableCell>
                  <TableCell>{r.api}{r.model && <Typography variant="caption" component="div" sx={{ fontFamily: 'IBM Plex Mono', fontSize: 11.5 }}>{r.model}</Typography>}</TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <Tooltip title={cached ? `Entrada inclui ${int(r.cacheReadTokens)} lidos do cache e ${int(r.cacheWriteTokens)} gravados no cache` : ''}>
                      <span>{int(r.inputTokens + cached)} / {int(r.outputTokens)}</span>
                    </Tooltip>
                  </TableCell>
                  <TableCell align="right">{usd4(r.estCostUsd)}</TableCell>
                </TableRow>
              );
            })}
            {calls && !rows.length && <TableRow><TableCell colSpan={7} sx={{ color: 'text.disabled' }}>Nenhuma chamada registrada {siteId ? 'para este site ' : ''}no período. O registro por chamada começou na versão 0.18.37.</TableCell></TableRow>}
            {!calls && <TableRow><TableCell colSpan={7}><CircularProgress size={18} /></TableCell></TableRow>}
          </TableBody>
        </Table></TableContainer>
        <TablePagination component="div" count={calls?.total ?? 0} page={page} onPageChange={(_, p) => setPage(p)}
          rowsPerPage={limit} rowsPerPageOptions={PAGE_SIZES} onRowsPerPageChange={(e) => { setLimit(Number(e.target.value)); setPage(0); }}
          labelRowsPerPage="Linhas por página" labelDisplayedRows={({ from, to, count }) => `${from}–${to} de ${count}`}
          getItemAriaLabel={(t) => (t === 'next' ? 'Próxima página' : t === 'previous' ? 'Página anterior' : t === 'first' ? 'Primeira página' : 'Última página')} />
      </>}
    </Card>
  );
}
