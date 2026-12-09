-- 059 · v0.18.79 · Agência Autônoma: testes de gatilho do rewarded rodando no A/B da Publeno (API), decididos pelo Pluto
/* Cada teste de gatilho (nicho ou site) vira um experimento "rewarded_copy" da Publeno por LP: o controle é o bloco
   ligado na LP; as outras versões são os blocos dos outros gatilhos da mesma LP, enviados como alterações (overrides).
   A Publeno divide os visitantes e mede a receita por versão; o Pluto soma as LPs, aplica as travas e decide.
   max_days: sem vencedor até lá, o teste termina inconclusivo (fica o controle). min_confidence: probabilidade mínima
   de a versão líder ser a melhor, pela Publeno (média das LPs ponderada pelas sessões). auto: criado pelo agente. */
ALTER TABLE arb_rewarded_tests
  ADD COLUMN max_days       INT NOT NULL DEFAULT 28 CHECK (max_days BETWEEN 1 AND 90),
  ADD COLUMN min_confidence NUMERIC(4,3) NOT NULL DEFAULT 0.95 CHECK (min_confidence BETWEEN 0.8 AND 0.99),
  ADD COLUMN auto           BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE arb_rewarded_test_runs (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  test_id                BIGINT NOT NULL REFERENCES arb_rewarded_tests(id) ON DELETE CASCADE,
  site_id                BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  lp_path                TEXT NOT NULL,
  lp_url                 TEXT NOT NULL,
  control_block_id       BIGINT NOT NULL REFERENCES arb_rewarded_blocks(id) ON DELETE CASCADE,
  arm_blocks             JSONB NOT NULL DEFAULT '{}',      -- { "<gatilho>": id do bloco } (inclui o controle)
  publeno_experiment_id  BIGINT,
  arm_ids                JSONB NOT NULL DEFAULT '{}',      -- { "<gatilho>": id_experiment_arm }
  status                 TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing', 'running', 'applied', 'stopped', 'failed')),
  results                JSONB NOT NULL DEFAULT '{}',      -- { "<gatilho>": { sessions, revenueUsd, pageViews, rewards, probBest } }
  winner                 TEXT,
  error                  TEXT,
  attempts               INT NOT NULL DEFAULT 0,
  started_at             TIMESTAMPTZ,
  ended_at               TIMESTAMPTZ,
  synced_at              TIMESTAMPTZ,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX arb_rewarded_test_runs_lp ON arb_rewarded_test_runs (test_id, site_id, lp_path);
/* Uma LP em um só experimento vivo por vez (a Publeno também recusa dois testes no mesmo bloco). */
CREATE UNIQUE INDEX arb_rewarded_test_runs_live ON arb_rewarded_test_runs (site_id, lp_path) WHERE status IN ('preparing', 'running');
CREATE INDEX arb_rewarded_test_runs_test ON arb_rewarded_test_runs (test_id, status);
