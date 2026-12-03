-- 045 · v0.18.44 · Agência Autônoma: Guardião de risco e central de avisos
/* risk_holds: travas ativas do site, por tipo — { "account": {...}, "spend": {...}, "gam": {...} }, cada uma com
   reason, at e (spend) until. Com qualquer trava: nenhum teste novo, nenhuma publicação e nenhuma escala; os cortes
   do Otimizador continuam. account e spend saem sozinhas; gam só sai quando um SuperAdmin libera
   (risk_gam_released_through guarda até que dia os sinais do GAM já foram vistos e liberados). */
ALTER TABLE arb_sites ADD COLUMN risk_holds JSONB NOT NULL DEFAULT '{}';
ALTER TABLE arb_sites ADD COLUMN risk_gam_released_through DATE;

/* Central de avisos da Agência (Skill Notificador): o que pede atenção de um SuperAdmin. */
CREATE TABLE arb_notifications (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id     BIGINT REFERENCES arb_sites(id) ON DELETE CASCADE,
  source      TEXT NOT NULL,                      -- agente que avisou (risk-guardian, media-buyer, optimizer…)
  severity    TEXT NOT NULL CHECK (severity IN ('info', 'warn', 'critical')),
  title       TEXT NOT NULL,
  message     TEXT NOT NULL,
  link        TEXT,
  dedupe_key  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at     TIMESTAMPTZ,
  read_by     BIGINT REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX arb_notifications_time ON arb_notifications (created_at DESC);
CREATE INDEX arb_notifications_unread ON arb_notifications (created_at DESC) WHERE read_at IS NULL;
CREATE INDEX arb_notifications_dedupe ON arb_notifications (site_id, dedupe_key, created_at DESC) WHERE dedupe_key IS NOT NULL;

INSERT INTO sync_settings (id, provider, label, window_desc, every_minutes, enabled, next_run_at, window_mode) VALUES
  ('agency.risk-guardian', 'agency', 'Agência · Guardião de risco', 'contas, anúncios, gasto e GAM dos sites em operação', 30, true, now(), 'fixed')
ON CONFLICT (id) DO NOTHING;
