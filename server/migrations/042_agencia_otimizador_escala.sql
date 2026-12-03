-- 042 · v0.18.40 · Agência Autônoma: Otimizador também escala (aumenta orçamento) e desfaz a escala quando o ROI cai
/* Ações novas: scale_up (orçamento + passo), scale_revert (volta ao orçamento anterior), scale_pause (pausa o que foi
   escalado). O orçamento na Meta fica no conjunto de anúncios (ABO) ou na campanha (CBO): budget_level/budget_object_id
   dizem onde; budget_before/after_minor guardam os valores em centavos da moeda da conta, para o "voltar ao anterior". */
ALTER TABLE arb_optimizer_actions DROP CONSTRAINT IF EXISTS arb_optimizer_actions_action_check;
ALTER TABLE arb_optimizer_actions ADD CONSTRAINT arb_optimizer_actions_action_check
  CHECK (action IN ('pause_ad', 'end_campaign', 'scale_up', 'scale_revert', 'scale_pause'));
ALTER TABLE arb_optimizer_actions ADD COLUMN budget_level        TEXT CHECK (budget_level IS NULL OR budget_level IN ('campaign', 'adset'));
ALTER TABLE arb_optimizer_actions ADD COLUMN budget_object_id    TEXT;
ALTER TABLE arb_optimizer_actions ADD COLUMN budget_before_minor BIGINT;
ALTER TABLE arb_optimizer_actions ADD COLUMN budget_after_minor  BIGINT;
