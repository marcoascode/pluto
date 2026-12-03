-- 047 · v0.18.46 · Agência Autônoma: bloco rewarded de cada LP nova, configurado na Publeno por quem cadastrou o site
/* Avisos com destinatário: user_id preenchido = só essa pessoa vê (e conta no menu dela); vazio = todos, como antes. */
ALTER TABLE arb_notifications ADD COLUMN user_id BIGINT REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX arb_notifications_user_unread ON arb_notifications (user_id, created_at DESC) WHERE read_at IS NULL;
