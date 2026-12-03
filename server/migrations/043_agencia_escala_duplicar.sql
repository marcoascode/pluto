-- 043 · v0.18.41 · Agência Autônoma: escala por duplicação da campanha vencedora
/* scale_duplicate: a campanha (original) foi copiada na Meta com orçamento maior. budget_object_id = ID da campanha
   CÓPIA; budget_before_minor = orçamento da original; budget_after_minor = orçamento dado à cópia.
   A cópia é otimizada como qualquer campanha; se o ROI dela ficar abaixo do ROI de escala na primeira análise,
   ela é pausada (a original segue no orçamento de antes). */
ALTER TABLE arb_optimizer_actions DROP CONSTRAINT IF EXISTS arb_optimizer_actions_action_check;
ALTER TABLE arb_optimizer_actions ADD CONSTRAINT arb_optimizer_actions_action_check
  CHECK (action IN ('pause_ad', 'end_campaign', 'scale_up', 'scale_revert', 'scale_pause', 'scale_duplicate'));
CREATE INDEX arb_optimizer_actions_copy ON arb_optimizer_actions (budget_object_id) WHERE action = 'scale_duplicate';
