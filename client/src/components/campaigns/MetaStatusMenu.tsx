/**
 * 0.18.59 · Meta Ads: pausar / ativar / excluir campanha, conjunto (ad set) ou anúncio.
 * Botão com menu à esquerda do nome (como o da tela Google Ads), para todo usuário com o módulo Meta Ads (0.18.61, sem flag).
 * Toda ação pede confirmação; excluir pede o nome digitado (a Meta não deixa ativar de novo um objeto excluído).
 */
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, ListItemIcon, Menu, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import PauseCircleOutlineRoundedIcon from '@mui/icons-material/PauseCircleOutlineRounded';
import PlayCircleOutlineRoundedIcon from '@mui/icons-material/PlayCircleOutlineRounded';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import PauseRoundedIcon from '@mui/icons-material/PauseRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import { useState } from 'react';
import { ApiError } from '@/lib/api/client';
import type { MetaLevel } from '@/lib/api/endpoints';

export type MetaAction = 'PAUSED' | 'ACTIVE' | 'DELETE';
export type MetaState = 'active' | 'paused' | 'inherited' | 'removed';
export type MetaRun = (action: MetaAction, confirmName?: string) => Promise<void>;

/** Status da linha → estado do botão. inherited = ativo, mas a campanha ou o conjunto acima está pausado. */
export function metaState(status: string | null | undefined): MetaState {
  const s = (status ?? '').toUpperCase();
  if (/REMOVED|DELETED|ARCHIVED/.test(s)) return 'removed';
  if (s === 'PAUSED') return 'paused';
  if (s === 'CAMPAIGN_PAUSED' || s === 'ADSET_PAUSED') return 'inherited';
  return 'active';
}

const NOUN: Record<MetaLevel, { o: string; a: string; t: string }> = {
  campaign: { o: 'a campanha', a: 'a', t: 'campanha' },
  adset: { o: 'o conjunto', a: 'o', t: 'conjunto' },
  ad: { o: 'o anúncio', a: 'o', t: 'anúncio' },
};

export function MetaStatusMenu({ level, name, sub, status, onRun, size = 28 }: { level: MetaLevel; name: string; sub?: string; status: string | null | undefined; onRun: MetaRun; size?: number }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [ask, setAsk] = useState<MetaAction | null>(null);
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const st = metaState(status);
  const n = NOUN[level];
  const fem = n.a === 'a';
  if (st === 'removed') return <Box sx={{ width: size, flexShrink: 0 }} />;
  const open = (a: MetaAction) => { setAnchor(null); setAsk(a); setTyped(''); setErr(''); };
  const run = async () => {
    if (!ask) return;
    if (ask === 'DELETE' && typed.trim() !== name.trim()) { setErr(`Digite o nome d${n.a} ${n.t} exatamente como aparece.`); return; }
    setBusy(true); setErr('');
    try { await onRun(ask, ask === 'DELETE' ? typed : undefined); setAsk(null); }
    catch (e) { if (!(e instanceof ApiError && e.code === 'mfa_cancelled')) setErr(e instanceof ApiError ? e.message : 'Não foi possível alterar.'); }
    finally { setBusy(false); }
  };
  const title = ask === 'PAUSED' ? `Pausar ${n.t}?` : ask === 'ACTIVE' ? `Ativar ${n.t}?` : `Excluir ${n.t}?`;
  const parent = level === 'ad' ? 'a campanha ou o conjunto' : 'a campanha';
  const tip = st === 'inherited' ? `Ativ${fem ? 'a' : 'o'}, mas ${parent} acima está pausad${level === 'ad' ? 'o(a)' : 'a'}. Pausar ou excluir ${n.o}` : `Pausar, ativar ou excluir ${n.o}`;
  return (
    <>
      <Tooltip title={tip}>
        <IconButton size="small" aria-label={`Ações d${fem ? 'a' : 'o'} ${n.t} ${name}`} aria-haspopup="menu" onClick={(e) => setAnchor(e.currentTarget)} sx={{ width: size, height: size, flexShrink: 0, mt: -0.25 }}>
          {st === 'paused' ? <PauseCircleOutlineRoundedIcon fontSize="small" sx={{ color: 'warning.main' }} />
            : <PlayCircleOutlineRoundedIcon fontSize="small" sx={{ color: st === 'inherited' ? 'text.disabled' : 'success.main' }} />}
        </IconButton>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {st === 'paused'
          ? <MenuItem onClick={() => open('ACTIVE')}><ListItemIcon><PlayArrowRoundedIcon fontSize="small" /></ListItemIcon>ATIVAR</MenuItem>
          : <MenuItem onClick={() => open('PAUSED')}><ListItemIcon><PauseRoundedIcon fontSize="small" /></ListItemIcon>PAUSAR</MenuItem>}
        <MenuItem onClick={() => open('DELETE')} sx={{ color: 'error.main' }}><ListItemIcon><DeleteOutlineRoundedIcon fontSize="small" sx={{ color: 'error.main' }} /></ListItemIcon>EXCLUIR</MenuItem>
      </Menu>
      <Dialog open={!!ask} onClose={() => !busy && setAsk(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{title}<Typography variant="caption" component="div" sx={{ overflowWrap: 'anywhere' }}>{name}{sub ? ` · ${sub}` : ''}</Typography></DialogTitle>
        <DialogContent>
          {ask === 'PAUSED' && <Typography variant="body2">{fem ? 'A' : 'O'} {n.t} para de veicular na Meta agora{level === 'campaign' ? ', com todos os conjuntos e anúncios dela' : level === 'adset' ? ', com todos os anúncios dele' : ''}. Dá para ativar de novo depois, por aqui ou no Gerenciador de Anúncios.</Typography>}
          {ask === 'ACTIVE' && <Typography variant="body2">{fem ? 'A' : 'O'} {n.t} volta a veicular e a gastar na Meta agora{level === 'campaign' ? ', com o orçamento atual' : ''}.{level !== 'campaign' ? ` Se ${parent} acima estiver pausad${level === 'ad' ? 'o(a)' : 'a'}, continua sem veicular até ser ativad${level === 'ad' ? 'o(a)' : 'a'} também.` : ''}</Typography>}
          {ask === 'DELETE' && (<>
            <Alert severity="error" variant="outlined" sx={{ mb: 1.5 }}>Excluir na Meta é <b>definitivo</b>: {n.o} não pode ser ativad{n.a} de novo (nem pelo Gerenciador de Anúncios){level === 'campaign' ? ', e os conjuntos e anúncios dela também são excluídos' : level === 'adset' ? ', e os anúncios dele também são excluídos' : ''}. Se a ideia é só parar de gastar, use <b>Pausar</b>. Os números já registrados continuam no dash.</Alert>
            <TextField fullWidth size="small" autoFocus label={`Digite o nome d${fem ? 'a' : 'o'} ${n.t} para confirmar`} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </>)}
          {err && <Alert severity="error" variant="outlined" sx={{ mt: 1.5 }}>{err}</Alert>}
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={() => setAsk(null)} disabled={busy}>Cancelar</Button>
          <Button variant="contained" color={ask === 'DELETE' ? 'error' : ask === 'PAUSED' ? 'warning' : 'success'} onClick={run} disabled={busy || (ask === 'DELETE' && typed.trim() !== name.trim())}>
            {busy ? 'Enviando…' : ask === 'PAUSED' ? 'Pausar na Meta' : ask === 'ACTIVE' ? 'Ativar na Meta' : 'Excluir na Meta'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
