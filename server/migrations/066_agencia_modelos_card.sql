-- 066 · v0.18.90 · Modelos do Card da Publeno (card_theme): modelo padrão de cada site, decidido pelo torneio no A/B

/* Uma linha por site quando o torneio de modelos termina: "decided" = o modelo vencedor vira o das LPs novas;
   "inconclusive" = sem vencedor no prazo (fica card_theme, o modelo base da Skill). Sem linha = torneio em andamento
   (ou modo "fixed" da Skill). Apagar a linha reabre o torneio. */
CREATE TABLE IF NOT EXISTS arb_card_theme_decisions (
  site_id     BIGINT PRIMARY KEY REFERENCES arb_sites(id) ON DELETE CASCADE,
  status      TEXT NOT NULL CHECK (status IN ('decided', 'inconclusive')),
  card_theme  TEXT NOT NULL DEFAULT '',
  results     JSONB NOT NULL DEFAULT '{}'::jsonb,
  note        TEXT NOT NULL DEFAULT '',
  decided_by  BIGINT REFERENCES users(id) ON DELETE SET NULL,
  decided_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
