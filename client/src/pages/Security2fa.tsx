/**
 * 0.18.18 · Verificação em duas etapas (Google Authenticator / TOTP).
 *  - Ativação (obrigatória para quem pode editar campanhas Google Ads: o AppShell manda para cá antes de qualquer tela).
 *  - Depois de ativo: códigos de recuperação restantes, "esquecer este computador" e desativar (só quem não é obrigado).
 * Tela fora do AppShell (como o Login), para funcionar enquanto o servidor bloqueia o resto do dash (403 mfa_setup_required).
 */
import { Alert, Box, Button, Card, CircularProgress, Stack, TextField, Typography } from '@mui/material';
import ContentCopyRoundedIcon from '@mui/icons-material/ContentCopyRounded';
import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { authApi } from '@/lib/api/endpoints';
import { ApiError } from '@/lib/api/client';
import { Logo } from '@/components/ui/Logo';
import type { MfaInfo, MfaSetup } from '@/types/api';

const SIX = /^\d{3}\s?\d{3}$/;
const msg = (x: unknown) => (x instanceof ApiError ? x.message : 'Algo deu errado.');

export default function Security2faPage() {
  const { user, loading, refresh, logout } = useAuth();
  const navigate = useNavigate();
  const [info, setInfo] = useState<MfaInfo | null>(null);
  const [setup, setSetup] = useState<MfaSetup | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [done, setDone] = useState('');
  const [copied, setCopied] = useState(false);

  const load = async () => { try { setInfo(await authApi.mfa()); } catch (x) { setErr(msg(x)); } };
  useEffect(() => { if (user) load(); }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (fn: () => Promise<void>) => async () => { if (busy) return; setErr(''); setDone(''); setBusy(true); try { await fn(); } catch (x) { setErr(msg(x)); } finally { setBusy(false); } };
  const start = run(async () => { setSetup(await authApi.mfaSetup()); setCode(''); });
  const activate = run(async () => {
    if (!SIX.test(code.trim())) throw new ApiError(0, 'v', 'Digite os 6 números que aparecem no Google Authenticator.');
    const r = await authApi.mfaActivate(code.trim());
    setCodes(r.recoveryCodes); setSetup(null); setCode('');
    await refresh(); await load();
  });
  const disable = run(async () => {
    if (!SIX.test(code.trim())) throw new ApiError(0, 'v', 'Digite o código atual do Google Authenticator para desativar.');
    await authApi.mfaDisable({ code: code.trim() }); setCode('');
    await refresh(); await load(); setDone('Verificação em duas etapas desativada.');
  });
  const forget = run(async () => { await authApi.mfaForgetDevice(); setDone('Pronto: este computador volta a pedir o código no próximo login.'); });

  if (!loading && !user) return <Navigate to="/login" replace />;
  if (!user || !info) return <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center' }}>{err ? <Alert severity="error" variant="outlined">{err}</Alert> : <CircularProgress />}</Box>;

  const copyCodes = () => { navigator.clipboard?.writeText(codes!.join('\n')).then(() => setCopied(true)).catch(() => {}); };
  const head = (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}><Logo /><Box><Typography sx={{ fontFamily: 'Sora', fontWeight: 700, fontSize: 16.5 }}>Pluto Mídia</Typography><Typography variant="caption">Media Intelligence</Typography></Box></Stack>
  );
  const codeField = (label: string) => (
    <TextField label={label} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} autoComplete="one-time-code" fullWidth
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (setup ? activate : disable)(); } }}
      slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 7, style: { fontFamily: 'IBM Plex Mono', fontSize: 22, letterSpacing: 6, textAlign: 'center' } } }} />
  );

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', px: 2, py: 4 }}>
      <Card sx={{ width: setup ? 'min(640px, 100%)' : 'min(460px, 100%)', p: 3.5 }}>
        <Stack spacing={2.25}>
          {head}

          {/* códigos de recuperação: aparecem UMA vez, logo depois da ativação */}
          {codes && (<>
            <Box><Typography variant="h1" sx={{ fontSize: 20 }}>Verificação em duas etapas ativada</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>Guarde estes códigos de recuperação em lugar seguro. Se perder o celular, cada um permite entrar uma vez. <b>Eles não aparecem de novo.</b></Typography></Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 1, fontFamily: 'IBM Plex Mono', fontSize: 16, letterSpacing: 1.5, p: 2, borderRadius: 2, bgcolor: 'action.hover', textAlign: 'center' }}>
              {codes.map((c) => <span key={c}>{c}</span>)}
            </Box>
            <Button variant="outlined" startIcon={<ContentCopyRoundedIcon />} onClick={copyCodes}>{copied ? 'Copiados' : 'Copiar códigos'}</Button>
            <Button variant="contained" size="large" onClick={() => navigate('/', { replace: true })}>Já guardei, ir para o dash</Button>
          </>)}

          {/* ativação */}
          {!codes && !info.enabled && !setup && (<>
            <Box><Typography variant="h1" sx={{ fontSize: 20 }}>Proteja sua conta</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>{info.required
                ? 'Obrigatório para quem pode mexer em campanhas. Leva 1 minuto.'
                : 'Opcional para o seu usuário: além da senha, o login pede um código do celular.'}</Typography></Box>
            <Typography variant="body2">Você vai precisar do <b>Google Authenticator</b> (ou Authy / Microsoft Authenticator) instalado no celular.</Typography>
            <Button variant="contained" size="large" onClick={start} disabled={busy}>{busy ? 'Gerando…' : 'Começar'}</Button>
          </>)}
          {!codes && setup && (<>
            <Box><Typography variant="h1" sx={{ fontSize: 20 }}>Proteja sua conta</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>{info.required ? 'Obrigatório para quem pode mexer em campanhas. Leva 1 minuto.' : 'Leva 1 minuto.'}</Typography></Box>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2.5} sx={{ alignItems: { xs: 'stretch', sm: 'flex-start' } }}>
              <Box component="ol" sx={{ m: 0, pl: 2.5, flex: 1, '& li': { mb: 1.25 } }}>
                <li><Typography variant="body2">Instale o <b>Google Authenticator</b> no celular.</Typography></li>
                <li><Typography variant="body2">Toque em <b>+</b> → <b>Ler código QR</b> e aponte para o código ao lado.</Typography>
                  <Typography variant="caption" component="div" sx={{ mt: 0.5 }}>Sem câmera? Digite a chave: <Box component="span" sx={{ fontFamily: 'IBM Plex Mono', userSelect: 'all', wordBreak: 'break-all' }}>{setup.secret}</Box></Typography></li>
                <li><Typography variant="body2">Digite o código que apareceu no app.</Typography></li>
              </Box>
              <Box component="img" src={setup.qrDataUrl} alt="QR code para o Google Authenticator" sx={{ width: 180, height: 180, alignSelf: 'center', bgcolor: '#fff', p: 1, borderRadius: 2 }} />
            </Stack>
            {codeField('Código de 6 números')}
            <Button variant="contained" size="large" onClick={activate} disabled={busy}>{busy ? 'Ativando…' : 'Ativar verificação em duas etapas'}</Button>
            <Button onClick={() => { setSetup(null); setCode(''); setErr(''); }}>Voltar</Button>
          </>)}

          {/* já ativo */}
          {!codes && info.enabled && (<>
            <Box><Typography variant="h1" sx={{ fontSize: 20 }}>Verificação em duas etapas</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>Ativa. O login pede o código do Google Authenticator{info.required ? ', e editar campanhas pede o código de novo quando o último tiver mais de 15 min' : ''}.</Typography></Box>
            <Alert severity={info.recoveryLeft <= 2 ? 'warning' : 'info'} variant="outlined">
              {info.recoveryLeft} de 6 códigos de recuperação ainda não usados.{info.recoveryLeft <= 2 ? ' Se acabarem e você perder o celular, peça a um Admin para resetar o 2FA.' : ''}
            </Alert>
            <Button variant="outlined" onClick={forget} disabled={busy}>Esquecer este computador</Button>
            {!info.required && (<>
              {codeField('Código atual (para desativar)')}
              <Button color="error" variant="outlined" onClick={disable} disabled={busy}>Desativar verificação em duas etapas</Button>
            </>)}
            <Button variant="contained" onClick={() => navigate('/', { replace: true })}>Voltar para o dash</Button>
          </>)}

          {done && <Alert severity="success" variant="outlined">{done}</Alert>}
          {err && <Alert severity="error" variant="outlined">{err}</Alert>}
          {!codes && user.mfaSetupRequired && <Button size="small" onClick={() => logout()}>Sair</Button>}
        </Stack>
      </Card>
    </Box>
  );
}
