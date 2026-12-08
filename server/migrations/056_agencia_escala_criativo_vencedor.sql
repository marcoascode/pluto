-- 056 · v0.18.76 · Agência Autônoma: escala do criativo vencedor em campanha duplicada só com ele
/* scale_winner: um anúncio (meta_ad_id) atingiu a regra do criativo vencedor (countryRules.<país>.winnerScale: impressões
   mínimas acumuladas, CPC abaixo do valor e ROI acima do mínimo do site) e a campanha (meta_campaign_id) foi copiada na
   Meta só com o conjunto dele e só ele ativo. budget_object_id = ID da campanha CÓPIA; budget_before_minor = orçamento
   da original (campanha no CBO, conjunto do anúncio no ABO); budget_after_minor = orçamento dado à cópia.
   Cada anúncio gera no máximo uma cópia; cópias não geram cópias. */
ALTER TABLE arb_optimizer_actions DROP CONSTRAINT IF EXISTS arb_optimizer_actions_action_check;
ALTER TABLE arb_optimizer_actions ADD CONSTRAINT arb_optimizer_actions_action_check
  CHECK (action IN ('pause_ad', 'end_campaign', 'scale_up', 'scale_revert', 'scale_pause', 'scale_duplicate', 'scale_winner'));
CREATE INDEX arb_optimizer_actions_winner ON arb_optimizer_actions (budget_object_id) WHERE action = 'scale_winner';
CREATE INDEX arb_optimizer_actions_winner_ad ON arb_optimizer_actions (meta_ad_id) WHERE action = 'scale_winner';
