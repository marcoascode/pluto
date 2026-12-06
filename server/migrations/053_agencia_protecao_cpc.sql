-- 053 · v0.18.65 · Agência Autônoma: proteção do CPC barato no Otimizador
/* Regra (EUA; outros países com os próprios valores em countryRules da Skill Otimizador): anúncio com CPC abaixo de
   R$ 1,80 fica ativo por pelo menos 2 dias contados do PRIMEIRO registro do CPC abaixo do valor, mesmo com o ROI abaixo
   do mínimo, desde que o drop-off da URL (Journey 360) não passe de 50%. O Otimizador grava aqui, a cada execução, o
   primeiro momento em que viu o CPC (da vida inteira do anúncio) abaixo do valor do país. */
CREATE TABLE arb_ad_cpc_marks (
  meta_ad_id        TEXT PRIMARY KEY,
  site_id           BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  meta_campaign_id  TEXT NOT NULL,
  country           TEXT,                                  -- país cujas regras foram usadas (null = vários países com as mesmas regras)
  threshold_brl     NUMERIC(10, 2) NOT NULL,               -- valor do CPC barato no momento do registro
  first_cpc_brl     NUMERIC(10, 4) NOT NULL,               -- CPC visto no primeiro registro
  first_below_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX arb_ad_cpc_marks_campaign ON arb_ad_cpc_marks (meta_campaign_id);
