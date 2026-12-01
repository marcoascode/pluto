/**
 * 0.18.20 · "Confirme com o Google Authenticator" antes de editar campanha (Gestor/Gerente, último código com mais de 15 min).
 * useMfaStepUp().guard(fn): roda fn; se o servidor responder 403 mfa_required, abre o diálogo, confere o código
 * (POST /auth/2fa/verify) e roda fn de novo. Cancelar rejeita com ApiError 'mfa_cancelled'.
 */
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography } from '@mui/material';
import { useRef, useState } from 'react';
import { authApi } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';

type Pending = { resolve: () => void; reject: (e: unknown) => void };

export function useMfaStepUp() {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(''); const [recovery, setRecovery] = useState(false);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const pending = useRef<Pending | null>(null);

  const ask = () => new Promise<void>((resolve, reject) => { pending.current = { resolve, reject }; setCode(''); setErr(''); setRecovery(false); setOpen(true); });
  const close = () => { setOpen(false); pending.current?.reject(new ApiError(0, 'mfa_cancelled', 'Alteração cancelada.')); pending.current = null; };
  const confirm = async () => {
    const c = code.trim();
    if (!recovery && !/^\d{3}\s?\d{3}$/.test(c)) { setErr('Digite os 6 números que aparecem no Google Authenticator.'); return; }
    setBusy(true); setErr('');
    try {
      await authApi.mfaVerify(recovery ? { recoveryCode: c } : { code: c });
      setOpen(false); pending.current?.resolve(); pending.current = null;
    } catch (x) { setErr(x instanceof ApiError ? x.message : 'Não foi possível conferir o código.'); }
    finally { setBusy(false); }
  };

  async function guard<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof ApiError) || e.code !== 'mfa_required') throw e;
      await ask();
      return fn();
    }
  }

  const dialog = (
    <Dialog open={open} onClose={() => !busy && close()} maxWidth="xs" fullWidth>
      <DialogTitle>Confirme com o Google Authenticator<Typography variant="caption" component="div">A última verificação foi há mais de 15 min.</Typography></DialogTitle>
      <DialogContent>
        <TextField key={recovery ? 'r' : 'c'} autoFocus fullWidth sx={{ mt: 1 }} label={recovery ? 'Código de recuperação' : 'Código de 6 números'} value={code} autoComplete="one-time-code"
          onChange={(e) => setCode(recovery ? e.target.value.toUpperCase() : e.target.value.replace(/[^\d ]/g, ''))}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } }}
          slotProps={{ htmlInput: recovery ? { maxLength: 12 } : { inputMode: 'numeric', maxLength: 7, style: { fontFamily: 'IBM Plex Mono', fontSize: 22, letterSpacing: 6, textAlign: 'center' } } }} />
        <Button size="small" sx={{ mt: 1 }} onClick={() => { setRecovery(!recovery); setCode(''); setErr(''); }}>{recovery ? 'Usar o código do app' : 'Usar um código de recuperação'}</Button>
        {err && <Alert severity="error" variant="outlined" sx={{ mt: 1 }}>{err}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button variant="outlined" onClick={close} disabled={busy}>Cancelar</Button>
        <Button variant="contained" onClick={confirm} disabled={busy}>{busy ? 'Conferindo…' : 'Confirmar e salvar'}</Button>
      </DialogActions>
    </Dialog>
  );
  return { guard, dialog };
}
