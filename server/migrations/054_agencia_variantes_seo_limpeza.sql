-- 054 · v0.18.68 · Agência Autônoma: noindex/canonical e limpeza das variantes das LPs em teste
/* As variantes 2 a 5 de uma LP (páginas com o mesmo conteúdo e caminho próprio, para cada gatilho rewarded ter o seu
   bloco na Publeno e o seu drop-off no Journey 360) recebem noindex e canonical para a LP original pelo plugin de SEO do
   site (Rank Math ou Yoast), conferido no HTML público da página. No fim do teste, as variantes sem campanha ativa
   voltam a rascunho no WordPress e os blocos delas são arquivados no Pluto. */
ALTER TABLE arb_lp_variants
  ADD COLUMN seo_status   TEXT CHECK (seo_status IN ('ok', 'unsupported', 'unverified')),
  ADD COLUMN seo_attempts INT NOT NULL DEFAULT 0,
  ADD COLUMN seo_note     TEXT,
  ADD COLUMN retired_at   TIMESTAMPTZ;                       -- página voltou a rascunho no fim do teste
