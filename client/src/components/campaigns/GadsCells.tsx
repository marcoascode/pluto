/**
 * 0.18.20 · Colunas da tela Google Ads logo depois do nome: Custo/Conv · CPA / ROAS desejado · Orçamento.
 * Valor na moeda da conta em cima e em dólar embaixo (menor). Clicou no valor (com a permissão), ele vira um campo ali
 * mesmo: Enter ou ✓ salva, Esc ou ✕ cancela. Sem trava de valor: só um aviso quando a mudança passa de 150% do atual.
 * Depois de salvar, a tela mostra o valor relido no Google Ads (não o digitado).
 */
import { Box, IconButton, Stack, TextField, Tooltip, Typography } from '@mui/material';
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
