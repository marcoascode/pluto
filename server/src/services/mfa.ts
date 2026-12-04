/**
 * 0.18.18 · Verificação em duas etapas (TOTP) para quem edita campanhas Google Ads.
 *  - checkSecondFactor(): confere código do app (ou de recuperação), com antiforça bruta (5 erros → 15 min) e sem
 *    aceitar o mesmo código duas vezes. Usado no login, na confirmação antes de editar e para desativar.
 *  - O segredo só é decifrado aqui, no servidor; nunca vai para o navegador depois da ativação.
 */
import argon2 from 'argon2';
import type { Request } from 'express';
import { one, q, tx, type Db } from '../db.js';
import { decrypt, encrypt } from '../lib/crypto.js';
import { HttpError } from '../lib/http.js';
import { normalizeRecovery, recoveryCode, verifyTotp } from '../lib/totp.js';

export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;
/** Janela da "sessão de edição": alterações no Google Ads exigem código conferido há menos disso. */
export const MFA_FRESH_MINUTES = 15;
export const RECOVERY_CODES = 6;

export type SecurityEvent =
  | 'mfa_enabled' | 'mfa_disabled' | 'mfa_reset' | 'mfa_locked' | 'mfa_recovery_used' | 'mfa_login' | 'mfa_step_up'
  | 'google_ads_edit_granted' | 'google_ads_edit_revoked' | 'meta_ads_edit_granted' | 'meta_ads_edit_revoked';

export async function logSecurity(userId: string | null, event: SecurityEvent, o: { actorId?: string | null; detail?: unknown; ip?: string | null } = {}, db?: Db) {
  await q(`INSERT INTO security_events (user_id, actor_id, event, detail, ip) VALUES ($1, $2, $3, $4, $5)`,
    [userId, o.actorId ?? userId, event, o.detail === undefined ? null : JSON.stringify(o.detail), o.ip ?? null], db);
}

export const lockedError = (until: Date) => new HttpError(429, 'mfa_locked',
  `Muitos códigos errados. Tente de novo depois das ${until.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}.`);

/** Bloqueado agora? (para recusar antes de pedir o código). */
export async function lockedUntil(userId: string): Promise<Date | null> {
  const r = await one<{ until: Date | null }>(`SELECT CASE WHEN totp_locked_until > now() THEN totp_locked_until END AS until FROM users WHERE id = $1`, [userId]);
  return r?.until ?? null;
}

type Outcome = { ok: true; via: 'totp' | 'recovery'; recoveryLeft: number } | { ok: false; locked: Date | null; reason: 'wrong' | 'locked' | 'not_enabled' };

/**
 * Confere o 2º fator. A contagem de erros é gravada mesmo quando o código está errado (a transação faz COMMIT e o
 * erro HTTP só é lançado depois), e o FOR UPDATE impede que duas requisições aceitem o mesmo código ao mesmo tempo.
 */
export async function checkSecondFactor(req: Request, userId: string, input: { code?: string | null; recoveryCode?: string | null }): Promise<{ via: 'totp' | 'recovery'; recoveryLeft: number }> {
  const out = await tx<Outcome>(async (c) => {
    const u = await one<{ secret: Buffer | null; last_step: number | null; failures: number; locked: Date | null }>(
      `SELECT totp_secret_enc AS secret, totp_last_step AS last_step, totp_failures AS failures,
              CASE WHEN totp_locked_until > now() THEN totp_locked_until END AS locked
         FROM users WHERE id = $1 FOR UPDATE`, [userId], c);
    if (!u?.secret) return { ok: false, locked: null, reason: 'not_enabled' };
    if (u.locked) return { ok: false, locked: u.locked, reason: 'locked' };

    let via: 'totp' | 'recovery' | null = null;
    if (input.code) {
      const step = verifyTotp(decrypt(u.secret), input.code, u.last_step);
      if (step !== null) { via = 'totp'; await c.query(`UPDATE users SET totp_last_step = $2 WHERE id = $1`, [userId, step]); }
    } else if (input.recoveryCode) {
      const typed = normalizeRecovery(input.recoveryCode);
      const codes = await q<{ id: string; code_hash: string }>(`SELECT id::text, code_hash FROM user_recovery_codes WHERE user_id = $1 AND used_at IS NULL`, [userId], c);
      for (const rc of codes) {
        if (typed.length === 8 && await argon2.verify(rc.code_hash, typed).catch(() => false)) {
          await c.query(`UPDATE user_recovery_codes SET used_at = now() WHERE id = $1`, [rc.id]);
          via = 'recovery';
          break;
        }
      }
    }
    if (via) {
      await c.query(`UPDATE users SET totp_failures = 0, totp_locked_until = NULL WHERE id = $1`, [userId]);
      if (via === 'recovery') await logSecurity(userId, 'mfa_recovery_used', { ip: req.ip }, c);
      const left = await one<{ n: number }>(`SELECT count(*)::int AS n FROM user_recovery_codes WHERE user_id = $1 AND used_at IS NULL`, [userId], c);
      return { ok: true, via, recoveryLeft: left?.n ?? 0 };
    }
    const failures = u.failures + 1;
    if (failures >= MAX_FAILURES) {
      const r = await one<{ until: Date }>(`UPDATE users SET totp_failures = 0, totp_locked_until = now() + make_interval(mins => $2) WHERE id = $1 RETURNING totp_locked_until AS until`, [userId, LOCK_MINUTES], c);
      await logSecurity(userId, 'mfa_locked', { ip: req.ip, detail: { minutes: LOCK_MINUTES } }, c);
      return { ok: false, locked: r!.until, reason: 'locked' };
    }
    await c.query(`UPDATE users SET totp_failures = $2 WHERE id = $1`, [userId, failures]);
    return { ok: false, locked: null, reason: 'wrong' };
  });
  if (out.ok) return { via: out.via, recoveryLeft: out.recoveryLeft };
  if (out.reason === 'not_enabled') throw new HttpError(409, 'mfa_not_enabled', 'A verificação em duas etapas não está ativa para este usuário.');
  if (out.locked) throw lockedError(out.locked);
  throw new HttpError(422, 'mfa_wrong_code', input.recoveryCode ? 'Código de recuperação inválido ou já usado.' : 'Código incorreto. Confira o código atual no Google Authenticator.');
}

/** Gera (e grava) um segredo pendente para a tela de ativação. Devolve o segredo em base32 (mostrado UMA vez). */
export async function startEnrollment(userId: string, secretB32: string) {
  await q(`UPDATE users SET totp_pending_enc = $2 WHERE id = $1`, [userId, encrypt(secretB32)]);
}

/**
 * Confirma a ativação com o 1º código do app. Gera 6 códigos de recuperação (devolvidos em texto UMA vez; no banco só o hash).
 * Falha (422) se o código não bater com o segredo pendente.
 */
export async function finishEnrollment(req: Request, userId: string, code: string): Promise<string[]> {
  const row = await one<{ pending: Buffer | null; enabled: boolean }>(`SELECT totp_pending_enc AS pending, totp_enabled_at IS NOT NULL AS enabled FROM users WHERE id = $1`, [userId]);
  if (row?.enabled) throw new HttpError(409, 'mfa_already_enabled', 'A verificação em duas etapas já está ativa.');
  if (!row?.pending) throw new HttpError(409, 'mfa_no_pending', 'Comece de novo: gere o QR code da ativação.');
  const secret = decrypt(row.pending);
  const step = verifyTotp(secret, code, null);
  if (step === null) throw new HttpError(422, 'mfa_wrong_code', 'Código incorreto. Confira se o celular está com a hora automática e digite o código atual.');
  const codes = Array.from({ length: RECOVERY_CODES }, recoveryCode);
  const hashes = await Promise.all(codes.map((c) => argon2.hash(normalizeRecovery(c), { type: argon2.argon2id })));
  await tx(async (c) => {
    await c.query(`UPDATE users SET totp_secret_enc = totp_pending_enc, totp_pending_enc = NULL, totp_enabled_at = now(), totp_last_step = $2,
                     totp_failures = 0, totp_locked_until = NULL, updated_at = now() WHERE id = $1`, [userId, step]);
    await c.query(`DELETE FROM user_recovery_codes WHERE user_id = $1`, [userId]);
    for (const h of hashes) await c.query(`INSERT INTO user_recovery_codes (user_id, code_hash) VALUES ($1, $2)`, [userId, h]);
    await logSecurity(userId, 'mfa_enabled', { ip: req.ip }, c);
  });
  return codes;
}

/** Apaga o 2FA do usuário (desativar pelo próprio usuário ou "Resetar 2FA" pelo Admin). Encerra os computadores confiáveis. */
export async function clearMfa(db: Db, userId: string) {
  await db.query(`UPDATE users SET totp_secret_enc = NULL, totp_pending_enc = NULL, totp_enabled_at = NULL, totp_last_step = NULL,
                    totp_failures = 0, totp_locked_until = NULL, updated_at = now() WHERE id = $1`, [userId]);
  await db.query(`DELETE FROM user_recovery_codes WHERE user_id = $1`, [userId]);
  await db.query(`DELETE FROM trusted_devices WHERE user_id = $1`, [userId]);
  await db.query(`DELETE FROM mfa_challenges WHERE user_id = $1`, [userId]);
}

export const recoveryLeft = async (userId: string) =>
  (await one<{ n: number }>(`SELECT count(*)::int AS n FROM user_recovery_codes WHERE user_id = $1 AND used_at IS NULL`, [userId]))?.n ?? 0;
