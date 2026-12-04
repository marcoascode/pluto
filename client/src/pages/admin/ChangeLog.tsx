/**
 * 0.18.22 · Registro de alterações (Etapa 4): tudo o que foi mudado no Google Ads pelo dash — quem, quando, antes e depois.
 * Uma ação em lote (ex.: excluir 5 placements em 3 campanhas) aparece numa linha só; a seta abre o detalhe.
 * Segunda aba: eventos de segurança (2FA e permissão de edição). Admin vê só o alcance dele (o servidor filtra).
 */
import { Alert, Box, Button, Card, IconButton, MenuItem, Select, Stack, Tab, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tabs, Tooltip, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { Fragment, useState } from 'react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { adminApi } from '@/lib/api/endpoints';
import { ErrorBox, PageHead, PageSkeleton, Tag } from '@/components/ui/States';
import { money, pct0 } from '@/lib/format';
import type { Currency, GadsLogItem, GadsLogRow } from '@/types/api';

const KIND: Record<string, string> = {
  target_cpa: 'CPA desejado', target_roas: 'ROAS desejado', budget: 'Orçamento',
  campaign_pause: 'Pausou a campanha', campaign_enable: 'Ativou a campanha', campaign_remove: 'Excluiu a campanha',
  placement_exclude: 'Excluiu placement', placement_exclude_list: 'Excluiu placement (lista da conta)', placement_list_create: 'Criou a lista “Pluto · exclusões”',
  placement_list_attach: 'Ligou a lista à campanha', placement_target: 'Segmentou placement', placement_unexclude: 'Desfez exclusão',
  placement_unexclude_list: 'Tirou da lista da conta', placement_untarget: 'Removeu segmentação',
};
const EVENT: Record<string, string> = {
  mfa_enabled: 'Ativou o 2FA', mfa_disabled: 'Desativou o 2FA', mfa_reset: 'Teve o 2FA resetado', mfa_locked: 'Bloqueado por códigos errados (15 min)',
  mfa_recovery_used: 'Usou um código de recuperação', mfa_login: 'Entrou com código', mfa_step_up: 'Confirmou o código para editar',
  google_ads_edit_granted: 'Recebeu a permissão de editar Google Ads', google_ads_edit_revoked: 'Perdeu a permissão de editar Google Ads',
  meta_ads_edit_granted: 'Recebeu a permissão de editar Meta Ads', meta_ads_edit_revoked: 'Perdeu a permissão de editar Meta Ads',
};
const STATUS: Record<GadsLogRow['status'], [string, 'pos' | 'warn' | 'neg' | undefined]> = { ok: ['Aplicado', 'pos'], partial: ['Parcial', 'warn'], error: ['Recusado', 'neg'], validated: ['Validado (teste)', undefined] };
const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
const cur = (c: string | null) => (['USD', 'BRL', 'EUR'].includes(c ?? '') ? c : 'USD') as Currency;

function value(kind: string, v: number | null, c: string | null) {
  if (v === null || v === undefined) return '—';
  return kind === 'target_roas' ? pct0(v * 100) : money(v, cur(c));
}
function Status({ s, error }: { s: GadsLogRow['status']; error?: string | null }) {
  const [l, tone] = STATUS[s] ?? [s, undefined];
  return <Tooltip title={error ?? ''}><span><Tag tone={tone}>{l}</Tag></span></Tooltip>;
}
/** "Antes → depois" de uma linha. Depois = valor relido no Google; sem releitura, o digitado. */
const ST: Record<string, string> = { ENABLED: 'Ativa', PAUSED: 'Pausada', REMOVED: 'Excluída' };
function BeforeAfter({ r, c }: { r: GadsLogRow; c: string | null }) {
  if (r.kind.startsWith('campaign_')) return <span>{ST[r.statusBefore ?? ''] ?? '—'} → <b>{ST[r.statusAfter ?? ''] ?? '—'}</b></span>;
  if (r.kind.startsWith('placement')) return <Box component="span" sx={{ fontFamily: 'IBM Plex Mono', fontSize: 12.5 }}>{r.placement ?? '—'}</Box>;
  const after = r.after ?? r.typed;
  return (
    <span>
      {value(r.kind, r.before, c)} → <b>{value(r.kind, after, c)}</b>
      {r.pct !== null && <Typography component="span" variant="caption" sx={{ ml: 0.75, color: Math.abs(r.pct) > 150 ? 'warning.main' : undefined }}>{r.pct > 0 ? '+' : ''}{Math.round(r.pct)}%</Typography>}
      {r.groups ? <Typography component="span" variant="caption" sx={{ ml: 0.75 }}>· campanha + {r.groups} grupo{r.groups > 1 ? 's' : ''}</Typography> : null}
    </span>
  );
}
function summary(it: GadsLogItem) {
  const r = it.rows;
  if (r.length === 1) return { what: KIND[it.kind] ?? it.kind, where: r[0].campaignName ?? (it.kind.includes('list') ? `Lista da conta · ${r[0].accountName}` : r[0].accountName) };
  const placements = new Set(r.map((x) => x.placement).filter(Boolean)).size;
  const camps = new Set(r.map((x) => x.campaignName).filter(Boolean)).size;
  const kinds = new Set(r.map((x) => x.kind));
  const what = kinds.size === 1 ? `${KIND[it.kind] ?? it.kind} · ${placements || r.length} ${placements === 1 ? 'placement' : 'placements'}` : `Placements · ${r.length} operações`;
  return { what, where: `${camps ? `${camps} campanha${camps > 1 ? 's' : ''} · ` : ''}${it.accounts.join(', ')}` };
}

export default function ChangeLog() {
  const [tab, setTab] = useState<'changes' | 'security'>('changes');
  return (
    <>
      <PageHead title="Registro de alterações" sub="Tudo o que foi mudado no Google Ads pelo dash: quem, quando, antes e depois. Ninguém edita nem apaga." />
      <Card sx={{ mb: 1.75 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ px: 2, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none' } }}>
          <Tab value="changes" label="Alterações no Google Ads" />
          <Tab value="security" label="Segurança (2FA e permissões)" />
        </Tabs>
        {tab === 'changes' ? <Changes /> : <Security />}
      </Card>
      <WhoCan />
    </>
  );
}

function Changes() {
  const [f, setF] = useState({ user: '', kind: '', account: '' });
  const [open, setOpen] = useState<Set<string>>(new Set());
  const filters = useQuery({ queryKey: ['gadsLogFilters'], queryFn: () => adminApi.gadsLogFilters(), staleTime: 60_000 });
  const q = { user: f.user || undefined, kind: f.kind || undefined, account: f.account || undefined };
  const log = useInfiniteQuery({
    queryKey: ['gadsLog', q], initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => adminApi.gadsLog({ ...q, before: pageParam }), getNextPageParam: (p) => p.next ?? undefined,
  });
  const items = log.data?.pages.flatMap((p) => p.items) ?? [];
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const sel = (k: keyof typeof f, label: string, opts: { id: string; name?: string; label?: string }[]) => (
    <Select size="small" displayEmpty value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} inputProps={{ 'aria-label': label }} sx={{ minWidth: 170 }}>
      <MenuItem value="">{label}: Todos</MenuItem>{opts.map((o) => <MenuItem key={o.id} value={o.id}>{o.name ?? o.label}</MenuItem>)}
    </Select>
  );
  return (
    <>
      <Stack direction="row" spacing={1.25} useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', p: 1.75, borderBottom: 1, borderColor: 'divider' }}>
        {sel('user', 'Usuário', filters.data?.users ?? [])}{sel('kind', 'Tipo', filters.data?.kinds ?? [])}{sel('account', 'Conta', filters.data?.accounts ?? [])}
      </Stack>
      {log.isLoading ? <PageSkeleton /> : log.error ? <Box sx={{ p: 2 }}><ErrorBox error={log.error} retry={() => log.refetch()} /></Box> : (
        <TableContainer>
          <Table size="small">
            <TableHead><TableRow>{['Quando', 'Usuário', 'O quê', 'Onde', 'Antes → depois', 'Resultado'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
            <TableBody>
              {items.map((it) => {
                const s = summary(it), many = it.rows.length > 1, o = open.has(it.id);
                return (
                  <Fragment key={it.id}>
                    <TableRow hover>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(it.at)}</TableCell>
                      <TableCell><Tooltip title={it.ip ? `IP ${it.ip}` : ''}><span>{it.userName}</span></Tooltip></TableCell>
                      <TableCell sx={{ whiteSpace: 'normal' }}>
                        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                          {many && <IconButton size="small" onClick={() => toggle(it.id)} aria-label="Ver detalhes" aria-expanded={o} sx={{ width: 22, height: 22 }}><ChevronRightRoundedIcon sx={{ fontSize: 16, transform: o ? 'rotate(90deg)' : 'none', transition: '.15s' }} /></IconButton>}
                          <span>{s.what}</span>
                        </Stack>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'normal', maxWidth: 320 }}>{s.where}</TableCell>
                      <TableCell sx={{ whiteSpace: 'normal' }}>{many ? <Typography variant="caption">{o ? '' : 'abra para ver'}</Typography> : <BeforeAfter r={it.rows[0]} c={it.currency} />}</TableCell>
                      <TableCell><Status s={it.status} error={many ? null : it.rows[0].error} /></TableCell>
                    </TableRow>
                    {many && o && it.rows.map((r, i) => (
                      <TableRow key={i} sx={{ '& td': { bgcolor: 'action.hover', fontSize: 12.5 } }}>
                        <TableCell /><TableCell />
                        <TableCell sx={{ pl: 5 }}>{KIND[r.kind] ?? r.kind}</TableCell>
                        <TableCell sx={{ whiteSpace: 'normal' }}>{r.campaignName ?? `Lista da conta · ${r.accountName}`}</TableCell>
                        <TableCell sx={{ whiteSpace: 'normal' }}><BeforeAfter r={r} c={it.currency} /></TableCell>
                        <TableCell><Status s={r.status} error={r.error} /></TableCell>
                      </TableRow>
                    ))}
                  </Fragment>
                );
              })}
              {!items.length && <TableRow><TableCell colSpan={6} align="center" sx={{ py: 4, color: 'text.disabled' }}>Nenhuma alteração registrada para os filtros atuais.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {log.hasNextPage && <Box sx={{ p: 1.5, textAlign: 'center' }}><Button size="small" variant="outlined" disabled={log.isFetchingNextPage} onClick={() => log.fetchNextPage()}>{log.isFetchingNextPage ? 'Carregando…' : 'Mostrar mais'}</Button></Box>}
    </>
  );
}

function Security() {
  const [user, setUser] = useState('');
  const filters = useQuery({ queryKey: ['gadsLogFilters'], queryFn: () => adminApi.gadsLogFilters(), staleTime: 60_000 });
  const log = useInfiniteQuery({
    queryKey: ['securityLog', user], initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => adminApi.securityLog({ user: user || undefined, before: pageParam }), getNextPageParam: (p) => p.next ?? undefined,
  });
  const items = log.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <>
      <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', p: 1.75, borderBottom: 1, borderColor: 'divider' }}>
        <Select size="small" displayEmpty value={user} onChange={(e) => setUser(e.target.value)} inputProps={{ 'aria-label': 'Usuário' }} sx={{ minWidth: 170 }}>
          <MenuItem value="">Usuário: Todos</MenuItem>{(filters.data?.users ?? []).map((u) => <MenuItem key={u.id} value={u.id}>{u.name}</MenuItem>)}
        </Select>
        <Typography variant="caption">O filtro lista quem já mexeu no Google Ads; “Todos” mostra também os demais usuários.</Typography>
      </Stack>
      {log.isLoading ? <PageSkeleton /> : log.error ? <Box sx={{ p: 2 }}><ErrorBox error={log.error} retry={() => log.refetch()} /></Box> : (
        <TableContainer>
          <Table size="small">
            <TableHead><TableRow>{['Quando', 'Usuário', 'Evento', 'Por quem', 'IP'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
            <TableBody>
              {items.map((e) => (
                <TableRow key={e.id} hover>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(e.at)}</TableCell>
                  <TableCell>{e.userName ?? '—'}</TableCell>
                  <TableCell>{EVENT[e.event] ?? e.event}</TableCell>
                  <TableCell>{e.actorName && e.actorName !== e.userName ? e.actorName : <Typography variant="caption">o próprio</Typography>}</TableCell>
                  <TableCell sx={{ fontFamily: 'IBM Plex Mono', fontSize: 12 }}>{e.ip ?? '—'}</TableCell>
                </TableRow>
              ))}
              {!items.length && <TableRow><TableCell colSpan={5} align="center" sx={{ py: 4, color: 'text.disabled' }}>Nenhum evento de segurança.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      {log.hasNextPage && <Box sx={{ p: 1.5, textAlign: 'center' }}><Button size="small" variant="outlined" disabled={log.isFetchingNextPage} onClick={() => log.fetchNextPage()}>{log.isFetchingNextPage ? 'Carregando…' : 'Mostrar mais'}</Button></Box>}
    </>
  );
}

/** "Quem pode o quê" — as regras que o servidor aplica (exigem também a permissão Editar Google Ads, dada pelo SuperAdmin). */
function WhoCan() {
  const rows: [string, string, string, string][] = [
    ['CPA / ROAS desejado', '✓ contas dele', '✓', '✓'],
    ['Orçamento (qualquer valor)', '✓ contas dele', '✓', '✓'],
    ['Excluir / adicionar placement', '✓ campanhas dele', '✓', '✓'],
    ['Lista de exclusão da conta', '—', '✓', '✓'],
    ['Resetar 2FA de alguém', '—', '—', '✓'],
    ['Verificação em duas etapas', 'obrigatória', 'obrigatória', 'opcional'],
  ];
  return (
    <Card>
      <Box sx={{ px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider' }}>
        <Typography variant="h2">Quem pode o quê</Typography>
        <Typography variant="caption">Vale só para quem tem a permissão <b>Editar Google Ads</b> (Usuários &amp; Squads, só o SuperAdmin liga). No máximo 30 ações por usuário por hora.</Typography>
      </Box>
      <TableContainer>
        <Table size="small">
          <TableHead><TableRow>{['Ação', 'Gestor', 'Gerente', 'Admin / Super'].map((h) => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead>
          <TableBody>{rows.map((r) => <TableRow key={r[0]}>{r.map((c, i) => <TableCell key={i}>{c}</TableCell>)}</TableRow>)}</TableBody>
        </Table>
      </TableContainer>
      <Alert severity="info" variant="outlined" sx={{ m: 1.5 }}>Gestor e Gerente confirmam o código do Google Authenticator antes de editar quando o último tem mais de 15 min. Admin e SuperAdmin não são obrigados a usar 2FA.</Alert>
    </Card>
  );
}
