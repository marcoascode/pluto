-- 034 · v0.18.26 · Agência Autônoma de Arbitragem — Fase 0: permissão, cadastro dos sites e Skills dos agentes
/* can_use_arbitrage_agency: libera o módulo /agencia. Só o SuperAdmin liga/desliga (PUT /admin/users/:id/agency).
   Ver o módulo exige a flag; cadastrar sites, credenciais e editar Skills exige a flag E o papel SuperAdmin. */
ALTER TABLE users ADD COLUMN can_use_arbitrage_agency BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN agency_granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN agency_granted_at TIMESTAMPTZ;

/* Um cadastro por site operado pela Agência. Segredos (Application Password, token do System User, chave do provedor
   de imagem) ficam cifrados (AES-256-GCM, lib/crypto) e nunca voltam para o front. checks = último teste de cada conexão. */
CREATE TABLE arb_sites (
  id                     BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  domain_id              BIGINT NOT NULL UNIQUE REFERENCES domains(id) ON DELETE CASCADE,
  gam_account_id         BIGINT REFERENCES integration_accounts(id) ON DELETE SET NULL,   -- rede GAM (Publeno)
  niche                  TEXT NOT NULL DEFAULT 'jobs' CHECK (niche IN ('jobs', 'courses', 'games', 'other')),
  languages              TEXT[] NOT NULL DEFAULT '{en}',
  target_geos            TEXT[] NOT NULL DEFAULT '{US}',
  publeno_confirmed      BOOLEAN NOT NULL DEFAULT FALSE,   -- scripts da Publeno no GTM: key-values utm_*, rewarded com recusa, CMP
  -- WordPress
  wp_url                 TEXT,
  wp_username            TEXT NOT NULL DEFAULT 'pluto-agent',
  wp_app_password_enc    BYTEA,
  -- Meta (System User do BM)
  meta_business_id       TEXT,
  meta_system_user_id    TEXT,
  meta_system_user_name  TEXT,
  meta_token_enc         BYTEA,
  meta_ad_account_id     TEXT,
  meta_page_id           TEXT,
  meta_pixel_id          TEXT,
  meta_domain_verified   BOOLEAN NOT NULL DEFAULT FALSE,
  -- Google Ads (Keyword Planner)
  google_ads_customer_id TEXT CHECK (google_ads_customer_id IS NULL OR google_ads_customer_id ~ '^\d{10}$'),
  -- IA e criativos
  image_provider         TEXT CHECK (image_provider IS NULL OR image_provider IN ('google', 'openai', 'flux', 'ideogram')),
  image_api_key_enc      BYTEA,
  ai_monthly_cap_usd     NUMERIC(12,2) CHECK (ai_monthly_cap_usd IS NULL OR ai_monthly_cap_usd >= 0),
  -- operação
  operation_start_date   DATE,
  campaign_start_time    TIME NOT NULL DEFAULT '00:00',    -- campanhas novas começam neste horário (fuso da conta de anúncio), sem data de término
  min_roi_pct            NUMERIC(6,2) NOT NULL DEFAULT 5,  -- abaixo disso (ROI médio) a campanha é encerrada
  test_budget_brl        NUMERIC(12,2) NOT NULL DEFAULT 50 CHECK (test_budget_brl > 0),   -- orçamento diário inicial por conjunto
  status                 TEXT NOT NULL DEFAULT 'setup' CHECK (status IN ('setup', 'active', 'paused')),
  notes                  TEXT,
  checks                 JSONB NOT NULL DEFAULT '{}',
  created_by             BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);

/* Skills dos agentes: uma por atividade, com histórico. Cada versão guarda a base padrão, as diretrizes da empresa
   (camada que prevalece sobre a base) e parâmetros. Editar = nova versão; restaurar = nova versão copiando uma antiga. */
CREATE TABLE arb_skills (
  key         TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  sort        INT NOT NULL DEFAULT 0
);
CREATE TABLE arb_skill_versions (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  skill_key   TEXT NOT NULL REFERENCES arb_skills(key) ON DELETE CASCADE,
  version     INT NOT NULL,
  base        TEXT NOT NULL,
  guidelines  TEXT NOT NULL DEFAULT '',
  params      JSONB NOT NULL DEFAULT '{}',
  note        TEXT,
  created_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (skill_key, version)
);
