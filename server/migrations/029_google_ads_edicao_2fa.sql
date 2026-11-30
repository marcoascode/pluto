-- 029 · v0.18.18 · Edição de campanhas Google Ads — Etapa 1: permissão por usuário + verificação em duas etapas (2FA)
/* can_edit_google_ads: libera a edição de campanhas Google Ads pelo dash (CPA/ROAS desejado, orçamento, placements —
   chegam nas próximas etapas). Só o SuperAdmin liga/desliga (PUT /admin/users/:id/google-ads-edit); granted_* guarda
   quem e quando. Quem tem a flag é OBRIGADO a ativar o 2FA antes de usar o dash. */
ALTER TABLE users ADD COLUMN can_edit_google_ads BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN google_ads_edit_granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN google_ads_edit_granted_at TIMESTAMPTZ;

/* 2FA (TOTP, RFC 6238: 6 dígitos, 30 s, SHA-1 — Google Authenticator, Authy, Microsoft Authenticator).
   O segredo fica criptografado (AES-256-GCM com a TOKEN_ENC_KEY, igual aos tokens OAuth); ninguém consegue lê-lo pelo dash.
   totp_pending_enc: segredo gerado na tela de ativação e ainda não confirmado com um código.
   totp_last_step: último passo de 30 s aceito (o mesmo código não vale duas vezes).
   totp_failures / totp_locked_until: 5 códigos errados seguidos → bloqueio de 15 min. */
ALTER TABLE users ADD COLUMN totp_secret_enc BYTEA;
ALTER TABLE users ADD COLUMN totp_pending_enc BYTEA;
ALTER TABLE users ADD COLUMN totp_enabled_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN totp_last_step BIGINT;
ALTER TABLE users ADD COLUMN totp_failures INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN totp_locked_until TIMESTAMPTZ;

/* Códigos de recuperação: 6 por usuário, só o hash (argon2id); cada um vale uma vez. */
CREATE TABLE user_recovery_codes (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash  TEXT NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX user_recovery_codes_user_idx ON user_recovery_codes (user_id);

/* Login em duas etapas: senha certa → desafio de 5 min (cookie httpOnly) → código → sessão. */
CREATE TABLE mfa_challenges (
  token_hash TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  ip         TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX mfa_challenges_exp_idx ON mfa_challenges (expires_at);

/* "Confiar neste computador por 30 dias": pula o código NO LOGIN (só para visualizar). Editar campanha pede o código de novo. */
CREATE TABLE trusted_devices (
  token_hash TEXT PRIMARY KEY,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX trusted_devices_user_idx ON trusted_devices (user_id);

/* Quando o código foi conferido NESTA sessão. Rotas de alteração no Google Ads exigem menos de 15 min. */
ALTER TABLE sessions ADD COLUMN mfa_at TIMESTAMPTZ;

/* Registro de segurança (2FA ativado/desativado/resetado, bloqueios, código de recuperação usado, permissão de edição).
   Só INSERT pelo app; ninguém edita nem apaga pelo dash. */
CREATE TABLE security_events (
  id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  actor_id   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  event      TEXT NOT NULL,
  detail     JSONB,
  ip         TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX security_events_user_idx ON security_events (user_id, created_at DESC);
