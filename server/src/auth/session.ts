import type { NextFunction, Request, Response } from 'express';
import { config } from '../config.js';
import { one, q } from '../db.js';
import { HttpError } from '../lib/http.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { capsOf, isAdminRole, type Capability, type Role } from './permissions.js';

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  squadIds: string[];                 // Gerente: Squads que ele vê (vários)
  companyIds: string[];               // Empresas em que é sócio
  /** Gestor: domínios que ele gere e as contas que usa em cada um */
  domains: { domain: string; googleAccounts: string[]; metaAccounts: string[] }[];
  status: 'active' | 'invited' | 'disabled';
  mustChangePassword: boolean;
  isMainAdmin: boolean;
  /** 0.18: libera a criação automatizada de campanhas Meta. Só o SuperAdmin atribui. */
  canCreateMetaCampaigns: boolean;
  /** 0.18.14: libera o Fluxo de caixa (faturas de cartão). Só o SuperAdmin atribui. */
  canUseCashflow: boolean;
  /** 0.18.61: editar campanhas Google Ads pelo dash — todo usuário com o módulo Google Ads (sem flag). Gestor/Gerente: 2FA. */
  canEditGoogleAds: boolean;
  /** 0.18.61: pausar/ativar/excluir campanha, conjunto e anúncio Meta — todo usuário com o módulo Meta Ads (sem flag). Gestor/Gerente: 2FA. */
  canEditMetaAds: boolean;
  /** 0.18.26: libera a Agência Autônoma de Arbitragem (/agencia). Só o SuperAdmin atribui. */
  canUseAgency: boolean;
  /** 0.18.18: verificação em duas etapas (Google Authenticator) ativa. */
  mfaEnabled: boolean;
  /** 0.18.61: 2FA obrigatório — todo Gestor e Gerente (todos podem editar campanhas; Admin e SuperAdmin nunca são obrigados). */
  mfaRequired: boolean;
  /** 0.18.18: precisa ativar o 2FA antes de usar o dash (obrigado e ainda não ativou). */
  mfaSetupRequired: boolean;
  /** 0.18.8: Gestor — comissão progressiva (faixas do painel) ou fixa (commissionPct %). */
  commissionMode: 'progressive' | 'fixed';
  commissionPct: number | null;
  /** 0.18.10: faixas da progressiva do próprio gestor (moeda commissionTierCurrency) */
  commissionTiers: { from: number; pct: number }[] | null;
  commissionTierCurrency: 'BRL' | 'USD' | 'EUR';
  permissions: Capability[];
}
declare global {
  namespace Express { interface Request { user?: SessionUser; sessionHash?: string; /** 0.18.18: quando o 2FA foi conferido nesta sessão */ mfaAt?: Date | null } }
}

export const USER_SQL = `
  SELECT u.id::text, u.name, u.email, u.role, u.status, u.must_change_password AS "mustChangePassword", u.is_main_admin AS "isMainAdmin", u.can_create_meta_campaigns AS "canCreateMetaCampaigns", u.can_use_cashflow AS "canUseCashflow",
         u.can_use_arbitrage_agency AS "canUseAgency", (u.totp_enabled_at IS NOT NULL) AS "mfaEnabled",
         (u.role IN ('gestor', 'gerente')) AS "mfaRequired",
         (u.role IN ('gestor', 'gerente') AND u.totp_enabled_at IS NULL) AS "mfaSetupRequired",
         u.commission_mode AS "commissionMode", u.commission_pct::float AS "commissionPct",
         u.commission_tiers AS "commissionTiers", u.commission_tier_currency AS "commissionTierCurrency",
         COALESCE((SELECT array_agg(su.squad_id::text ORDER BY su.squad_id) FROM squad_users su WHERE su.user_id = u.id), '{}') AS "squadIds",
         COALESCE((SELECT array_agg(cu.company_id::text ORDER BY cu.company_id) FROM company_users cu WHERE cu.user_id = u.id), '{}') AS "companyIds",
         COALESCE((SELECT json_agg(json_build_object(
             'domain', d.hostname,
             'googleAccounts', COALESCE((SELECT array_agg(a.id::text ORDER BY a.name) FROM domain_manager_accounts x JOIN integration_accounts a ON a.id = x.account_id WHERE x.domain_id = dm.domain_id AND x.user_id = dm.user_id AND a.provider = 'google-ads'), '{}'),
             'metaAccounts',   COALESCE((SELECT array_agg(a.id::text ORDER BY a.name) FROM domain_manager_accounts x JOIN integration_accounts a ON a.id = x.account_id WHERE x.domain_id = dm.domain_id AND x.user_id = dm.user_id AND a.provider = 'meta'), '{}')
           ) ORDER BY d.hostname) FROM domain_managers dm JOIN domains d ON d.id = dm.domain_id WHERE dm.user_id = u.id), '[]'::json) AS "domains"
    FROM users u`;

export async function loadUser(id: string): Promise<SessionUser | null> {
  const u = await one<Omit<SessionUser, 'permissions' | 'canEditGoogleAds' | 'canEditMetaAds'>>(`${USER_SQL} WHERE u.id = $1`, [id]);
  if (!u) return null;
  const permissions = await capsOf(u.role);
  // 0.18.61: editar Google Ads / Meta Ads vale para todo usuário que vê o módulo (a flag can_edit_google_ads deixou de ser usada)
  return { ...u, permissions, canEditGoogleAds: permissions.includes('campaigns.google.view'), canEditMetaAds: permissions.includes('campaigns.meta.view') };
}

const cookieOpts = () => ({ httpOnly: true, secure: config.session.secure, sameSite: 'lax' as const, path: '/', maxAge: config.session.days * 864e5 });

/** `mfa`: o 2º fator foi conferido agora (login com código) — já abre a "sessão de edição" de 15 min. */
export async function startSession(req: Request, res: Response, userId: string, o: { mfa?: boolean } = {}) {
  const token = randomToken(32);
  await q(`INSERT INTO sessions (token_hash, user_id, expires_at, ip, user_agent, mfa_at) VALUES ($1, $2, now() + make_interval(days => $3), $4, $5, CASE WHEN $6 THEN now() END)`,
    [sha256(token), userId, config.session.days, req.ip ?? null, String(req.headers['user-agent'] ?? '').slice(0, 300), !!o.mfa]);
  await q('UPDATE users SET last_login_at = now() WHERE id = $1', [userId]);
  res.cookie(config.session.cookie, token, cookieOpts());
}
export async function endSession(req: Request, res: Response) {
  if (req.sessionHash) await q('DELETE FROM sessions WHERE token_hash = $1', [req.sessionHash]);
  res.clearCookie(config.session.cookie, { ...cookieOpts(), maxAge: undefined });
}
/** Encerra todas as sessões do usuário (troca de senha, desativação, exclusão). */
export async function killSessions(userId: string, exceptHash?: string) {
  await q('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> COALESCE($2, \'\')', [userId, exceptHash ?? null]);
  await q('DELETE FROM trusted_devices WHERE user_id = $1', [userId]);   // 0.18.18: senha nova → todo computador volta a pedir o código
}

/** Lê o cookie, valida a sessão e carrega req.user. 401 se não houver. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[config.session.cookie];
  if (!token || typeof token !== 'string') return next(new HttpError(401, 'unauthenticated', 'Sessão expirada. Entre de novo.'));
  const hash = sha256(token);
  const s = await one<{ user_id: string; mfa_at: Date | null }>('SELECT user_id::text, mfa_at FROM sessions WHERE token_hash = $1 AND expires_at > now()', [hash]);
  if (!s) return next(new HttpError(401, 'unauthenticated', 'Sessão expirada. Entre de novo.'));
  const u = await loadUser(s.user_id);
  if (!u || u.status === 'disabled') return next(new HttpError(401, 'unauthenticated', 'Usuário sem acesso.'));
  req.user = u;
  req.sessionHash = hash;
  req.mfaAt = s.mfa_at;
  next();
}

/** 0.18.18: quem é obrigado a ter 2FA (0.18.61: todo Gestor e Gerente) e ainda não ativou não usa o dash (só /auth/*, montado antes). */
export const requireMfaSetupDone = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.mfaSetupRequired ? next(new HttpError(403, 'mfa_setup_required', 'Ative a verificação em duas etapas para continuar.')) : next();

/** 0.18.18: edição de campanhas Google Ads. 0.18.61: sem flag — basta o módulo Google Ads; Gestor e Gerente também precisam de 2FA ativo. */
export const requireGoogleAdsEdit = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user?.canEditGoogleAds) return next(new HttpError(403, 'forbidden_module', 'O módulo Google Ads não está liberado para o seu usuário.'));
  if (req.user.mfaRequired && !req.user.mfaEnabled) return next(new HttpError(403, 'mfa_setup_required', 'Ative a verificação em duas etapas para editar campanhas.'));
  next();
};

/** 0.18.61: pausar/ativar/excluir campanha, conjunto e anúncio Meta — sem flag, basta o módulo Meta Ads; Gestor e Gerente também precisam de 2FA ativo. */
export const requireMetaAdsEdit = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.user?.canEditMetaAds) return next(new HttpError(403, 'forbidden_module', 'O módulo Meta Ads não está liberado para o seu usuário.'));
  if (req.user.mfaRequired && !req.user.mfaEnabled) return next(new HttpError(403, 'mfa_setup_required', 'Ative a verificação em duas etapas para editar campanhas.'));
  next();
};

/**
 * 0.18.18: toda rota que ALTERA algo no Google Ads exige, de quem é obrigado a ter 2FA (Gestor/Gerente), o código conferido
 * nesta sessão há menos de 15 min (conferido aqui, não só na tela). 0.18.19: Admin e SuperAdmin não são obrigados.
 */
export const requireFreshMfa = (req: Request, _res: Response, next: NextFunction) =>
  !req.user?.mfaRequired || req.mfaAt && Date.now() - new Date(req.mfaAt).getTime() < MFA_FRESH_MS ? next()
    : next(new HttpError(403, 'mfa_required', 'Confirme com o código do Google Authenticator para continuar.'));
export const MFA_FRESH_MS = 15 * 60_000;

/** Bloqueia o módulo se o papel do usuário não tiver a permissão. */
export const requireCap = (cap: Capability) => (req: Request, _res: Response, next: NextFunction) =>
  req.user?.permissions.includes(cap) ? next() : next(new HttpError(403, 'forbidden_module', 'Este módulo não está liberado para o seu usuário.'));

/** /admin/* é só Admin ou SuperAdmin, sempre. */
export const requireAdmin = (req: Request, _res: Response, next: NextFunction) =>
  req.user && isAdminRole(req.user.role) ? next() : next(new HttpError(403, 'forbidden', 'Área exclusiva de Admin.'));

/** Conectar integrações e mudar a frequência do sync: só SuperAdmin. */
export const requireSuperAdmin = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.role === 'superadmin' ? next() : next(new HttpError(403, 'superadmin_only', 'Só o SuperAdmin pode conectar integrações e mudar a frequência de sincronização.'));

/** Criação automatizada de campanhas Meta (0.18): exige a flag can_create_meta_campaigns no usuário (atribuída só pelo SuperAdmin). */
export const requireMetaCampaigns = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.canCreateMetaCampaigns ? next() : next(new HttpError(403, 'meta_campaigns_disabled', 'A criação de campanhas Meta não está liberada para o seu usuário.'));

/** Fluxo de caixa por faturas de cartão (0.18.14): exige a flag can_use_cashflow no usuário (atribuída só pelo SuperAdmin). */
export const requireCashflow = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.canUseCashflow ? next() : next(new HttpError(403, 'cashflow_disabled', 'O Fluxo de caixa não está liberado para o seu usuário.'));

/**
 * Agência Autônoma de Arbitragem (0.18.26): exige a flag can_use_arbitrage_agency no usuário (atribuída só pelo SuperAdmin).
 * 0.18.27: sem a flag a rota responde como inexistente (404 igual ao de qualquer rota desconhecida), sem revelar o módulo.
 * Vale também para SuperAdmin: o papel não dá acesso sozinho, ele precisa se autorizar em Usuários & Squads.
 */
export const requireAgency = (req: Request, _res: Response, next: NextFunction) =>
  req.user?.canUseAgency ? next() : next(new HttpError(404, 'not_found', `Rota não encontrada: ${req.method} ${req.baseUrl}${req.path === '/' ? '' : req.path}`));

/** Senha nova precisa: 10+ caracteres, letra e número. */
export function checkPasswordStrength(p: string) {
  if (p.length < 10 || !/[A-Za-z]/.test(p) || !/\d/.test(p)) throw new HttpError(422, 'weak_password', 'A senha precisa de 10 caracteres ou mais, com letras e números.');
}
