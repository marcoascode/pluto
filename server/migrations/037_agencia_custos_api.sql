-- 037 · v0.18.32 · Agência Autônoma: chave da API do Claude por site e despesas de API
/* Cada site da Agência usa uma chave própria da API do Claude (criada na Claude Console). A chave fica cifrada
   (AES-256-GCM, lib/crypto) e nunca volta para o front. O ID da chave (apikey_…) é achado pela Admin API no teste
   de conexão e é por ele que o relatório de custo da Anthropic é separado por site. */
ALTER TABLE arb_sites ADD COLUMN anthropic_api_key_enc  BYTEA;
ALTER TABLE arb_sites ADD COLUMN anthropic_api_key_id   TEXT;   -- apikey_… (preenchido no teste "Claude")
ALTER TABLE arb_sites ADD COLUMN anthropic_api_key_name TEXT;   -- nome da chave na Claude Console

/* Despesas de API por dia × chave × modelo, em USD. Só as chaves ligadas a sites da Agência.
   amount_usd = custo com descontos e antes de créditos (o valor da fatura); list_amount_usd = preço de tabela.
   O job agency.costs regrava a janela inteira a cada execução (idempotente). */
CREATE TABLE arb_api_costs (
  provider        TEXT NOT NULL CHECK (provider IN ('anthropic')),
  date            DATE NOT NULL,                  -- dia em UTC
  key_id          TEXT NOT NULL,                  -- ID da chave no provedor
  site_id         BIGINT REFERENCES arb_sites(id) ON DELETE SET NULL,
  model           TEXT NOT NULL DEFAULT '',
  amount_usd      NUMERIC(14,6) NOT NULL,
  list_amount_usd NUMERIC(14,6) NOT NULL,
  requests        INT,
  synced_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, date, key_id, model)
);
CREATE INDEX arb_api_costs_site_date ON arb_api_costs (site_id, date);

ALTER TABLE sync_settings DROP CONSTRAINT IF EXISTS sync_settings_provider_check;
/* 0.18.32: a lista inclui 'publeno' (036_publeno.sql). Recriar esta restrição sem um provider que já tem job
   derruba a migration ("violated by some row"): ao acrescentar um provider aqui, mantenha todos os anteriores. */
ALTER TABLE sync_settings ADD CONSTRAINT sync_settings_provider_check CHECK (provider IN ('google-ads', 'meta', 'gam', 'fx', 'publeno', 'agency'));
INSERT INTO sync_settings (id, provider, label, window_desc, every_minutes, enabled, next_run_at, window_mode) VALUES
  ('agency.costs', 'agency', 'Despesas de API da Agência (Claude)', 'mês anterior → hoje', 360, true, now(), 'fixed')
ON CONFLICT (id) DO NOTHING;
