-- 046 · v0.18.45 · Agência Autônoma: cadeia de conteúdo (pauta → LP publicada → bloco rewarded)
/* new_topic (Pesquisa de palavras-chave) escolhe pautas pelo Keyword Planner e abre uma tarefa new_lp por pauta.
   new_lp (Estrategista + Redator + Editor/QA) escreve a LP, que espera a revisão humana e é publicada no WordPress;
   em seguida o Configurador do rewarded gera o bloco da LP (rascunho, configurado na Publeno por uma pessoa). */
ALTER TABLE arb_tasks DROP CONSTRAINT IF EXISTS arb_tasks_kind_check;
ALTER TABLE arb_tasks ADD CONSTRAINT arb_tasks_kind_check CHECK (kind IN ('new_test', 'new_topic', 'new_lp'));

CREATE TABLE arb_topics (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id     BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  task_id     BIGINT REFERENCES arb_tasks(id) ON DELETE SET NULL,
  keyword     TEXT NOT NULL,
  language    TEXT NOT NULL,
  country     TEXT NOT NULL,
  searches    INT,
  bid_low     NUMERIC(12,2),
  bid_high    NUMERIC(12,2),
  currency    TEXT,
  score       NUMERIC(14,4) NOT NULL DEFAULT 0,
  status      TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'chosen', 'discarded', 'written')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX arb_topics_uq ON arb_topics (site_id, lower(keyword), country);
CREATE INDEX arb_topics_site_score ON arb_topics (site_id, status, score DESC);

CREATE TABLE arb_lp_drafts (
  id                BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id           BIGINT NOT NULL REFERENCES arb_tasks(id) ON DELETE CASCADE,
  site_id           BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  topic_id          BIGINT REFERENCES arb_topics(id) ON DELETE SET NULL,
  keyword           TEXT NOT NULL,
  title             TEXT NOT NULL,
  slug              TEXT NOT NULL,
  meta_description  TEXT NOT NULL,
  promise           TEXT NOT NULL,
  extra_url         TEXT,
  extra_label       TEXT,
  category_id       BIGINT,
  angles            JSONB NOT NULL DEFAULT '[]',
  image_prompt      TEXT,
  html              TEXT NOT NULL,
  qa                JSONB,
  status            TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review', 'rejected', 'published')),
  wp_post_id        BIGINT,
  wp_url            TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX arb_lp_drafts_task ON arb_lp_drafts (task_id, created_at DESC);

INSERT INTO sync_settings (id, provider, label, window_desc, every_minutes, enabled, next_run_at, window_mode) VALUES
  ('agency.content', 'agency', 'Agência · Cadeia de conteúdo', 'pautas e LPs dos sites em operação', 15, true, now(), 'fixed')
ON CONFLICT (id) DO NOTHING;
