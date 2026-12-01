/**
 * 0.18.20 · Colunas da tela Google Ads logo depois do nome: Custo/Conv · CPA / ROAS desejado · Orçamento.
 * Valor na moeda da conta em cima e em dólar embaixo (menor). Clicou no valor (com a permissão), ele vira um campo ali
 * mesmo: Enter ou ✓ salva, Esc ou ✕ cancela. Sem trava de valor: só um aviso quando a mudança passa de 150% do atual.
 * Depois de salvar, a tela mostra o valor relido no Google Ads (não o digitado).
 */
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, ListItemIcon, Menu, MenuItem, Stack, TextField, Tooltip, Typography } from '@mui/material';
import PauseCircleOutlineRoundedIcon from '@mui/icons-material/PauseCircleOutlineRounded';
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import PauseRoundedIcon from '@mui/icons-material/PauseRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import { useState } from 'react';
import { money, pct0 } from '@/lib/format';
import { ApiError } from '@/lib/api/client';
import type { CampaignRow, Currency, GadsColumns } from '@/types/api';

export type GadsField = 'cpc' | 'target' | 'budget';
export type GadsSave = (c: CampaignRow, field: 'target' | 'budget', value: number) => Promise<void>;
export const GADS_HEADERS: [GadsField, string][] = [['cpc', 'Custo/Conv'], ['target', 'CPA / ROAS desejado'], ['budget', 'Orçamento']];

const cur = (g: GadsColumns) => (['USD', 'BRL', 'EUR'].includes(g.currency) ? g.currency : 'USD') as Currency;
/** "1.234,56", "12,5" ou "12.50" → número */
export function parseAmount(s: string): number | null {
  const t = s.trim().replace(/[^\d.,-]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
}

function Money({ v, g }: { v: number | null; g: GadsColumns }) {
  const c = cur(g);
  if (v === null) return <>—</>;
  return (
    <Box component="span" sx={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-end', lineHeight: 1.25 }}>
      <span>{money(v, c)}</span>
      {c !== 'USD' && g.usdRate ? <Typography component="span" variant="caption" sx={{ fontSize: 11 }}>{money(v / g.usdRate, 'USD')}</Typography> : null}
    </Box>
  );
}

/** Uma célula. groupValue: linha de grupo (mostra a meta do grupo; editar manda para campanha + grupos, igual). */
export function GadsCell({ c, field, canEdit, onSave, groupValue }: { c: CampaignRow; field: GadsField; canEdit: boolean; onSave: GadsSave; groupValue?: number | null }) {
  const g = c.gads;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!g) return <>—</>;
  const isGroup = groupValue !== undefined;
  if (field === 'cpc') return isGroup ? null : <Tooltip title={`${g.conversions.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} conversões no período`}><span><Money v={g.costPerConv} g={g} /></span></Tooltip>;
  if (field === 'budget' && isGroup) return null;

  const t = g.target, b = g.budget;
  const roas = field === 'target' && t.kind === 'roas';
  const current = field === 'target' ? (isGroup ? groupValue : t.value) : b.value;
  const editable = canEdit && (field === 'target' ? t.editable : b.editable);
  const reason = field === 'target' ? t.reason : b.reason;
  const show = current === null || current === undefined ? <>—</> : roas ? <>{pct0(current * 100)}</> : <Money v={current} g={g} />;
  // valor de referência para o aviso de 150%: o da campanha (o que muda)
  const base = field === 'target' ? t.value : b.value;
  const typed = parseAmount(draft);
  const next = typed === null ? null : roas ? typed / 100 : typed;
  const jump = base && next !== null && next > base ? ((next - base) / base) * 100 : 0;

  const start = () => { setDraft(base === null ? '' : roas ? String(Math.round(base * 100)) : base.toFixed(2).replace('.', ',')); setErr(''); setEditing(true); };
  const cancel = () => { setEditing(false); setErr(''); };
  const save = async () => {
    if (next === null || next <= 0) { setErr(roas ? 'Digite o ROAS em % (ex.: 350).' : 'Digite um valor maior que zero.'); return; }
    if (base !== null && Math.abs(next - base) < 1e-9) { setEditing(false); return; }
    setBusy(true); setErr('');
    try { await onSave(c, field === 'budget' ? 'budget' : 'target', next); setEditing(false); }
    catch (e) { if (!(e instanceof ApiError && e.code === 'mfa_cancelled')) setErr(e instanceof ApiError ? e.message : 'Não foi possível salvar.'); }
    finally { setBusy(false); }
  };

  if (!editing) {
    if (!editable) return <Tooltip title={canEdit && reason ? reason : ''}><span>{show}</span></Tooltip>;
    return (
      <Tooltip title={isGroup ? 'Muda a campanha e todos os grupos ativos dela' : field === 'target' ? `Mudar ${roas ? 'ROAS' : 'CPA'} desejado (campanha e todos os grupos ativos)` : 'Mudar orçamento diário'}>
        <Box component="button" type="button" onClick={start} aria-label={`Editar ${field === 'budget' ? 'orçamento' : roas ? 'ROAS desejado' : 'CPA desejado'} de ${c.name}`}
          sx={{ all: 'unset', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 0.5, borderRadius: 1, px: 0.5, mx: -0.5, '&:hover, &:focus-visible': { bgcolor: 'action.hover', outline: 'none' }, '&:hover .ed, &:focus-visible .ed': { opacity: 1 } }}>
          {show}<EditOutlinedIcon className="ed" sx={{ fontSize: 14, opacity: 0.35 }} />
        </Box>
      </Tooltip>
    );
  }
  return (
    <Stack spacing={0.5} sx={{ alignItems: 'flex-end', minWidth: 150, maxWidth: 240, whiteSpace: 'normal', textAlign: 'right' }}>
      <Stack direction="row" spacing={0.25} sx={{ alignItems: 'center' }}>
        <TextField size="small" autoFocus value={draft} disabled={busy} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } if (e.key === 'Escape') { e.preventDefault(); cancel(); } }}
          slotProps={{ htmlInput: { inputMode: 'decimal', 'aria-label': 'Novo valor', style: { textAlign: 'right', width: 86, padding: '4px 8px' } },
            input: { endAdornment: <Typography variant="caption" sx={{ ml: 0.5 }}>{roas ? '%' : g.currency}</Typography> } }} />
        <IconButton size="small" onClick={save} disabled={busy} aria-label="Salvar"><CheckRoundedIcon fontSize="small" /></IconButton>
        <IconButton size="small" onClick={cancel} disabled={busy} aria-label="Cancelar"><CloseRoundedIcon fontSize="small" /></IconButton>
      </Stack>
      {busy && <Typography variant="caption">Enviando ao Google Ads…</Typography>}
      {jump > 150 && <Typography variant="caption" sx={{ color: 'warning.main' }}>Aumento de {Math.round(jump)}% sobre o atual. Confira se não é erro de digitação.</Typography>}
      {field === 'budget' && b.shared && <Typography variant="caption" sx={{ color: 'warning.main' }}>Orçamento compartilhado: vale também para {b.sharedWith.length ? b.sharedWith.join(', ') : 'outras campanhas'}.</Typography>}
      {field === 'budget' && <Typography variant="caption">O Google pode gastar até 2× o orçamento diário num dia (média no mês).</Typography>}
      {field === 'target' && <Typography variant="caption">Vai para a campanha e todos os grupos ativos.</Typography>}
      {err && <Typography variant="caption" sx={{ color: 'error.main' }}>{err}</Typography>}
    </Stack>
  );
}

/* ---------------- 0.18.24 · Pausar / ativar / excluir campanha ---------------- */
export type StatusAction = 'PAUSED' | 'ENABLED' | 'REMOVE';
export type StatusSave = (c: CampaignRow, action: StatusAction, confirmName?: string) => Promise<void>;

/** Botão com menu, à esquerda do nome da campanha (só Google Ads, só quem pode editar). Toda ação pede confirmação. */
export function CampaignStatusMenu({ c, onRun }: { c: CampaignRow; onRun: StatusSave }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [ask, setAsk] = useState<StatusAction | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  if (c.status === 'REMOVED') return <Box sx={{ width: 28, flexShrink: 0 }} />;
  const open = (a: StatusAction) => { setAnchor(null); setAsk(a); setName(''); setErr(''); };
  const run = async () => {
    if (!ask) return;
    if (ask === 'REMOVE' && name.trim() !== c.name.trim()) { setErr('Digite o nome da campanha exatamente como aparece.'); return; }
    setBusy(true); setErr('');
    try { await onRun(c, ask, ask === 'REMOVE' ? name : undefined); setAsk(null); }
    catch (e) { if (!(e instanceof ApiError && e.code === 'mfa_cancelled')) setErr(e instanceof ApiError ? e.message : 'Não foi possível alterar.'); }
    finally { setBusy(false); }
  };
  const title = ask === 'PAUSED' ? 'Pausar campanha?' : ask === 'ENABLED' ? 'Ativar campanha?' : 'Excluir campanha?';
  return (
    <>
      <Tooltip title="Pausar, ativar ou excluir a campanha">
        <IconButton size="small" aria-label={`Ações da campanha ${c.name}`} aria-haspopup="menu" onClick={(e) => setAnchor(e.currentTarget)} sx={{ width: 28, height: 28, flexShrink: 0, mt: -0.25 }}>
          {c.status === 'PAUSED' ? <PauseCircleOutlineRoundedIcon fontSize="small" sx={{ color: 'warning.main' }} /> : <PlayCircleOutlineRoundedIcon fontSize="small" sx={{ color: 'success.main' }} />}
        </IconButton>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {c.status === 'PAUSED'
          ? <MenuItem onClick={() => open('ENABLED')}><ListItemIcon><PlayArrowRoundedIcon fontSize="small" /></ListItemIcon>ATIVAR</MenuItem>
          : <MenuItem onClick={() => open('PAUSED')}><ListItemIcon><PauseRoundedIcon fontSize="small" /></ListItemIcon>PAUSAR</MenuItem>}
        <MenuItem onClick={() => open('REMOVE')} sx={{ color: 'error.main' }}><ListItemIcon><DeleteOutlineRoundedIcon fontSize="small" sx={{ color: 'error.main' }} /></ListItemIcon>EXCLUIR</MenuItem>
      </Menu>
      <Dialog open={!!ask} onClose={() => !busy && setAsk(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{title}<Typography variant="caption" component="div" sx={{ overflowWrap: 'anywhere' }}>{c.name} · {c.accountName}</Typography></DialogTitle>
        <DialogContent>
          {ask === 'PAUSED' && <Typography variant="body2">A campanha para de veicular no Google Ads agora. Dá para ativar de novo depois, por aqui ou no Google Ads.</Typography>}
          {ask === 'ENABLED' && <Typography variant="body2">A campanha volta a veicular e a gastar no Google Ads agora, com o orçamento atual.</Typography>}
          {ask === 'REMOVE' && (<>
            <Alert severity="error" variant="outlined" sx={{ mb: 1.5 }}>Excluir no Google Ads é <b>definitivo</b>: a campanha não pode ser ativada de novo (nem pelo Google Ads). Se a ideia é só parar de gastar, use <b>Pausar</b>. Os números já registrados continuam no dash.</Alert>
            <TextField fullWidth size="small" autoFocus label="Digite o nome da campanha para confirmar" value={name} onChange={(e) => setName(e.target.value)} />
          </>)}
          {err && <Alert severity="error" variant="outlined" sx={{ mt: 1.5 }}>{err}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={() => setAsk(null)} disabled={busy}>Cancelar</Button>
          <Button variant="contained" color={ask === 'REMOVE' ? 'error' : ask === 'PAUSED' ? 'warning' : 'success'} onClick={run} disabled={busy || (ask === 'REMOVE' && name.trim() !== c.name.trim())}>
            {busy ? 'Enviando…' : ask === 'PAUSED' ? 'Pausar no Google Ads' : ask === 'ENABLED' ? 'Ativar no Google Ads' : 'Excluir no Google Ads'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
