import argon2 from 'argon2';
import { Router, type Request, type Response } from 'express';
import QRCode from 'qrcode';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { one, q, tx } from '../db.js';
import { HttpError, parse } from '../lib/http.js';
import { randomToken, sha256 } from '../lib/crypto.js';
import { resetEmail, sendMail } from '../lib/mailer.js';
import { checkPasswordStrength, endSession, killSessions, loadUser, MFA_FRESH_MS, requireAuth, startSession } from '../auth/session.js';
import { config } from '../config.js';
import { newSecret, otpauthUrl } from '../lib/totp.js';
import { checkSecondFactor, clearMfa, finishEnrollment, lockedError, lockedUntil, logSecurity, recoveryLeft, startEnrollment } from '../services/mfa.js';

export const authRouter = Router();

// 10 tentativas ERRADAS por 15 min por IP (o Nginx repassa o IP real; ver app.set('trust proxy')).
// Logins certos não contam: várias pessoas no mesmo escritório (mesmo IP) entram normalmente.
const loginLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, skipSuccessfulRequests: true, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: { code: 'too_many_attempts', message: 'Muitas tentativas. Espere alguns minutos.' } }) });
// "Esqueci a senha" sempre responde 204 (não revela e-mails), então conta todas as chamadas.
const forgotLimiter = rateLimit({ windowMs: 15 * 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false,
  handler: (_req, res) => res.status(429).json({ error: { code: 'too_many_attempts', message: 'Muitas tentativas. Espere alguns minutos.' } }) });

// hash descartável para gastar o mesmo tempo quando o e-mail não existe (não revela quais e-mails existem)
const DUMMY = argon2.hash(randomToken(16), { type: argon2.argon2id });

authRouter.post('/login', loginLimiter, async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1).max(200) }), req.body);
  const row = await one<{ id: string; password_hash: string | null; status: string }>('SELECT id::text, password_hash, status FROM users WHERE lower(email) = $1', [b.email]);
  const ok = row?.password_hash ? await argon2.verify(row.password_hash, b.password).catch(() => false) : (await argon2.verify(await DUMMY, b.password).catch(() => false), false);
  if (!row || !ok) throw new HttpError(401, 'invalid_credentials', 'E-mail ou senha incorretos.');
  if (row.status === 'disabled') throw new HttpError(403, 'user_disabled', 'Usuário desativado. Fale com o administrador.');
  // 0.18.18: com 2FA ativo, a senha certa abre só um desafio de 5 min; a sessão sai depois do código (POST /auth/login/2fa).
  const mfa = await one<{ on: boolean }>('SELECT totp_enabled_at IS NOT NULL AS on FROM users WHERE id = $1', [row.id]);
  if (mfa?.on) {
    if (await isTrustedDevice(req, row.id)) {   // "confiar neste computador": entra sem código, mas editar campanha pede o código
      await startSession(req, res, row.id);
      return res.json({ user: await loadUser(row.id) });
    }
    const locked = await lockedUntil(row.id);
    if (locked) throw lockedError(locked);
    const token = randomToken(32);
    await q(`DELETE FROM mfa_challenges WHERE user_id = $1 OR expires_at < now()`, [row.id]);
    await q(`INSERT INTO mfa_challenges (token_hash, user_id, expires_at, ip) VALUES ($1, $2, now() + interval '5 minutes', $3)`, [sha256(token), row.id, req.ip ?? null]);
    res.cookie(MFA_COOKIE, token, { ...cookieBase(), maxAge: 5 * 60_000 });
    return res.json({ mfaRequired: true });
  }
  await startSession(req, res, row.id);
  res.json({ user: await loadUser(row.id) });
});

/* ---------------- 0.18.18 · verificação em duas etapas (TOTP) ---------------- */
const MFA_COOKIE = 'pluto_mfa';
const TRUST_COOKIE = 'pluto_trusted';
const TRUST_DAYS = 30;
const cookieBase = () => ({ httpOnly: true, secure: config.session.secure, sameSite: 'lax' as const, path: '/' });
const factor = z.object({
  code: z.string().trim().regex(/^\d{3}\s?\d{3}$/, 'o código tem 6 números').optional(),
  recoveryCode: z.string().trim().min(8).max(20).optional(),
}).refine((b) => !!b.code !== !!b.recoveryCode, { message: 'informe o código do app ou um código de recuperação' });

async function isTrustedDevice(req: Request, userId: string) {
  const t = req.cookies?.[TRUST_COOKIE];
  if (!t || typeof t !== 'string') return false;
  return !!(await one(`SELECT 1 FROM trusted_devices WHERE token_hash = $1 AND user_id = $2 AND expires_at > now()`, [sha256(t), userId]));
}
async function trustDevice(req: Request, res: Response, userId: string) {
  const t = randomToken(32);
  await q(`INSERT INTO trusted_devices (token_hash, user_id, expires_at, user_agent) VALUES ($1, $2, now() + make_interval(days => $3), $4)`,
    [sha256(t), userId, TRUST_DAYS, String(req.headers['user-agent'] ?? '').slice(0, 300)]);
  res.cookie(TRUST_COOKIE, t, { ...cookieBase(), maxAge: TRUST_DAYS * 864e5 });
}

/** 2º passo do login: código do Google Authenticator (ou de recuperação) → sessão com a "edição" já liberada por 15 min. */
authRouter.post('/login/2fa', loginLimiter, async (req, res) => {
  const b = parse(factor.and(z.object({ trustDevice: z.boolean().optional() })), req.body);
  const t = req.cookies?.[MFA_COOKIE];
  const ch = typeof t === 'string' ? await one<{ user_id: string }>(`SELECT user_id::text FROM mfa_challenges WHERE token_hash = $1 AND expires_at > now()`, [sha256(t)]) : null;
  if (!ch) throw new HttpError(401, 'mfa_challenge_expired', 'O tempo para digitar o código acabou. Entre de novo com e-mail e senha.');
  const st = await one<{ status: string }>('SELECT status FROM users WHERE id = $1', [ch.user_id]);
  if (!st || st.status === 'disabled') throw new HttpError(403, 'user_disabled', 'Usuário desativado. Fale com o administrador.');
  const r = await checkSecondFactor(req, ch.user_id, b);
  await q(`DELETE FROM mfa_challenges WHERE token_hash = $1`, [sha256(t)]);
  res.clearCookie(MFA_COOKIE, cookieBase());
  await startSession(req, res, ch.user_id, { mfa: true });
  if (b.trustDevice) await trustDevice(req, res, ch.user_id);
  await logSecurity(ch.user_id, 'mfa_login', { ip: req.ip, detail: { via: r.via, trusted: !!b.trustDevice } });
  res.json({ user: await loadUser(ch.user_id), recoveryLeft: r.recoveryLeft });
});

const mfaInfo = async (req: Request) => ({
  enabled: req.user!.mfaEnabled,
  required: req.user!.mfaRequired,
  recoveryLeft: req.user!.mfaEnabled ? await recoveryLeft(req.user!.id) : 0,
  /** Até quando vale a "sessão de edição" (código conferido nesta sessão). null = pedir o código antes de editar. */
  freshUntil: req.mfaAt && Date.now() - new Date(req.mfaAt).getTime() < MFA_FRESH_MS ? new Date(new Date(req.mfaAt).getTime() + MFA_FRESH_MS).toISOString() : null,
});

authRouter.get('/2fa', requireAuth, async (req, res) => { res.json(await mfaInfo(req)); });

/** Ativação, passo 1: gera o segredo (pendente) e o QR. O segredo só aparece aqui; depois de ativado ninguém o vê. */
authRouter.post('/2fa/setup', requireAuth, async (req, res) => {
  if (req.user!.mfaEnabled) throw new HttpError(409, 'mfa_already_enabled', 'A verificação em duas etapas já está ativa.');
  const secret = newSecret();
  await startEnrollment(req.user!.id, secret);
  const url = otpauthUrl(secret, req.user!.email);
  res.json({ secret: secret.match(/.{1,4}/g)!.join(' '), otpauthUrl: url, qrDataUrl: await QRCode.toDataURL(url, { margin: 1, width: 220 }) });
});

/** Ativação, passo 2: 1º código do app. Devolve os 6 códigos de recuperação (mostrados UMA vez). */
authRouter.post('/2fa/activate', requireAuth, loginLimiter, async (req, res) => {
  const b = parse(z.object({ code: z.string().trim().regex(/^\d{3}\s?\d{3}$/, 'o código tem 6 números') }), req.body);
  const codes = await finishEnrollment(req, req.user!.id, b.code);
  await q(`UPDATE sessions SET mfa_at = now() WHERE token_hash = $1`, [req.sessionHash]);
  res.json({ recoveryCodes: codes });
});

/** Confirmação antes de editar campanha (código com mais de 15 min): renova a "sessão de edição". */
authRouter.post('/2fa/verify', requireAuth, async (req, res) => {
  const b = parse(factor, req.body);
  const r = await checkSecondFactor(req, req.user!.id, b);
  await q(`UPDATE sessions SET mfa_at = now() WHERE token_hash = $1`, [req.sessionHash]);
  await logSecurity(req.user!.id, 'mfa_step_up', { ip: req.ip, detail: { via: r.via } });
  req.mfaAt = new Date();
  res.json(await mfaInfo(req));
});

/** Desativar (só quem NÃO é obrigado: Admin, SuperAdmin, ou Gestor/Gerente sem a permissão de editar Google Ads). Pede o código atual. */
authRouter.post('/2fa/disable', requireAuth, async (req, res) => {
  if (req.user!.mfaRequired) throw new HttpError(403, 'mfa_required_for_role', 'Gestor ou Gerente que pode editar campanhas Google Ads não pode desativar a verificação em duas etapas.');
  const b = parse(factor, req.body);
  await checkSecondFactor(req, req.user!.id, b);
  await tx(async (c) => { await clearMfa(c, req.user!.id); await logSecurity(req.user!.id, 'mfa_disabled', { ip: req.ip }, c); });
  res.clearCookie(TRUST_COOKIE, cookieBase());
  res.status(204).end();
});

/** Esquece este computador (volta a pedir o código no login). */
authRouter.post('/2fa/forget-device', requireAuth, async (req, res) => {
  const t = req.cookies?.[TRUST_COOKIE];
  if (typeof t === 'string') await q(`DELETE FROM trusted_devices WHERE token_hash = $1`, [sha256(t)]);
  res.clearCookie(TRUST_COOKIE, cookieBase());
  res.status(204).end();
});

authRouter.post('/logout', requireAuth, async (req, res) => { await endSession(req, res); res.status(204).end(); });

authRouter.get('/me', requireAuth, (req, res) => { res.json({ user: req.user }); });

/** Troca de senha. No primeiro acesso (senha temporária) não pede a atual. Encerra as outras sessões. */
authRouter.post('/change-password', requireAuth, async (req, res) => {
  const b = parse(z.object({ currentPassword: z.string().max(200).nullable().optional(), newPassword: z.string().max(200) }), req.body);
  checkPasswordStrength(b.newPassword);
  const u = req.user!;
  const row = await one<{ password_hash: string | null }>('SELECT password_hash FROM users WHERE id = $1', [u.id]);
  if (!u.mustChangePassword) {
    if (!b.currentPassword || !row?.password_hash || !(await argon2.verify(row.password_hash, b.currentPassword).catch(() => false)))
      throw new HttpError(422, 'wrong_password', 'A senha atual não confere.');
  }
  const hash = await argon2.hash(b.newPassword, { type: argon2.argon2id });
  await q(`UPDATE users SET password_hash = $2, must_change_password = false, status = CASE WHEN status = 'invited' THEN 'active' ELSE status END, updated_at = now() WHERE id = $1`, [u.id, hash]);
  await killSessions(u.id, req.sessionHash);
  res.status(204).end();
});

/** Sempre responde 204 (não revela se o e-mail existe). Envia link de 1 h. */
authRouter.post('/forgot-password', forgotLimiter, async (req, res) => {
  const b = parse(z.object({ email: z.string().trim().toLowerCase().email() }), req.body);
  const u = await one<{ id: string; name: string; email: string }>(`SELECT id::text, name, email FROM users WHERE lower(email) = $1 AND status <> 'disabled'`, [b.email]);
  if (u) {
    const token = randomToken(32);
    await q(`INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '1 hour')`, [sha256(token), u.id]);
    const m = resetEmail(u.name, token);
    await sendMail(u.email, m.subject, m.html, m.text);
  }
  res.status(204).end();
});

authRouter.post('/reset-password', loginLimiter, async (req, res) => {
  const b = parse(z.object({ token: z.string().min(20).max(200), newPassword: z.string().max(200) }), req.body);
  checkPasswordStrength(b.newPassword);
  const r = await one<{ user_id: string }>(`UPDATE password_resets SET used_at = now() WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now() RETURNING user_id::text`, [sha256(b.token)]);
  if (!r) throw new HttpError(422, 'invalid_token', 'Link inválido ou expirado. Peça outro.');
  const hash = await argon2.hash(b.newPassword, { type: argon2.argon2id });
  await q(`UPDATE users SET password_hash = $2, must_change_password = false, status = CASE WHEN status = 'invited' THEN 'active' ELSE status END, updated_at = now() WHERE id = $1`, [r.user_id, hash]);
  await killSessions(r.user_id);
  res.status(204).end();
});
