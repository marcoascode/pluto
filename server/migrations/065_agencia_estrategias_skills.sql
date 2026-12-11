-- 065 · v0.18.88 · Estratégias (Skills) por agente, ciclos de LP de 12 dias, par de campanhas CBO + ABO e otimização por ROI

/* Estratégias: cada agente passa a ter vários conjuntos de dados (base padrão + diretrizes da empresa + parâmetros),
   cada um com o próprio histórico de versões. Um deles é o ATIVO (arb_skills.active_strategy_id): é o que os agentes
   leem. As versões que já existiam viram a estratégia "padrão" de cada agente (seed_key = 'default'). */
CREATE TABLE IF NOT EXISTS arb_skill_strategies (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  skill_key   TEXT NOT NULL REFERENCES arb_skills(key) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  seed_key    TEXT,                                                       -- estratégia de fábrica do Pluto (null = criada na tela)
  created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (skill_key, name)
);
CREATE UNIQUE INDEX IF NOT EXISTS arb_skill_strategies_seed ON arb_skill_strategies (skill_key, seed_key) WHERE seed_key IS NOT NULL;

ALTER TABLE arb_skills ADD COLUMN IF NOT EXISTS active_strategy_id BIGINT REFERENCES arb_skill_strategies(id) ON DELETE SET NULL;
ALTER TABLE arb_skills ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
ALTER TABLE arb_skills ADD COLUMN IF NOT EXISTS activated_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE arb_skill_versions ADD COLUMN IF NOT EXISTS strategy_id BIGINT REFERENCES arb_skill_strategies(id) ON DELETE CASCADE;

INSERT INTO arb_skill_strategies (skill_key, name, description, seed_key)
SELECT key, CASE key WHEN 'orchestrator' THEN '1 LP nova por dia'
                     WHEN 'media-buyer' THEN '1 campanha por LP'
                     WHEN 'optimizer' THEN 'Impressões e CPC'
                     ELSE 'Padrão' END,
       description, 'default'
  FROM arb_skills
ON CONFLICT DO NOTHING;
UPDATE arb_skill_versions v SET strategy_id = s.id FROM arb_skill_strategies s WHERE s.skill_key = v.skill_key AND s.seed_key = 'default' AND v.strategy_id IS NULL;
UPDATE arb_skills k SET active_strategy_id = s.id FROM arb_skill_strategies s WHERE s.skill_key = k.key AND s.seed_key = 'default' AND k.active_strategy_id IS NULL;
ALTER TABLE arb_skill_versions ALTER COLUMN strategy_id SET NOT NULL;
-- o número da versão passa a contar por estratégia
ALTER TABLE arb_skill_versions DROP CONSTRAINT IF EXISTS arb_skill_versions_skill_key_version_key;
CREATE UNIQUE INDEX IF NOT EXISTS arb_skill_versions_strategy_version ON arb_skill_versions (strategy_id, version);

/* Ciclos de LP (estratégia "4 LPs a cada 12 dias" do Orquestrador): por site, um ciclo de cycleDays dias com
   lpsPerCycle LPs (novas, mantidas do ciclo anterior ou escolhidas entre as existentes). No fim do ciclo, um SuperAdmin
   decide o próximo (ou o parâmetro onCycleEnd decide sozinho). */
CREATE TABLE IF NOT EXISTS arb_lp_cycles (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id        BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  seq            INT NOT NULL,
  source         TEXT NOT NULL CHECK (source IN ('new', 'keep', 'existing')),   -- de onde vieram as LPs do ciclo
  status         TEXT NOT NULL DEFAULT 'generating' CHECK (status IN ('generating', 'running', 'awaiting_decision', 'closed', 'cancelled')),
  lps_target     INT NOT NULL DEFAULT 4,
  cycle_days     INT NOT NULL DEFAULT 12,
  lp_test_ids    BIGINT[] NOT NULL DEFAULT '{}',                                -- LPs do ciclo (arb_lp_tests), na ordem
  open_campaigns BOOLEAN NOT NULL DEFAULT true,                                 -- cria as campanhas das LPs do ciclo
  starts_on      DATE NOT NULL,
  ends_on        DATE NOT NULL,
  decision       JSONB,                                                         -- como o ciclo seguinte foi escolhido
  created_by     BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (site_id, seq)
);
CREATE UNIQUE INDEX IF NOT EXISTS arb_lp_cycles_open ON arb_lp_cycles (site_id) WHERE status IN ('generating', 'running', 'awaiting_decision');

/* Par de campanhas CBO + ABO: os mesmos 5 criativos nas duas campanhas e uma copy (título, descrição, CTA) por anúncio.
   copy_variants = uma copy por conjunto: o criativo i no conjunto j usa copy_variants[j]. */
ALTER TABLE arb_ad_drafts ADD COLUMN IF NOT EXISTS copy_variants JSONB;

/* Otimização por ROI: aumento de 20% do orçamento, divisão dos criativos do conjunto em cópias e cópia da campanha com
   a melhor URL do site. */
ALTER TABLE arb_optimizer_actions DROP CONSTRAINT IF EXISTS arb_optimizer_actions_action_check;
ALTER TABLE arb_optimizer_actions ADD CONSTRAINT arb_optimizer_actions_action_check
  CHECK (action IN ('pause_ad', 'end_campaign', 'scale_up', 'scale_revert', 'scale_pause', 'scale_duplicate', 'scale_winner',
                    'roi_scale', 'roi_split', 'roi_best_url'));
