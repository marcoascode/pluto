-- 039 · v0.18.36 · Agência Autônoma: três gatilhos do rewarded e testes de gatilho por nicho
/* O bloco rewarded de cada LP deixa de ser só quiz. Gatilhos (nomes do painel da Publeno):
     quiz                 perguntas → tela final → anúncio, antes do conteúdo;
     element_custom       "Elemento Customizado": card da Publeno sobre um elemento da página (seletor CSS), com recuo e trava de rolagem;
     element_custom_user  "Elemento próprio": o anúncio abre no clique de um elemento da LP com a classe swp-run-rewarded.
   Uma LP pode ter um bloco de cada gatilho em uso ao mesmo tempo (as versões de um teste). */
ALTER TABLE arb_rewarded_quizzes RENAME TO arb_rewarded_blocks;
ALTER TABLE arb_rewarded_blocks ADD COLUMN trigger TEXT NOT NULL DEFAULT 'quiz' CHECK (trigger IN ('quiz', 'element_custom', 'element_custom_user'));
UPDATE arb_rewarded_blocks SET config = jsonb_set(config, '{trigger}', '"quiz"') WHERE NOT config ? 'trigger';
DROP INDEX IF EXISTS arb_rewarded_quizzes_lp;
CREATE UNIQUE INDEX arb_rewarded_blocks_lp ON arb_rewarded_blocks (site_id, lp_path, trigger) WHERE status <> 'archived';

/* Teste de gatilho por nicho: compara 2 ou 3 gatilhos nas LPs de um nicho (de um site, ou de todos os sites do nicho
   quando site_id é nulo). Métrica: receita por mil sessões (rewarded + display + Publeno Ads) de cada versão, com as
   travas mínimas abaixo e o controle de páginas por sessão. A divisão dos visitantes é feita fora do Pluto
   (split_method): pelo teste A/B da Publeno, quando ela aceitar o gatilho como variante, ou pelo rastreador do Pluto.
   results = { "<gatilho>": { sessions, revenueUsd, pageViews, rewards, source, updatedAt } }. */
CREATE TABLE arb_rewarded_tests (
  id                       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  niche                    TEXT NOT NULL CHECK (niche IN ('jobs', 'courses', 'games', 'other')),
  site_id                  BIGINT REFERENCES arb_sites(id) ON DELETE CASCADE,
  name                     TEXT NOT NULL,
  arms                     TEXT[] NOT NULL CHECK (cardinality(arms) BETWEEN 2 AND 3 AND arms <@ ARRAY['quiz', 'element_custom', 'element_custom_user']),
  split_method             TEXT NOT NULL DEFAULT 'publeno_ab' CHECK (split_method IN ('publeno_ab', 'pluto_tracker', 'manual')),
  status                   TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'running', 'decided', 'cancelled')),
  min_days                 INT NOT NULL DEFAULT 14 CHECK (min_days BETWEEN 1 AND 120),
  min_sessions_per_arm     INT NOT NULL DEFAULT 3000 CHECK (min_sessions_per_arm > 0),
  min_lift_pct             NUMERIC(6,2) NOT NULL DEFAULT 10 CHECK (min_lift_pct >= 0),
  max_pps_drop_pct         NUMERIC(6,2) NOT NULL DEFAULT 15 CHECK (max_pps_drop_pct >= 0),   -- queda máxima aceita em páginas por sessão
  results                  JSONB NOT NULL DEFAULT '{}',
  winner                   TEXT CHECK (winner IS NULL OR winner IN ('quiz', 'element_custom', 'element_custom_user')),
  decision_note            TEXT,
  notes                    TEXT,
  started_at               TIMESTAMPTZ,
  ended_at                 TIMESTAMPTZ,
  decided_by               BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_by               BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
/* Um teste em andamento por nicho × site (site nulo = o nicho inteiro). */
CREATE UNIQUE INDEX arb_rewarded_tests_running ON arb_rewarded_tests (niche, COALESCE(site_id, 0)) WHERE status = 'running';

/* Gatilho padrão das LPs novas: o vencedor do teste. Vale o do site; se não houver, o do nicho; se não houver, o da Skill. */
CREATE TABLE arb_rewarded_defaults (
  niche         TEXT NOT NULL CHECK (niche IN ('jobs', 'courses', 'games', 'other')),
  site_id       BIGINT REFERENCES arb_sites(id) ON DELETE CASCADE,
  trigger       TEXT NOT NULL CHECK (trigger IN ('quiz', 'element_custom', 'element_custom_user')),
  test_id       BIGINT REFERENCES arb_rewarded_tests(id) ON DELETE SET NULL,
  decided_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  decided_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX arb_rewarded_defaults_scope ON arb_rewarded_defaults (niche, COALESCE(site_id, 0));

/* A Skill passa a cobrir os três gatilhos (o texto novo da base entra como versão nova no boot, ver ensureSkills). */
UPDATE arb_skills SET name = 'Configurador do rewarded', description = 'Escolhe e monta o gatilho do rewarded de cada LP (quiz, card ou elemento próprio) e conduz os testes de gatilho por nicho.'
 WHERE key = 'rewarded-quiz';
