import { Alert, Box, Button, Card, Divider, Stack, TextField, Typography } from '@mui/material';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { authApi } from '@/lib/api/endpoints';
import { ApiError, IS_MOCK } from '@/lib/api/client';
import { Logo } from '@/components/ui/Logo';

type View = 'login' | 'mfa' | 'forgot' | 'change' | 'reset';
/** Mesma regra do servidor: 10+ caracteres, com letras e números. */
const weak = (p: string) => p.length < 10 || !/[A-Za-z]/.test(p) || !/\d/.test(p);

export default function LoginPage() {
  const [params] = useSearchParams();
  const resetToken = params.get('reset');
  const [view, setView] = useState<View>(resetToken ? 'reset' : params.get('change') ? 'change' : 'login');
  const [done, setDone] = useState('');
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [pw2, setPw2] = useState('');
  const [err, setErr] = useState(''); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false);
  // 0.18.18: 2º passo do login (código do Google Authenticator ou de recuperação)
  const [code, setCode] = useState(''); const [useRecovery, setUseRecovery] = useState(false);
  const { user, loading, login, login2fa, refresh } = useAuth();
  const navigate = useNavigate();
  // 0.18.34: quem já tem sessão válida (ex.: abriu /login por um favorito ou voltou com o botão Voltar) vai direto para o dash
  useEffect(() => {
    if (!loading && user && view === 'login' && !user.mustChangePassword) navigate(user.mfaSetupRequired ? '/seguranca/2fa' : '/', { replace: true });
  }, [loading, user, view, navigate]);
  // Sem depender do submit do formulário: em prévias com sandbox (sem allow-forms) o submit é bloqueado pelo navegador.
  const run = (fn: () => Promise<void>) => async (e?: { preventDefault: () => void }) => {
    e?.preventDefault(); if (busy) return; setErr(''); setBusy(true);
    try { await fn(); } catch (x) { setErr(x instanceof ApiError ? x.message : 'Algo deu errado.'); } finally { setBusy(false); }
  };
  const enter = (u: { mustChangePassword: boolean; mfaSetupRequired?: boolean }) => {
    if (u.mustChangePassword) setView('change');
    else navigate(u.mfaSetupRequired ? '/seguranca/2fa' : '/', { replace: true });
  };
  const submitLogin = run(async () => { const u = await login(email, pw); if (!u) { setCode(''); setUseRecovery(false); setView('mfa'); return; } enter(u); });
  const submitMfa = run(async () => {
    const c = code.trim();
    if (!useRecovery && !/^\d{3}\s?\d{3}$/.test(c)) throw new ApiError(0, 'v', 'Digite os 6 números que aparecem no Google Authenticator.');
    if (useRecovery && c.replace(/[^A-Za-z0-9]/g, '').length !== 8) throw new ApiError(0, 'v', 'O código de recuperação tem 8 letras e números (ex.: 7Q2K-9XMP).');
    try { enter(await login2fa(useRecovery ? { recoveryCode: c } : { code: c })); }
    catch (x) { if (x instanceof ApiError && (x.code === 'mfa_challenge_expired' || x.code === 'mfa_locked')) { setPw(''); setView('login'); } throw x; }
  });
  const submitForgot = run(async () => { await authApi.forgot(email); setSent(true); });
  const submitChange = run(async () => {
    if (weak(pw)) throw new ApiError(0, 'v', 'A senha precisa de 10 caracteres ou mais, com letras e números.');
    if (pw !== pw2) throw new ApiError(0, 'v', 'As senhas não conferem.');
    await authApi.changePassword(null, pw); await refresh(); navigate('/', { replace: true });
  });
  const submitReset = run(async () => {
    if (weak(pw)) throw new ApiError(0, 'v', 'A senha precisa de 10 caracteres ou mais, com letras e números.');
    if (pw !== pw2) throw new ApiError(0, 'v', 'As senhas não conferem.');
    await authApi.resetPassword(resetToken ?? '', pw);
    setPw(''); setPw2(''); setView('login'); setDone('Senha criada. Entre com o seu e-mail e a nova senha.'); navigate('/login', { replace: true });
  });
  const current = view === 'login' ? submitLogin : view === 'mfa' ? submitMfa : view === 'forgot' ? submitForgot : view === 'reset' ? submitReset : submitChange;

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', px: 2, py: 4 }}>
      <Card component="form" noValidate onSubmit={(e: FormEvent) => { e.preventDefault(); current(); }}
        onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); current(); } }} sx={{ width: 'min(410px, 100%)', p: 3.5 }}>
        <Stack spacing={2.25}>
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }} ><Logo /><Box><Typography sx={{ fontFamily: 'Sora', fontWeight: 700, fontSize: 16.5 }}>Pluto Mídia</Typography><Typography variant="caption">Media Intelligence</Typography></Box></Stack>
          {view === 'login' && (<>
            <TextField label="E-mail ou usuário" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required fullWidth />
            <TextField label="Senha" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required fullWidth />
          </>)}
          {view === 'mfa' && (<>
            <Box><Typography variant="h1" sx={{ fontSize: 20 }}>Verificação em duas etapas</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>{useRecovery
                ? 'Digite um dos códigos de recuperação que você guardou ao ativar. Cada código funciona uma vez só.'
                : <>Abra o Google Authenticator no celular e digite o código de 6 números da conta <b>Pluto · {email}</b>.</>}</Typography></Box>
            <TextField key={useRecovery ? 'rec' : 'otp'} label={useRecovery ? 'Código de recuperação' : 'Código de 6 números'} value={code} onChange={(e) => setCode(useRecovery ? e.target.value.toUpperCase() : e.target.value.replace(/[^\d ]/g, ''))}
              autoFocus required fullWidth autoComplete="one-time-code"
              slotProps={{ htmlInput: useRecovery ? { maxLength: 12, style: { fontFamily: 'IBM Plex Mono', letterSpacing: 2 } } : { inputMode: 'numeric', maxLength: 7, style: { fontFamily: 'IBM Plex Mono', fontSize: 22, letterSpacing: 6, textAlign: 'center' } } }} />
            <Typography variant="caption" color="text.secondary">Depois de entrar, você continua conectado neste navegador por 15 dias (ou até sair).</Typography>
          </>)}
          {view === 'forgot' && (<>
            <Box><Typography variant="h1" sx={{ fontSize: 20 }}>Esqueci minha senha</Typography><Typography color="text.secondary" sx={{ mt: 0.75 }}>Se o e-mail estiver cadastrado, enviamos um link para criar uma nova senha.</Typography></Box>
            <TextField label="E-mail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required fullWidth />
            {sent && <Alert severity="info" variant="outlined">Se {email} estiver cadastrado, o link chega em alguns minutos.</Alert>}
          </>)}
          {done && view === 'login' && <Alert severity="success" variant="outlined">{done}</Alert>}
          {(view === 'change' || view === 'reset') && (<>
            <Box><Typography variant="h1" sx={{ fontSize: 20 }}>{view === 'reset' ? 'Nova senha' : 'Crie sua senha'}</Typography><Typography color="text.secondary" sx={{ mt: 0.75 }}>{view === 'reset' ? 'Escolha uma senha nova para a sua conta.' : 'Por segurança, troque a senha temporária no primeiro acesso.'}</Typography></Box>
            <TextField label="Nova senha (10+ caracteres, letras e números)" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" required fullWidth />
            <TextField label="Repita a nova senha" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" required fullWidth />
          </>)}
          {err && <Alert severity="error" variant="outlined">{err}</Alert>}
          <Button type="button" onClick={() => current()} variant="contained" size="large" disabled={busy}>{view === 'login' ? (busy ? 'Entrando…' : 'Entrar') : view === 'mfa' ? (busy ? 'Verificando…' : 'Verificar') : view === 'forgot' ? 'Enviar link' : view === 'reset' ? 'Salvar nova senha' : 'Salvar e entrar'}</Button>
          {view === 'login' ? <Button onClick={() => setView('forgot')}>Esqueci minha senha</Button> : view === 'forgot' && <Button onClick={() => { setView('login'); setSent(false); }}>Voltar para o login</Button>}
          {view === 'mfa' && (
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <Button onClick={() => { setView('login'); setPw(''); setErr(''); }}>Voltar</Button>
              <Button onClick={() => { setUseRecovery(!useRecovery); setCode(''); setErr(''); }}>{useRecovery ? 'Usar o código do app' : 'Usar um código de recuperação'}</Button>
            </Stack>
          )}
          {IS_MOCK && view === 'login' && (<>
            <Divider />
            <Typography variant="overline">Modo demonstração (mock)</Typography>
            <Button variant="outlined" onClick={() => { setEmail('admin@exemplo.com'); setPw('admin123'); }} sx={{ justifyContent: 'space-between' }}>SuperAdmin<Typography variant="caption">admin@exemplo.com · admin123</Typography></Button>
            <Button variant="outlined" onClick={() => { setEmail('ops@exemplo.com'); setPw('admin123'); }} sx={{ justifyContent: 'space-between' }}>Admin<Typography variant="caption">ops@exemplo.com · admin123</Typography></Button>
            <Button variant="outlined" onClick={() => { setEmail('gestor@exemplo.com'); setPw('gestor123'); }} sx={{ justifyContent: 'space-between' }}>Gestor · 2 domínios<Typography variant="caption">gestor@exemplo.com · gestor123</Typography></Button>
            <Button variant="outlined" onClick={() => { setEmail('socio@exemplo.com'); setPw('socio123'); }} sx={{ justifyContent: 'space-between' }}>Gerente · sócio das 2 Empresas<Typography variant="caption">socio@exemplo.com · socio123</Typography></Button>
          </>)}
        </Stack>
      </Card>
    </Box>
  );
}
