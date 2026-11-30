/**
 * 0.18.21 · Placements: excluir e adicionar no Google Ads (Etapa 3).
 *  - ExcludeDialog: excluir os selecionados nas campanhas onde apareceram ou na lista "Pluto · exclusões" da conta.
 *  - AddDialog: colar vários (um por linha) e Excluir ou Segmentar (aparecer só neles; só Display).
 *  - CriteriaTable: abas Excluídos e Segmentados (ao vivo no Google Ads), com Desfazer / Remover.
 * Toda ação passa pelo guard do 2FA (Gestor/Gerente: código com menos de 15 min) e vai para o registro.
 */
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, MenuItem, Radio, RadioGroup, Select, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { gadsApi } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import type { PlacementCriteriaResponse, PlacementCriterion, PlacementEditResult, PlacementQuery } from '@/types/api';

export const CHANNEL: Record<string, string> = { DISPLAY: 'Display', DEMAND_GEN: 'Geração de demanda', VIDEO: 'Vídeo', SEARCH: 'Pesquisa', PERFORMANCE_MAX: 'Performance Max', SHOPPING: 'Shopping', MULTI_CHANNEL: 'App' };
const chName = (c: string | null) => (c ? CHANNEL[c] ?? c : 'tipo ainda não lido');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
type Guard = <T>(fn: () => Promise<T>) => Promise<T>;

/** Texto curto do resultado (Snackbar) + detalhes das falhas (Alert). */
export function resultText(r: PlacementEditResult, verb: string) {
  if (r.status === 'validated') return 'Modo de teste: o Google Ads validou, mas nada mudou na conta.';
  const parts = [`${r.ok} ${verb}`];
  if (r.already) parts.push(`${r.already} já estavam assim`);
  if (r.failed.length) parts.push(`${r.failed.length} recusados pelo Google`);
  if (r.skipped.length) parts.push(`${r.skipped.length} ignorados`);
  return parts.join(' · ');
}
export function ResultDetails({ r, onClose }: { r: PlacementEditResult | null; onClose: () => void }) {
  if (!r || (!r.failed.length && !r.skipped.length)) return null;
  return (
    <Alert severity={r.ok ? 'warning' : 'error'} variant="outlined" onClose={onClose} sx={{ mb: 1.5 }}>
      {r.failed.slice(0, 12).map((f, i) => <div key={'f' + i}><b>{f.placement}</b>{f.campaign ? ` · ${f.campaign}` : ''}: {f.error}</div>)}
      {r.failed.length > 12 && <div>… e mais {r.failed.length - 12}</div>}
      {r.skipped.map((s, i) => <div key={'s' + i}><b>{s.raw}</b>: {s.error}</div>)}
    </Alert>
  );
}

const useRefresh = () => { const qc = useQueryClient(); return () => qc.invalidateQueries({ queryKey: ['placementCriteria'] }); };

/** Excluir os placements selecionados na tela de resultados. */
export function ExcludeDialog({ open, keys, q, crit, guard, onClose, onDone }: { open: boolean; keys: string[]; q: PlacementQuery; crit?: PlacementCriteriaResponse; guard: Guard; onClose: () => void; onDone: (r: PlacementEditResult) => void }) {
  const [target, setTarget] = useState<'campaigns' | 'list'>('campaigns');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const refresh = useRefresh();
  const send = async () => {
    setBusy(true); setErr('');
    try { const r = await guard(() => gadsApi.excludePlacements(q, { placements: keys, target })); refresh(); onDone(r); }
    catch (e) { if (!(e instanceof ApiError && e.code === 'mfa_cancelled')) setErr(e instanceof ApiError ? e.message : 'Não foi possível excluir.'); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} maxWidth="sm" fullWidth>
      <DialogTitle>Excluir placements<Typography variant="caption" component="div">{keys.length} selecionado{keys.length > 1 ? 's' : ''}</Typography></DialogTitle>
      <DialogContent>
        <Box sx={{ maxHeight: 140, overflow: 'auto', fontFamily: 'IBM Plex Mono', fontSize: 12.5, p: 1, borderRadius: 1.5, bgcolor: 'action.hover', mb: 1.5 }}>{keys.map((k) => <div key={k}>{k}</div>)}</Box>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>Excluir em</Typography>
        <RadioGroup value={target} onChange={(e) => setTarget(e.target.value as 'campaigns' | 'list')}>
          <FormControlLabel value="campaigns" control={<Radio size="small" />} label="Campanhas onde ele apareceu no período (das escolhidas na pesquisa)" />
          <Tooltip title={crit?.canList ? '' : 'Só Gerente, Admin e SuperAdmin'} placement="bottom-start">
            <FormControlLabel value="list" disabled={!crit?.canList} control={<Radio size="small" />}
              label={<span>Todas as campanhas da conta <Typography component="span" variant="caption">(lista de exclusão “Pluto · exclusões”: vale para as campanhas de Display, Vídeo e Geração de demanda da conta, inclusive as novas a cada exclusão)</Typography></span>} />
          </Tooltip>
        </RadioGroup>
        <Alert severity="info" variant="outlined" sx={{ mt: 1 }}>A exclusão vale a partir de agora. O gasto já feito nesses placements continua nos números.</Alert>
        {err && <Alert severity="error" variant="outlined" sx={{ mt: 1 }}>{err}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button variant="contained" color="error" onClick={send} disabled={busy || !keys.length}>{busy ? 'Enviando…' : 'Excluir no Google Ads'}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Colar vários placements (um por linha) e Excluir ou Segmentar numa campanha. */
export function AddDialog({ open, q, crit, guard, onClose, onDone }: { open: boolean; q: PlacementQuery; crit?: PlacementCriteriaResponse; guard: Guard; onClose: () => void; onDone: (r: PlacementEditResult) => void }) {
  const [mode, setMode] = useState<'exclude' | 'target'>('exclude');
  const [text, setText] = useState('');
  const [camp, setCamp] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const refresh = useRefresh();
  const camps = crit?.campaigns ?? [];
  const LIST = '__list__';
  const chosen = camps.find((c) => c.id === camp);
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  const blocked = mode === 'target' && !!chosen && !chosen.canTarget;
  const send = async () => {
    if (!lines.length) { setErr('Cole ao menos um placement.'); return; }
    if (!camp) { setErr('Escolha a campanha.'); return; }
    setBusy(true); setErr('');
    try {
      const r = await guard(() => mode === 'target' ? gadsApi.targetPlacements(q, { placements: lines, campaignId: camp })
        : camp === LIST ? gadsApi.excludePlacements(q, { placements: lines, target: 'list' }) : gadsApi.excludePlacements(q, { placements: lines, target: 'campaigns', campaignIds: [camp] }));
      refresh(); onDone(r); setText('');
    } catch (e) { if (!(e instanceof ApiError && e.code === 'mfa_cancelled')) setErr(e instanceof ApiError ? e.message : 'Não foi possível enviar.'); }
    finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} maxWidth="sm" fullWidth>
      <DialogTitle>Adicionar placements<Typography variant="caption" component="div">Cole um por linha: site, app ou canal/vídeo do YouTube.</Typography></DialogTitle>
      <DialogContent>
        <Stack spacing={1.5} sx={{ mt: 0.5 }}>
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>O que fazer</Typography>
            <ToggleButtonGroup size="small" exclusive value={mode} onChange={(_, v) => { if (v) { setMode(v); if (v === 'target' && camp === LIST) setCamp(''); } }}>
              <ToggleButton value="exclude" sx={{ textTransform: 'none' }}>Excluir</ToggleButton>
              <ToggleButton value="target" sx={{ textTransform: 'none' }}>Segmentar (aparecer só neles)</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          <TextField multiline minRows={4} maxRows={10} value={text} onChange={(e) => setText(e.target.value)} label="Placements"
            placeholder={'https://www.site-ruim-exemplo.com/\nmobileapp::2-com.jogo.exemplo\nyoutube.com/channel/UC…'} slotProps={{ htmlInput: { style: { fontFamily: 'IBM Plex Mono', fontSize: 13 } } }} />
          <Select size="small" displayEmpty value={camp} onChange={(e) => setCamp(e.target.value)} inputProps={{ 'aria-label': 'Campanha' }}>
            <MenuItem value="" disabled>Campanha</MenuItem>
            {mode === 'exclude' && crit?.canList && <MenuItem value={LIST}>Todas as campanhas da conta (lista “Pluto · exclusões”)</MenuItem>}
            {camps.map((c) => <MenuItem key={c.id} value={c.id} disabled={mode === 'target' && !c.canTarget}>{c.name} · {chName(c.channel)}</MenuItem>)}
          </Select>
          {mode === 'target' && <Alert severity="warning" variant="outlined">Adicionar placements em um grupo <b>restringe</b> o anúncio a esses sites: ele só aparece neles. Vai para todos os grupos ativos da campanha. Só campanhas de Display.</Alert>}
          {blocked && <Alert severity="error" variant="outlined">Esta campanha ({chName(chosen!.channel)}) não aceita segmentar placements: dá apenas para excluir.</Alert>}
          <Typography variant="caption">O dash normaliza: tira https://, www. e barras; reconhece app (mobileapp::2-com.exemplo.app) e YouTube pelo link do canal (youtube.com/channel/UC…) ou do vídeo. O @nome do canal não é aceito pelo Google Ads.</Typography>
          {err && <Alert severity="error" variant="outlined">{err}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={onClose} disabled={busy}>Cancelar</Button>
        <Button variant="contained" onClick={send} disabled={busy || blocked}>{busy ? 'Enviando…' : `Enviar ao Google Ads${lines.length ? ` (${lines.length})` : ''}`}</Button>
      </DialogActions>
    </Dialog>
  );
}

/** Abas Excluídos / Segmentados. */
export function CriteriaTable({ kind, rows, q, canList, guard, onDone, loading, error }: { kind: 'excluded' | 'targeted'; rows: PlacementCriterion[]; q: PlacementQuery; canList: boolean; guard: Guard; onDone: (r: PlacementEditResult) => void; loading: boolean; error: unknown }) {
  const [busy, setBusy] = useState<string | null>(null); const [err, setErr] = useState('');
  const refresh = useRefresh();
  const remove = async (r: PlacementCriterion) => {
    setBusy(r.resource); setErr('');
    try { const out = await guard(() => gadsApi.removePlacements(q, [r.resource])); refresh(); onDone(out); }
    catch (e) { if (!(e instanceof ApiError && e.code === 'mfa_cancelled')) setErr(e instanceof ApiError ? e.message : 'Não foi possível desfazer.'); }
    finally { setBusy(null); }
  };
  if (loading) return <Typography variant="caption" sx={{ p: 3, display: 'block' }}>Lendo no Google Ads…</Typography>;
  if (error) return <Alert severity="error" variant="outlined" sx={{ m: 2 }}>{error instanceof ApiError ? error.message : 'Não foi possível ler do Google Ads.'}</Alert>;
  return (
    <>
      <Typography variant="caption" component="p" sx={{ px: 2, pt: 1.5 }}>{kind === 'excluded' ? 'Placements que o Google Ads não usa mais nestas campanhas (lido agora no Google Ads, inclusive o que foi feito fora do dash).' : 'Placements em que o anúncio deve aparecer (segmentação). Só campanhas de Display.'}</Typography>
      {err && <Alert severity="error" variant="outlined" sx={{ mx: 2, mt: 1 }}>{err}</Alert>}
      <TableContainer>
        <Table size="small">
          <TableHead><TableRow><TableCell>Placement</TableCell><TableCell>{kind === 'excluded' ? 'Onde' : 'Campanha · grupo'}</TableCell><TableCell>Por quem</TableCell><TableCell>Quando</TableCell><TableCell /></TableRow></TableHead>
          <TableBody>
            {rows.map((r) => {
              const listOnly = r.level === 'list' && !canList;
              return (
                <TableRow key={r.resource} hover>
                  <TableCell sx={{ fontFamily: 'IBM Plex Mono', fontSize: 12.5, overflowWrap: 'anywhere' }}>{r.label}</TableCell>
                  <TableCell sx={{ whiteSpace: 'normal' }}>{r.level === 'list' ? `Lista da conta · ${r.accountName}` : r.level === 'adgroup' ? `${r.campaignName} · ${r.adGroupName}` : r.campaignName}</TableCell>
                  <TableCell>{r.by ?? <Typography variant="caption">fora do dash</Typography>}</TableCell>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{when(r.at)}</TableCell>
                  <TableCell align="right">
                    <Tooltip title={listOnly ? 'Só Gerente, Admin e SuperAdmin mexem na lista da conta' : ''}>
                      <span><Button size="small" disabled={!!busy || listOnly} onClick={() => remove(r)}>{busy === r.resource ? '…' : kind === 'excluded' ? 'Desfazer' : 'Remover'}</Button></span>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              );
            })}
            {!rows.length && <TableRow><TableCell colSpan={5} align="center" sx={{ py: 4, color: 'text.disabled' }}>{kind === 'excluded' ? 'Nenhum placement excluído nestas campanhas.' : 'Nenhum placement segmentado nestas campanhas.'}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </TableContainer>
    </>
  );
}
