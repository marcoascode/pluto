-- 041 · v0.18.39 · Agência Autônoma: Orquestrador e Otimizador rodando no agendador
/* Fila de tarefas dos agentes. O Orquestrador abre tarefas para os outros agentes; quem executa (um agente ou, enquanto
   o agente não existe, uma pessoa) muda o status. dedupe_key impede duas tarefas abertas iguais no mesmo site
   (ex.: duas campanhas de teste para a mesma LP). */
CREATE TABLE arb_tasks (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id      BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  agent        TEXT NOT NULL,                     -- Skill que executa (media-buyer, keyword-research…)
  kind         TEXT NOT NULL CHECK (kind IN ('new_test', 'new_topic')),
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'done', 'failed', 'cancelled')),
  title        TEXT NOT NULL,
  payload      JSONB NOT NULL DEFAULT '{}',
  dedupe_key   TEXT,
  result       JSONB,
  error        TEXT,
  created_by   TEXT NOT NULL DEFAULT 'orchestrator',
  updated_by   BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX arb_tasks_open_dedupe ON arb_tasks (site_id, dedupe_key) WHERE status IN ('pending', 'in_progress');
CREATE INDEX arb_tasks_site_time ON arb_tasks (site_id, created_at DESC);

/* Atividade dos agentes (o que decidiram e por quê): base da futura central de notificações.
   dedupe_key + janela evitam repetir o mesmo aviso a cada execução. */
CREATE TABLE arb_agent_events (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id     BIGINT REFERENCES arb_sites(id) ON DELETE CASCADE,
  agent       TEXT NOT NULL,                      -- orchestrator | optimizer
  level       TEXT NOT NULL CHECK (level IN ('info', 'action', 'warn', 'error')),
  message     TEXT NOT NULL,
  data        JSONB,
  dedupe_key  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX arb_agent_events_site_time ON arb_agent_events (site_id, created_at DESC);
CREATE INDEX arb_agent_events_dedupe ON arb_agent_events (site_id, dedupe_key, created_at DESC) WHERE dedupe_key IS NOT NULL;

/* Ações do Otimizador em campanhas e anúncios da Meta (pausar anúncio, encerrar campanha), com as métricas que motivaram.
   mode = auto (executou na Meta) ou suggest (só registrou a recomendação). */
CREATE TABLE arb_optimizer_actions (
  id                 BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id            BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  campaign_id        BIGINT REFERENCES campaigns(id) ON DELETE SET NULL,
  ad_id              BIGINT REFERENCES ads(id) ON DELETE SET NULL,
  meta_campaign_id   TEXT NOT NULL,
  meta_ad_id         TEXT,
  action             TEXT NOT NULL CHECK (action IN ('pause_ad', 'end_campaign')),
  mode               TEXT NOT NULL CHECK (mode IN ('auto', 'suggest')),
  status             TEXT NOT NULL CHECK (status IN ('ok', 'failed', 'suggested')),
  reason             TEXT NOT NULL,
  metrics            JSONB NOT NULL,
  error              TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX arb_optimizer_actions_campaign ON arb_optimizer_actions (meta_campaign_id, created_at DESC);
CREATE INDEX arb_optimizer_actions_site_time ON arb_optimizer_actions (site_id, created_at DESC);

INSERT INTO sync_settings (id, provider, label, window_desc, every_minutes, enabled, next_run_at, window_mode) VALUES
  ('agency.orchestrator', 'agency', 'Agência · Orquestrador', 'sites em operação', 15, true, now(), 'fixed'),
  ('agency.optimizer',    'agency', 'Agência · Otimizador',   'campanhas Meta dos sites em operação', 60, true, now(), 'fixed')
ON CONFLICT (id) DO NOTHING;
