-- 063 · v0.18.86 · Agência Autônoma: Fluxo de boas-vindas e Opt-in personalizado do web push da Publeno
/* A API (MCP) da Publeno só cria pushes avulsos (create_push). O Fluxo de boas-vindas (sequência de pushes depois da
   inscrição) e o Opt-in personalizado (convite antes da permissão do navegador) são configurados à mão no painel
   (/dashboard/web-push). O Pluto gera o rascunho (à mão ou pela IA), mostra o roteiro campo a campo para copiar e um
   SuperAdmin confirma quando está publicado na Publeno — o mesmo fluxo manual do bloco rewarded antes da API. */
CREATE TABLE IF NOT EXISTS arb_push_assets (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id       BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('welcome', 'optin')),
  name          TEXT NOT NULL,
  config        JSONB NOT NULL,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  source        TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'ai')),
  ai_model      TEXT,
  ai_rationale  TEXT,
  published_at  TIMESTAMPTZ,
  published_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS arb_push_assets_site ON arb_push_assets (site_id, kind, status);
