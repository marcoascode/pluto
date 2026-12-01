-- 0.18.25 · 2FA obrigatório no login para todo usuário com o Google Authenticator ativo; sessão de 15 dias.
-- Acaba o "confiar neste computador": os dispositivos confiáveis deixam de valer (a tabela fica, sem uso, para não quebrar
-- versões antigas em rollback) e as sessões abertas SEM o código por quem tem 2FA ativo são encerradas — o próximo login
-- nelas pede o código. Sessões abertas com o código (mfa_at preenchido) continuam valendo até expirar.
DELETE FROM trusted_devices;
DELETE FROM sessions s USING users u
 WHERE u.id = s.user_id AND u.totp_enabled_at IS NOT NULL AND s.mfa_at IS NULL;
