import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, CardHeader, Checkbox, FormControlLabel, FormGroup, Grid, MenuItem, Select, Snackbar, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { useAdminMutation, usePublenoPushes, usePublenoStatus } from '@/hooks/queries';
import { publenoApi } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { qk } from '@/lib/api/keys';
import { useAuth } from '@/context/AuthContext';
import { ConfirmDialog, ErrorBox, PageHead, PageSkeleton, Stat, StatusChip, Tag } from '@/components/ui/States';
import { relTime } from '@/lib/format';
import type { PublenoDomain, PublenoPushInput, PublenoPushStatus, PublenoTestResponse, RevenueSource } from '@/types/api';
import { SyncPanel } from './shared';

const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const errMsg = (e: unknown, fb: string) => (e instanceof ApiError ? e.message : fb);

/** 0.18.31 · Integrações → Publeno: token da API, moeda da receita e, por domínio, de onde vem a receita. */
export default function IntegrationPublenoPage() {
  const { data, error, refetch } = usePublenoStatus();
  const { can } = useAuth();
  const su = can('admin.integrations.connect');   // token, moeda e fonte da receita: só SuperAdmin (o servidor também bloqueia)
  const [msg, setMsg] = useState('');
  if (error) return <ErrorBox error={error} retry={() => refetch()} />;
  if (!data) return <PageSkeleton />;
  return (
    <>
      <PageHead title="Integração · Publeno" sub="Receita, campanhas (key-values) e sessões pela API da Publeno. Cada domínio escolhe se a receita vem do Ad Manager ou da Publeno." />
      <Card><CardContent>
        <Grid container spacing={1.5}>
          {([['Status', <StatusChip key="s" status={data.status} />], ['Token', data.tokenHint ?? '—'], ['Moeda da receita', data.currency], ['Domínios ligados', String(data.domains.length)], ['Última sincronização', relTime(data.lastSyncAt)]] as const)
            .map(([l, v]) => <Grid key={l} size={{ xs: 6, md: 'grow' }}><Stat label={l}>{v}</Stat></Grid>)}
        </Grid>
      </CardContent></Card>
      {su && <ConnectionCard connected={data.connected} currency={data.currency} onMsg={setMsg} />}
      <TestCard connected={data.connected} onMsg={setMsg} />
      <DomainsCard domains={data.domains} locked={!su} onMsg={setMsg} />
      <PushCard domains={data.domains} connected={data.connected} canSend={su} onMsg={setMsg} />
      <Alert severity="info" variant="outlined" sx={{ mt: 1.75 }}>
        <b>Como funciona.</b> Com a receita <b>pelo Ad Manager</b> (padrão), nada muda na receita: a Publeno só acrescenta as <b>sessões</b> (e o RPS passa a ter base).
        Com a receita <b>pela Publeno</b>, a partir da data escolhida a receita, o delivery, a campanha (pelos key-values utm_campaign / utm_content que a Publeno soma)
        e as sessões do domínio vêm da Publeno, e o Ad Manager deixa de gravar esses dias — nada é contado duas vezes. Antes da data, o histórico do Ad Manager continua.
        O que a Publeno não liga a nenhuma campanha fica como <b>sem campanha</b>, sem estimativa: compare a % com campanha na mensagem da sincronização.
        A tela Placements continua pelo Ad Manager. Para a campanha seguir em todas as páginas da visita, use o <b>rastreador do Pluto v1.4</b> (Atribuição → Código do rastreador).
      </Alert>
      <SyncPanel provider="publeno" />
      <Snackbar open={!!msg} autoHideDuration={4000} onClose={() => setMsg('')} message={msg} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} />
    </>
  );
}

function ConnectionCard({ connected, currency, onMsg }: { connected: boolean; currency: 'USD' | 'BRL'; onMsg: (m: string) => void }) {
  const [token, setToken] = useState('');
  const [cur, setCur] = useState(currency);
  const [ask, setAsk] = useState(false);
  const save = useAdminMutation((b: { token?: string; currency: 'USD' | 'BRL' }) => publenoApi.saveConnection(b), [qk.publeno]);
  const off = useAdminMutation(() => publenoApi.disconnect(), [qk.publeno]);
  const submit = () => save.mutate({ ...(token.trim() ? { token: token.trim() } : {}), currency: cur }, {
    onSuccess: () => { setToken(''); onMsg(token.trim() ? 'Token validado e salvo. Domínios da Publeno ligados pelo hostname.' : 'Moeda salva.'); },
    onError: (e) => onMsg(errMsg(e, 'Não foi possível salvar.')),
  });
  return (
    <Card sx={{ mt: 1.75 }}>
      <CardHeader title="Conexão" subheader="Token gerado no painel da Publeno → API (Authorization: Bearer). Se gerar um novo lá, o anterior para na hora: cole o novo aqui." />
      <CardContent>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.25} sx={{ alignItems: { md: 'center' } }}>
          <TextField size="small" type="password" label={connected ? 'Novo token (deixe vazio para manter)' : 'Token da API'} value={token} onChange={(e) => setToken(e.target.value)}
            sx={{ flex: 1 }} autoComplete="off" />
          <Select size="small" value={cur} onChange={(e) => setCur(e.target.value as 'USD' | 'BRL')} inputProps={{ 'aria-label': 'Moeda da receita na Publeno' }}>
            <MenuItem value="USD">Receita em US$</MenuItem><MenuItem value="BRL">Receita em R$</MenuItem>
          </Select>
          <Button variant="contained" onClick={submit} disabled={save.isPending || (!connected && !token.trim())}>{connected ? 'Salvar' : 'Conectar'}</Button>
          {connected && <Button color="error" onClick={() => setAsk(true)}>Desconectar</Button>}
        </Stack>
        <Typography variant="caption" component="p" sx={{ mt: 1 }}>A receita é gravada bruta em US$ (com R$, convertida pela cotação do dia); o revShare do domínio continua aplicado nas telas, como na receita do Ad Manager.</Typography>
      </CardContent>
      <ConfirmDialog open={ask} title="Desconectar a Publeno?" confirmLabel="Desconectar" onClose={() => setAsk(false)}
        onConfirm={() => off.mutate(undefined, { onSuccess: () => { setAsk(false); onMsg('Publeno desconectada.'); } })}>
        Os jobs da Publeno param. O que já foi gravado continua. Domínios com a receita pela Publeno ficam sem receita nos dias novos até você voltar a fonte para o Ad Manager.
      </ConfirmDialog>
    </Card>
  );
}

function TestCard({ connected, onMsg }: { connected: boolean; onMsg: (m: string) => void }) {
  const [r, setR] = useState<PublenoTestResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try { setR(await publenoApi.test()); } catch (e) { onMsg(errMsg(e, 'Falha no teste.')); } finally { setBusy(false); }
  };
  return (
    <Card sx={{ mt: 1.75 }}>
      <CardHeader title="Testar conexão" subheader="Busca os relatórios de ontem e mostra as primeiras linhas como a Publeno devolve (para conferir nomes de campos e valores)."
        action={<Button size="small" variant="outlined" onClick={run} disabled={!connected || busy}>{busy ? 'Testando…' : 'Testar'}</Button>} />
      {r && (
        <CardContent>
          <Typography variant="body2" sx={{ mb: 1 }}>
            {r.day}: {r.domains} domínio(s) na Publeno, {r.linked} ligado(s) ao Pluto · total {r.base.rows} linhas · com key-values {r.keyValues.rows} linhas
            {r.unmatched.length ? ` · sem cadastro no Pluto: ${r.unmatched.join(', ')}` : ''}
          </Typography>
          {([['Total (date × domínio × país)', r.base], ['Com key-values', r.keyValues]] as const).map(([t, x]) => (
            <Box key={t} sx={{ mb: 1.25 }}>
              <Typography variant="h3">{t}</Typography>
              <Typography variant="caption">Campos: {x.fields.join(', ') || '—'}</Typography>
              <Box component="pre" sx={{ m: 0, mt: 0.5, p: 1, fontSize: 11.5, maxHeight: 220, overflow: 'auto', bgcolor: 'rgba(0,0,0,.25)', borderRadius: 1.5 }}>{JSON.stringify(x.sample, null, 2)}</Box>
            </Box>
          ))}
        </CardContent>
      )}
    </Card>
  );
}

function DomainsCard({ domains, locked, onMsg }: { domains: PublenoDomain[]; locked: boolean; onMsg: (m: string) => void }) {
  return (
    <Card sx={{ mt: 1.75 }}>
      <CardHeader title="Domínios" subheader="Ligados pelo hostname aos domínios cadastrados no Pluto. Mudar a fonte vale a partir da data escolhida (até 90 dias atrás: os dias passados são reprocessados)." />
      <TableContainer><Table size="small">
        <TableHead><TableRow>{['Domínio', 'ID na Publeno', 'Receita de', 'A partir de', 'Último dia gravado', ''].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {domains.map((d) => <DomainRow key={d.id} d={d} locked={locked} onMsg={onMsg} />)}
          {!domains.length && <TableRow><TableCell colSpan={6}><Typography variant="body2" sx={{ color: 'text.secondary' }}>Nenhum domínio ligado ainda: conecte o token e rode a sincronização.</Typography></TableCell></TableRow>}
        </TableBody>
      </Table></TableContainer>
    </Card>
  );
}

function DomainRow({ d, locked, onMsg }: { d: PublenoDomain; locked: boolean; onMsg: (m: string) => void }) {
  const [src, setSrc] = useState<RevenueSource>(d.revenueSource);
  const [from, setFrom] = useState(d.revenueFrom ?? todayIso());
  const save = useAdminMutation((b: { revenueSource: RevenueSource; revenueFrom?: string | null }) => publenoApi.setDomain(d.id, b), [qk.publeno]);
  const changed = src !== d.revenueSource || (src === 'publeno' && from !== (d.revenueFrom ?? ''));
  const submit = () => save.mutate({ revenueSource: src, revenueFrom: src === 'publeno' ? from : null }, {
    onSuccess: (r) => onMsg(r.reprocessing ? `${d.hostname}: receita pela Publeno desde ${from}. Reprocessando os dias passados em segundo plano.` : `${d.hostname}: salvo.`),
    onError: (e) => onMsg(errMsg(e, 'Não foi possível salvar.')),
  });
  return (
    <TableRow>
      <TableCell>{d.hostname}</TableCell>
      <TableCell>{d.publenoId}</TableCell>
      <TableCell>
        {locked ? (d.revenueSource === 'publeno' ? <Tag tone="accent">Publeno</Tag> : <Tag>Ad Manager</Tag>) : (
          <Select size="small" value={src} onChange={(e) => setSrc(e.target.value as RevenueSource)} inputProps={{ 'aria-label': `Fonte da receita de ${d.hostname}` }}>
            <MenuItem value="gam">Ad Manager</MenuItem><MenuItem value="publeno">Publeno</MenuItem>
          </Select>
        )}
      </TableCell>
      <TableCell>
        {src === 'publeno' ? (locked ? d.revenueFrom ?? '—' : (
          <TextField size="small" type="date" value={from} onChange={(e) => setFrom(e.target.value)} slotProps={{ htmlInput: { max: todayIso(), 'aria-label': `Receita pela Publeno a partir de (${d.hostname})` } }} />
        )) : '—'}
      </TableCell>
      <TableCell>{d.lastData ?? '—'}</TableCell>
      <TableCell align="right">{!locked && <Button size="small" variant="contained" disabled={!changed || save.isPending} onClick={submit}>Salvar</Button>}</TableCell>
    </TableRow>
  );
}

/* ---------- 0.18.84 · Web push da Publeno ---------- */
const TTLS: [string, number | null][] = [['Padrão da Publeno (8 h)', null], ['Só quem está on-line agora', 0], ['1 hora', 3600], ['4 horas', 14400], ['24 horas', 86400], ['3 dias', 259200]];
const PUSH_TAG: Record<PublenoPushStatus, [string, 'pos' | 'warn' | 'neg' | 'na' | 'accent']> = {
  sent: ['Enviado', 'pos'], scheduled: ['Agendado', 'accent'], sending: ['Enviando', 'warn'], failed: ['Falhou', 'neg'],
};

/** Envia/agenda um web push para os inscritos dos domínios (MCP create_push) e mostra o histórico. Enviar: só SuperAdmin. */
function PushCard({ domains, connected, canSend, onMsg }: { domains: PublenoDomain[]; connected: boolean; canSend: boolean; onMsg: (m: string) => void }) {
  const hist = usePublenoPushes();
  const [sel, setSel] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [link, setLink] = useState('');
  const [icon, setIcon] = useState('');
  const [when, setWhen] = useState('');   // datetime-local (Brasília); vazio = agora
  const [ttl, setTtl] = useState<number | null>(null);
  const [utm, setUtm] = useState(true);
  const [ask, setAsk] = useState(false);
  const send = useAdminMutation((b: PublenoPushInput) => publenoApi.sendPush(b), [qk.publenoPushes]);
  const hosts = domains.filter((d) => sel.includes(d.id)).map((d) => d.hostname);
  const linkOk = (() => { try { const u = new URL(link); return u.protocol === 'https:' && hosts.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`) || `www.${h}` === u.hostname); } catch { return false; } })();
  const ready = connected && sel.length > 0 && title.trim() && body.trim() && linkOk && /^https:\/\//.test(icon.trim());
  const submit = () => send.mutate({
    domainIds: sel, title: title.trim(), body: body.trim(), link: link.trim(), icon: icon.trim(), utm, ttlSeconds: ttl,
    scheduleAt: when ? when.replace('T', ' ').slice(0, 16) : null,
  }, {
    onSuccess: (r) => { setAsk(false); setTitle(''); setBody(''); onMsg(r.push.status === 'scheduled' ? `Push agendado para ${r.push.scheduleAt}.` : 'Push enviado aos inscritos.'); },
    onError: (e) => { setAsk(false); onMsg(errMsg(e, 'Não foi possível enviar o push.')); },
  });
  return (
    <Card sx={{ mt: 1.75 }}>
      <CardHeader title="Web push" subheader="Notificação para quem aceitou o push nos sites (inscritos coletados pela tag da Publeno). Tráfego de volta sem custo de mídia." />
      {canSend && (
        <CardContent>
          <Typography variant="body2" sx={{ mb: 0.5 }}>Domínios</Typography>
          <FormGroup row sx={{ mb: 1.25 }}>
            {domains.map((d) => (
              <FormControlLabel key={d.id} label={d.hostname} control={<Checkbox size="small" checked={sel.includes(d.id)}
                onChange={(e) => setSel((v) => e.target.checked ? [...v, d.id] : v.filter((x) => x !== d.id))} />} />
            ))}
          </FormGroup>
          <Grid container spacing={1.25}>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth size="small" label="Título" value={title} onChange={(e) => setTitle(e.target.value)}
              helperText={`${title.length} caracteres · até ~50 aparecem inteiros no celular`} slotProps={{ htmlInput: { maxLength: 255 } }} /></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth size="small" label="Texto" value={body} onChange={(e) => setBody(e.target.value)}
              helperText={`${body.length}/125`} slotProps={{ htmlInput: { maxLength: 125 } }} /></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth size="small" label="Link (https, de um dos domínios)" value={link} onChange={(e) => setLink(e.target.value)}
              error={!!link && !linkOk} helperText={link && !linkOk ? 'O link precisa ser https e de um dos domínios marcados.' : ' '} /></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth size="small" label="Ícone (URL https de JPG, PNG, GIF, WebP ou AVIF)" value={icon} onChange={(e) => setIcon(e.target.value)} helperText=" " /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth size="small" type="datetime-local" label="Agendar (Brasília) · vazio = agora" value={when} onChange={(e) => setWhen(e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}>
              <Select fullWidth size="small" value={ttl === null ? 'null' : String(ttl)} onChange={(e) => setTtl(e.target.value === 'null' ? null : Number(e.target.value))} inputProps={{ 'aria-label': 'Validade com o aparelho off-line' }}>
                {TTLS.map(([l, v]) => <MenuItem key={l} value={v === null ? 'null' : String(v)}>Validade: {l}</MenuItem>)}
              </Select>
            </Grid>
            <Grid size={{ xs: 12, md: 4 }}><FormControlLabel control={<Checkbox size="small" checked={utm} onChange={(e) => setUtm(e.target.checked)} />} label="Acrescentar UTMs do push ao link" /></Grid>
          </Grid>
          <Stack direction="row" sx={{ mt: 1.25, justifyContent: 'flex-end' }}>
            <Button variant="contained" disabled={!ready || send.isPending} onClick={() => setAsk(true)}>{when ? 'Agendar push' : 'Enviar push'}</Button>
          </Stack>
          <ConfirmDialog open={ask} title={when ? 'Agendar o push?' : 'Enviar o push agora?'} confirmLabel={when ? 'Agendar' : 'Enviar'} danger={false} busy={send.isPending}
            onClose={() => setAsk(false)} onConfirm={submit}>
            Vai para <b>todos os inscritos</b> de {hosts.join(', ')}{when ? ` em ${when.replace('T', ' ')} (Brasília)` : ', agora'}. Não dá para desfazer.
            <Box sx={{ mt: 1.25, p: 1.25, borderRadius: 1.5, bgcolor: 'rgba(0,0,0,.2)' }}><b>{title}</b><br />{body}</Box>
          </ConfirmDialog>
        </CardContent>
      )}
      <TableContainer><Table size="small">
        <TableHead><TableRow>{['Quando', 'Domínios', 'Título / texto', 'Situação', 'Por'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
        <TableBody>
          {(hist.data?.pushes ?? []).map((p) => (
            <TableRow key={p.id}>
              <TableCell>{p.scheduleAt ? `agendado ${p.scheduleAt}` : relTime(p.createdAt)}</TableCell>
              <TableCell>{p.domains.join(', ')}</TableCell>
              <TableCell><b>{p.title}</b><Typography variant="caption" component="div">{p.body}</Typography></TableCell>
              <TableCell><Tag tone={PUSH_TAG[p.status][1]}>{PUSH_TAG[p.status][0]}</Tag>{p.error && <Typography variant="caption" component="div" sx={{ color: 'error.main' }}>{p.error}</Typography>}</TableCell>
              <TableCell>{p.createdBy ?? '—'}</TableCell>
            </TableRow>
          ))}
          {!hist.data?.pushes.length && <TableRow><TableCell colSpan={5}><Typography variant="body2" sx={{ color: 'text.secondary' }}>Nenhum push enviado pelo Pluto ainda.</Typography></TableCell></TableRow>}
        </TableBody>
      </Table></TableContainer>
    </Card>
  );
}
