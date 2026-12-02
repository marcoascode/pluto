-- 036 · v0.18.31 · Integração com a API da Publeno (publeno.com/api/client)
/* A Publeno entrega, por dia × domínio × país, a receita e o delivery do Ad Manager e os key-values utm_campaign /
   utm_content já somados por ela, além das métricas de audiência medidas pela tag dela (sessões, páginas).
   Cada domínio escolhe de onde vem a RECEITA (revenue_source):
     gam     = relatório do Ad Manager pelo Pluto (como antes). A Publeno só acrescenta as sessões.
     publeno = receita, delivery, campanha e sessões vêm da Publeno a partir de revenue_from (inclusive);
               antes dessa data o histórico do Ad Manager continua valendo.
   Os dois workers seguem a mesma regra de "dono" por domínio × dia, então a receita nunca é contada duas vezes. */

ALTER TABLE integration_connections DROP CONSTRAINT IF EXISTS integration_connections_provider_check;
ALTER TABLE integration_connections ADD CONSTRAINT integration_connections_provider_check
  CHECK (provider IN ('google-ads', 'meta', 'gam', 'publeno'));

ALTER TABLE sync_settings DROP CONSTRAINT IF EXISTS sync_settings_provider_check;
ALTER TABLE sync_settings ADD CONSTRAINT sync_settings_provider_check
  CHECK (provider IN ('google-ads', 'meta', 'gam', 'fx', 'publeno'));

ALTER TABLE daily_metrics DROP CONSTRAINT IF EXISTS daily_metrics_source_check;
ALTER TABLE daily_metrics ADD CONSTRAINT daily_metrics_source_check
  CHECK (source IN ('google-ads', 'meta', 'gam', 'legacy', 'publeno'));

/* Token da API (Bearer) cifrado em access_token_enc, como os tokens OAuth. */
INSERT INTO integration_connections (provider) VALUES ('publeno') ON CONFLICT (provider) DO NOTHING;
/* Moeda em que a Publeno devolve "revenue" (convertida para USD na gravação, como a receita do Ad Manager). */
INSERT INTO app_settings (key, value) VALUES ('publeno', '{"currency": "USD"}'::jsonb) ON CONFLICT (key) DO NOTHING;

ALTER TABLE domains ADD COLUMN IF NOT EXISTS publeno_domain_id BIGINT;          -- id do domínio na Publeno (ligado pelo hostname)
ALTER TABLE domains ADD COLUMN IF NOT EXISTS revenue_source TEXT NOT NULL DEFAULT 'gam' CHECK (revenue_source IN ('gam', 'publeno'));
ALTER TABLE domains ADD COLUMN IF NOT EXISTS revenue_from DATE;                -- só com revenue_source = 'publeno'

INSERT INTO sync_settings (id, provider, label, window_desc, every_minutes, enabled, next_run_at, window_mode, window_days) VALUES
  ('publeno.revenue', 'publeno', 'Receita, campanhas e sessões (API da Publeno)', 'D-3 → hoje', 60, true, now(), 'days', 3),
  ('publeno.close',   'publeno', 'Fechamento da Publeno', 'D-7 → D-4', 1440, true, now(), 'days', 7)
ON CONFLICT (id) DO NOTHING;
