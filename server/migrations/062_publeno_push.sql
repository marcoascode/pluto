-- 062 · v0.18.84 · Web push da Publeno enviado pelo Pluto (MCP create_push)
/* A Publeno coleta os inscritos de push nos sites (soft prompt + permissão do navegador) e envia a notificação a eles.
   O Pluto passa a criar esses pushes pela API (só SuperAdmin). Cada envio fica registrado aqui: create_push não tem
   simulação (manda de verdade para pessoas reais), então o histórico é a trilha de auditoria e a trava contra envio
   duplicado (o mesmo push para os mesmos domínios nos últimos 10 minutos é recusado). */
CREATE TABLE IF NOT EXISTS publeno_pushes (
  id            BIGSERIAL PRIMARY KEY,
  created_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  domain_ids    BIGINT[] NOT NULL,           -- domínios do Pluto
  publeno_ids   INT[]    NOT NULL,           -- os mesmos, com o id da Publeno
  title         TEXT NOT NULL,
  body          TEXT NOT NULL,
  link          TEXT NOT NULL,               -- já com as UTMs acrescentadas pelo Pluto
  icon          TEXT NOT NULL,
  ttl_seconds   INT,
  schedule_at   TEXT,                        -- "YYYY-MM-DD HH:MM" no fuso da conta da Publeno; vazio = imediato
  status        TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'scheduled', 'failed')),
  response      JSONB,
  error         TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS publeno_pushes_created ON publeno_pushes (created_at DESC);
