import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { authApi } from '@/lib/api/endpoints';
import { ApiError, setUnauthorizedHandler } from '@/lib/api/client';
import type { Capability, User } from '@/types/api';

interface AuthCtx {
  user: User | null;
  loading: boolean;
  /** 0.18.34: a sessão ainda não pôde ser conferida (sem rede / servidor fora). Continua tentando; NÃO manda para o login. */
  offline: boolean;
  /** Tenta conferir a sessão agora (botão "Tentar de novo"). */
  retry: () => void;
  /** Admin ou SuperAdmin (área de administração). */
  isAdmin: boolean;
  canFinance: boolean;
  /** Único que conecta integrações e muda a frequência do sync. */
  isSuperAdmin: boolean;
  /** 0.18: tem a flag can_create_meta_campaigns (atribuída só pelo SuperAdmin). O servidor também confere (403). */
  canMetaCampaigns: boolean;
  /** 0.18.14: tem a flag can_use_cashflow (atribuída só pelo SuperAdmin). O servidor também confere (403). */
  canCashflow: boolean;
  /** 0.18.61: edita Google Ads — todo usuário com o módulo Google Ads (sem flag). O servidor também confere e exige 2FA de Gestor/Gerente. */
  canEditGoogleAds: boolean;
  /** 0.18.61: pausa/ativa/exclui campanha, conjunto e anúncio Meta — todo usuário com o módulo Meta Ads (sem flag). */
  canEditMetaAds: boolean;
  /** 0.18.26: tem a flag can_use_arbitrage_agency (atribuída só pelo SuperAdmin). O servidor também confere (403). */
  canAgency: boolean;
  /** Pode usar o módulo? Vem de user.permissions (o servidor também confere e responde 403). */
  can: (cap: Capability) => boolean;
  /** null = senha certa, falta o código do 2FA (chamar login2fa). */
  login: (email: string, password: string) => Promise<User | null>;
  /** 0.18.18: 2º passo do login (código do app ou de recuperação). */
  login2fa: (b: { code?: string; recoveryCode?: string }) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

/** Sessão = cookie httpOnly gravado pelo Node no /auth/login. Aqui só lemos /auth/me. */
export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [offline, setOffline] = useState(false);

  /**
   * Confere a sessão no servidor. Só um 401 significa "sem sessão" (vai para o login).
   * 0.18.34: erro de rede/timeout/5xx mantém o estado e repassa o erro: no celular a aba volta do segundo plano
   * (ou é recarregada pelo sistema) antes da rede acordar, e antes isso jogava o usuário no login com a sessão válida.
   */
  const refresh = useCallback(async () => {
    try { setUser((await authApi.me()).user); setOffline(false); setLoading(false); }
    catch (e) { if (e instanceof ApiError && e.status === 401) { setUser(null); setOffline(false); setLoading(false); } else throw e; }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => { setUser(null); qc.clear(); navigate('/login', { replace: true }); });
  }, [qc, navigate]);

  // Conferência inicial com novas tentativas (1 s, 2 s, 4 s… até 15 s) e na hora em que a rede volta ou a aba reaparece.
  const attemptRef = useRef<() => void>(() => {});
  useEffect(() => {
    let stop = false, pending = true, busy = false, tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const attempt = async () => {
      if (stop || !pending || busy) return;
      clearTimeout(timer); busy = true;
      try { await refresh(); pending = false; }
      catch { if (!stop) { setOffline(true); tries += 1; timer = setTimeout(attempt, Math.min(15_000, 1000 * 2 ** (tries - 1))); } }
      finally { busy = false; }
    };
    const wake = () => { if (document.visibilityState === 'visible') { tries = 0; void attempt(); } };
    attemptRef.current = wake;
    window.addEventListener('online', wake);
    document.addEventListener('visibilitychange', wake);
    void attempt();
    return () => { stop = true; clearTimeout(timer); window.removeEventListener('online', wake); document.removeEventListener('visibilitychange', wake); };
  }, [refresh]);
  const retry = useCallback(() => attemptRef.current(), []);

  const login = async (email: string, password: string) => { const r = await authApi.login({ email, password }); if (r.mfaRequired || !r.user) return null; setUser(r.user); return r.user; };
  const login2fa = async (b: { code?: string; recoveryCode?: string }) => { const { user } = await authApi.login2fa(b); setUser(user); return user; };
  const logout = async () => { await authApi.logout().catch(() => {}); setUser(null); qc.clear(); navigate('/login', { replace: true }); };

  const can = (cap: Capability) => !!user && (user.role === 'superadmin' || !!user.permissions?.includes(cap));
  const isAdmin = user?.role === 'admin' || user?.role === 'superadmin';
  // Finance: Admin/SuperAdmin e sócios de alguma Empresa (o servidor confere de novo)
  const canFinance = user?.role === 'superadmin' || !!user?.companyIds?.length;   // 0.18.11: Admin só nas Empresas em que é sócio
  return <Ctx.Provider value={{ user, loading, offline, retry, isAdmin, isSuperAdmin: user?.role === 'superadmin', canMetaCampaigns: !!user?.canCreateMetaCampaigns, canCashflow: !!user?.canUseCashflow, canEditGoogleAds: can('campaigns.google.view'), canEditMetaAds: can('campaigns.meta.view'), canAgency: !!user?.canUseAgency, canFinance, can, login, login2fa, logout, refresh }}>{children}</Ctx.Provider>;
}
export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth fora do AuthProvider');
  return c;
}
