-- 069 · v0.18.96 · Modelo de site do zero: decisões do projeto (países, domínios, verbas, limites de blocos, critérios)
-- e o relatório da Etapa 1 (escolha do nicho por país).
CREATE TABLE IF NOT EXISTS arb_new_sites (
  id                    BIGSERIAL PRIMARY KEY,
  name                  TEXT        NOT NULL,
  countries             TEXT[]      NOT NULL DEFAULT '{}',   -- códigos de 2 letras
  languages             TEXT[]      NOT NULL DEFAULT '{}',   -- en, es, pt, fr, de, it
  pilot_domain          TEXT,
  validation_domain     TEXT,
  cred_site_id          BIGINT REFERENCES arb_sites(id) ON DELETE SET NULL,  -- site da Agência que empresta Claude, Google Ads e Meta
  validation_daily_brl  NUMERIC(12,2),
  validation_total_brl  NUMERIC(12,2),
  pilot_daily_brl       NUMERIC(12,2),
  pilot_total_brl       NUMERIC(12,2),
  block_limits          JSONB       NOT NULL DEFAULT '{}',   -- display por página, parágrafos entre blocos, interstitial
  criteria              JSONB       NOT NULL DEFAULT '[]',   -- marcos: métrica, operador, meta, se não bater, aprovação (manual | agent)
  extra_excluded        TEXT[]      NOT NULL DEFAULT '{}',   -- nichos fora de questão além da lista fixa do Pluto
  legal_review          TEXT        NOT NULL DEFAULT 'agent',-- disclaimer e páginas institucionais: revisão do agente
  status                TEXT        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'niche_research', 'niche_report', 'niche_chosen')),
  research_error        TEXT,
  research_started_at   TIMESTAMPTZ,
  research_finished_at  TIMESTAMPTZ,
  chosen_niche_id       BIGINT,
  created_by            BIGINT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS arb_niche_candidates (
  id              BIGSERIAL PRIMARY KEY,
  new_site_id     BIGINT      NOT NULL REFERENCES arb_new_sites(id) ON DELETE CASCADE,
  country         TEXT        NOT NULL,
  language        TEXT        NOT NULL,
  niche           TEXT        NOT NULL,
  description     TEXT,
  seeds           TEXT[]      NOT NULL DEFAULT '{}',
  searches        BIGINT,                 -- buscas/mês somadas das melhores ideias
  bid_high        NUMERIC(12,2),          -- lance de topo de página médio, ponderado pelas buscas
  currency        TEXT,
  trend_pct       NUMERIC(8,1),           -- últimos 3 meses contra os 3 primeiros dos 12
  seasonality     NUMERIC(6,2),           -- pico ÷ média dos 12 meses
  fb_interest     TEXT,
  fb_audience     BIGINT,                 -- público no país (estimativa da Meta) ou, sem ela, o do interesse
  fb_audience_scope TEXT,                 -- country | global
  special_category TEXT,                  -- categoria especial da Meta que o nicho exige (ex.: EMPLOYMENT)
  flags           TEXT[]      NOT NULL DEFAULT '{}',   -- motivos de alerta
  score           NUMERIC(14,4),
  excluded        BOOLEAN     NOT NULL DEFAULT false,
  rank            INT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arb_niche_candidates_site ON arb_niche_candidates (new_site_id, score DESC);
