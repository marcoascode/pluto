-- 055 · v0.18.70 · Meta Ads: marcadores das regras de manutenção e escala do Otimizador nos anúncios
/* A tela Meta Ads marca os anúncios ativos em que o Otimizador aplicou uma regra que os mantém rodando ou os escala.
   Manutenção (proteção do CPC barato): o registro do primeiro CPC abaixo do valor (arb_ad_cpc_marks) passa a guardar
   quando a proteção foi de fato aplicada (ROI abaixo do mínimo e o anúncio mantido), o drop-off visto e a duração. */
ALTER TABLE arb_ad_cpc_marks
  ADD COLUMN last_protected_at TIMESTAMPTZ,
  ADD COLUMN drop_off_pct      NUMERIC(5, 1),
  ADD COLUMN min_days          INT;
