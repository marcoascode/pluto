-- 044 · v0.18.43 · Agência Autônoma: Gestor de mídia executa as tarefas "Novo teste"
/* A tarefa new_test passa por: pending → in_progress (Copywriter + Criativos geram os anúncios) → review (aguardando a
   revisão humana, quando a Skill pede) → in_progress (publicando) → done (campanha criada na Meta) | failed.
   Cada anúncio gerado fica em arb_ad_drafts. A imagem nunca é gravada em disco nem no banco: vai da memória direto para a
   biblioteca de imagens da conta de anúncio, e aqui fica só o image_hash e a URL da Meta (para a revisão). */
ALTER TABLE arb_tasks DROP CONSTRAINT IF EXISTS arb_tasks_status_check;
ALTER TABLE arb_tasks ADD CONSTRAINT arb_tasks_status_check
  CHECK (status IN ('pending', 'in_progress', 'review', 'done', 'failed', 'cancelled'));
DROP INDEX IF EXISTS arb_tasks_open_dedupe;
CREATE UNIQUE INDEX arb_tasks_open_dedupe ON arb_tasks (site_id, dedupe_key) WHERE status IN ('pending', 'in_progress', 'review');

CREATE TABLE arb_ad_drafts (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id       BIGINT NOT NULL REFERENCES arb_tasks(id) ON DELETE CASCADE,
  site_id       BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  seq           INT NOT NULL,
  angle         TEXT NOT NULL,
  headline      TEXT NOT NULL,
  primary_text  TEXT NOT NULL,
  description   TEXT NOT NULL,
  cta           TEXT NOT NULL,
  image_prompt  TEXT NOT NULL,
  image_hash    TEXT NOT NULL,
  image_url     TEXT,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'rejected')),
  meta_ad_ids   TEXT[],
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX arb_ad_drafts_task ON arb_ad_drafts (task_id, seq);

INSERT INTO sync_settings (id, provider, label, window_desc, every_minutes, enabled, next_run_at, window_mode) VALUES
  ('agency.media-buyer', 'agency', 'Agência · Gestor de mídia', 'tarefas "Novo teste" dos sites em operação', 15, true, now(), 'fixed')
ON CONFLICT (id) DO NOTHING;
