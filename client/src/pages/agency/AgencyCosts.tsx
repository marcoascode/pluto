import { Alert, Box, Button, Card, CardContent, CardHeader, CircularProgress, Grid, LinearProgress, MenuItem, Snackbar, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import { useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useAdminMutation, useAgencyCosts } from '@/hooks/queries';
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
        <CardHeader title="Por site" subheader="O mês atual é comparado com o teto mensal de IA do cadastro (texto + imagens; aqui entra só o Claude)" />
        <TableContainer><Table size="small">
          <TableHead><TableRow>
            <TableCell>Site</TableCell><TableCell>Chave do Claude</TableCell><TableCell align="right">No período</TableCell><TableCell align="right">Requisições</TableCell>
            <TableCell align="right">Mês atual</TableCell><TableCell sx={{ minWidth: 180 }}>Teto mensal</TableCell>
          </TableRow></TableHead>
          <TableBody>{data.sites.map((s) => {
            const used = s.capUsd ? (s.monthToDateUsd / s.capUsd) * 100 : null;
            return (
              <TableRow key={s.id} hover>
                <TableCell>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Box component={RouterLink} to={`/agencia/sites/${s.id}`} sx={{ fontWeight: 600, color: 'primary.main', textDecoration: 'none' }}>{s.hostname}</Box>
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

      {data.byModel.length > 0 && <Card>
        <CardHeader title="Por modelo" subheader="Custo de cada modelo do Claude em cada site, no período" />
        <TableContainer><Table size="small">
          <TableHead><TableRow><TableCell>Site</TableCell><TableCell>Modelo</TableCell><TableCell align="right">Custo</TableCell><TableCell align="right">Requisições</TableCell></TableRow></TableHead>
          <TableBody>{data.byModel.map((m) => (
            <TableRow key={`${m.siteId}-${m.model}`}>
              <TableCell>{host.get(m.siteId) ?? '—'}</TableCell>
              <TableCell sx={{ fontFamily: 'IBM Plex Mono', fontSize: 12 }}>{m.model ?? 'outros (ferramentas, execução de código)'}</TableCell>
              <TableCell align="right">{usd(m.amountUsd)}</TableCell>
              <TableCell align="right">{int(m.requests)}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table></TableContainer>
      </Card>}

      <Typography variant="caption" component="div">
        Ainda não entram aqui: o custo dos provedores de imagem (OpenAI, Google, FLUX, Ideogram). As APIs da Meta, do Google Ads e do Ad Manager não cobram por uso.
      </Typography>
    </Stack>
  );
}
