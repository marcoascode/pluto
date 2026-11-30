-- 030 · v0.18.20 · Edição de campanhas Google Ads — Etapa 2: CPA/ROAS desejado e orçamento
/* Configuração atual de cada campanha Google Ads (lida no sync de estrutura e relida depois de cada alteração pelo dash).
   Valores na MOEDA DA CONTA (integration_accounts.currency), em micros como o Google entrega. */
ALTER TABLE campaigns ADD COLUMN gads_channel TEXT;                 -- advertising_channel_type: DISPLAY, SEARCH, DEMAND_GEN, PERFORMANCE_MAX…
ALTER TABLE campaigns ADD COLUMN gads_bidding TEXT;                 -- bidding_strategy_type: MAXIMIZE_CONVERSIONS, TARGET_CPA, TARGET_ROAS…
ALTER TABLE campaigns ADD COLUMN gads_portfolio BOOLEAN NOT NULL DEFAULT false;   -- lance de carteira (a meta fica na estratégia compartilhada)
ALTER TABLE campaigns ADD COLUMN gads_target_cpa_micros BIGINT;
ALTER TABLE campaigns ADD COLUMN gads_target_roas NUMERIC(10,4);    -- razão (3.5 = 350%)
ALTER TABLE campaigns ADD COLUMN gads_budget_resource TEXT;         -- customers/{cid}/campaignBudgets/{id}
ALTER TABLE campaigns ADD COLUMN gads_budget_micros BIGINT;
ALTER TABLE campaigns ADD COLUMN gads_budget_shared BOOLEAN;
ALTER TABLE campaigns ADD COLUMN gads_budget_period TEXT;           -- DAILY | CUSTOM_PERIOD
ALTER TABLE campaigns ADD COLUMN gads_settings_at TIMESTAMPTZ;
CREATE INDEX campaigns_gads_budget_idx ON campaigns (gads_budget_resource) WHERE gads_budget_resource IS NOT NULL;

ALTER TABLE ad_groups ADD COLUMN gads_target_cpa_micros BIGINT;
ALTER TABLE ad_groups ADD COLUMN gads_target_roas NUMERIC(10,4);

/* Custo/Conv da campanha no período: custo e conversões por dia, na moeda da conta (sync de métricas). */
CREATE TABLE gads_campaign_daily (
  campaign_id BIGINT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  date        DATE NOT NULL,
  cost        NUMERIC(16,4) NOT NULL DEFAULT 0,
  conversions NUMERIC(14,4) NOT NULL DEFAULT 0,
  conv_value  NUMERIC(16,4) NOT NULL DEFAULT 0,
  PRIMARY KEY (campaign_id, date)
);

/* Registro de alterações feitas no Google Ads pelo dash: quem, quando, antes e depois, resposta do Google, IP.
   Ninguém edita nem apaga (o gatilho abaixo recusa UPDATE e DELETE). A tela do registro chega na Etapa 4. */
CREATE TABLE gads_changes (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       BIGINT REFERENCES users(id) ON DELETE SET NULL,
  user_name     TEXT NOT NULL,                       -- guardado também em texto: o registro sobrevive à exclusão do usuário
  account_id    BIGINT REFERENCES integration_accounts(id) ON DELETE SET NULL,
  customer_id   TEXT NOT NULL,
  campaign_id   BIGINT REFERENCES campaigns(id) ON DELETE SET NULL,
  campaign_ext  TEXT,
  campaign_name TEXT,
  ad_group_ext  TEXT,
  kind          TEXT NOT NULL,                       -- target_cpa | target_roas | budget | placement_* (Etapa 3)
  before_value  JSONB,
  after_value   JSONB,
  change_pct    NUMERIC(10,2),
  status        TEXT NOT NULL CHECK (status IN ('ok', 'partial', 'error', 'validated')),
  google_response JSONB,
  error         TEXT,
  ip            TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX gads_changes_user_idx ON gads_changes (user_id, created_at DESC);
CREATE INDEX gads_changes_created_idx ON gads_changes (created_at DESC);
CREATE INDEX gads_changes_campaign_idx ON gads_changes (campaign_id, created_at DESC);

/* Única mudança aceita: o Postgres zerando user_id/account_id/campaign_id quando o usuário, a conta ou a campanha
   é excluída (ON DELETE SET NULL). Nome do usuário, campanha, valores e resposta do Google continuam como estavam. */
CREATE FUNCTION gads_changes_readonly() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.user_id IS NULL OR NEW.user_id = OLD.user_id)
     AND (NEW.account_id IS NULL OR NEW.account_id = OLD.account_id)
     AND (NEW.campaign_id IS NULL OR NEW.campaign_id = OLD.campaign_id)
     AND (to_jsonb(NEW) - 'user_id' - 'account_id' - 'campaign_id') = (to_jsonb(OLD) - 'user_id' - 'account_id' - 'campaign_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'gads_changes é somente inclusão: o registro de alterações não pode ser editado nem apagado';
END $$;
CREATE TRIGGER gads_changes_no_update BEFORE UPDATE OR DELETE ON gads_changes FOR EACH ROW EXECUTE FUNCTION gads_changes_readonly();
