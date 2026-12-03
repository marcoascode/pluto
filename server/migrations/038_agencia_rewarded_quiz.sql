-- 038 · v0.18.35 · Agência Autônoma: quiz do rewarded por landing page (Skill "Configurador do rewarded")
/* Um bloco rewarded com gatilho "quiz" por LP, no formato dos campos do painel da Publeno (domínio → Rewarded).
   A API e o MCP da Publeno ainda não gravam essa configuração, então o ciclo é:
     draft    rascunho (IA ou manual), editável;
     review   aguardando alguém configurar no painel da Publeno com os valores da tela "Copiar para a Publeno";
     active   um SuperAdmin confirmou que o bloco está ativo na Publeno — só então a LP pode receber campanha;
     archived fora de uso (a LP saiu do ar ou o quiz foi trocado).
   Alterar um quiz ativo volta para "review" (a Publeno precisa receber a mudança).
   metrics = último retrato do funil da LP no Journey 360 da Publeno (MCP journey_articles). */
CREATE TABLE arb_rewarded_quizzes (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id        BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  lp_url         TEXT NOT NULL,
  lp_path        TEXT NOT NULL,                     -- caminho normalizado (sem barra final), usado na segmentação "only"
  config         JSONB NOT NULL,                    -- campos do bloco (ver services/rewardedQuiz.ts)
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'review', 'active', 'archived')),
  source         TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai')),
  skill_version  INT,                               -- versão da Skill usada pela IA
  ai_model       TEXT,
  ai_rationale   TEXT,                              -- por que a IA montou o quiz assim (para o revisor)
  metrics        JSONB,
  metrics_at     TIMESTAMPTZ,
  activated_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  activated_at   TIMESTAMPTZ,
  created_by     BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
/* Uma LP tem no máximo um quiz em uso (arquivados não contam). */
CREATE UNIQUE INDEX arb_rewarded_quizzes_lp ON arb_rewarded_quizzes (site_id, lp_path) WHERE status <> 'archived';
