-- 040 · v0.18.37 · Agência Autônoma: registro de cada chamada de API feita pelos agentes (detalhamento das despesas)
/* O relatório de custo da Anthropic (arb_api_costs) só vem por dia × chave × modelo. Para mostrar cada chamada
   (quando, qual agente, qual tarefa, tokens), o Pluto grava aqui uma linha por chamada no momento em que ela termina.
   est_cost_usd é uma ESTIMATIVA pela tabela de preços do Pluto (services/apiCallLog.ts); o valor faturado continua
   sendo o de arb_api_costs. Só tem as chamadas feitas a partir da 0.18.37. */
CREATE TABLE arb_api_calls (
  id                 BIGSERIAL PRIMARY KEY,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  site_id            BIGINT REFERENCES arb_sites(id) ON DELETE SET NULL,
  agent              TEXT NOT NULL,                 -- ex.: "Configurador do rewarded"
  task               TEXT NOT NULL,                 -- ex.: "Gerar bloco rewarded (Quiz) · /receitas/bolo"
  provider           TEXT NOT NULL,                 -- 'anthropic' (futuro: openai, google, ...)
  api                TEXT NOT NULL,                 -- ex.: "Claude Messages API"
  model              TEXT,
  input_tokens       INT NOT NULL DEFAULT 0,        -- sem cache
  output_tokens      INT NOT NULL DEFAULT 0,
  cache_read_tokens  INT NOT NULL DEFAULT 0,
  cache_write_tokens INT NOT NULL DEFAULT 0,
  est_cost_usd       NUMERIC(14,6) NOT NULL DEFAULT 0,
  user_id            BIGINT REFERENCES users(id) ON DELETE SET NULL   -- quem disparou (null = rotina automática)
);
CREATE INDEX arb_api_calls_site_time ON arb_api_calls (site_id, created_at DESC);
CREATE INDEX arb_api_calls_time ON arb_api_calls (created_at DESC);
