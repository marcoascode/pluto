-- 050 · v0.18.59 · Meta Ads: pausar / ativar / excluir campanha, conjunto e anúncio pela tela /meta-ads
/* Registro somente inclusão de cada ação enviada à Meta (inclusive as recusadas), como o gads_changes do Google Ads.
   level: campaign | adset | ad · kind: pause | enable | delete · token_source: de onde veio o token usado
   (profile:<id> = Perfil do próprio usuário · site:<id> = System User de um site da Agência). */
CREATE TABLE meta_changes (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       BIGINT REFERENCES users(id) ON DELETE SET NULL,
  user_name     TEXT NOT NULL,
  account_id    BIGINT REFERENCES integration_accounts(id) ON DELETE SET NULL,
  ad_account    TEXT NOT NULL,
  campaign_id   BIGINT REFERENCES campaigns(id) ON DELETE SET NULL,
  campaign_ext  TEXT,
  campaign_name TEXT,
  level         TEXT NOT NULL CHECK (level IN ('campaign', 'adset', 'ad')),
  object_ext    TEXT NOT NULL,
  object_name   TEXT,
  kind          TEXT NOT NULL CHECK (kind IN ('pause', 'enable', 'delete')),
  before_value  JSONB,
  after_value   JSONB,
  status        TEXT NOT NULL CHECK (status IN ('ok', 'error')),
  token_source  TEXT,
  meta_response JSONB,
  error         TEXT,
  ip            TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX meta_changes_user_idx ON meta_changes (user_id, created_at DESC);
CREATE INDEX meta_changes_campaign_idx ON meta_changes (campaign_id, created_at DESC);

CREATE FUNCTION meta_changes_readonly() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.user_id IS NULL OR NEW.user_id = OLD.user_id)
     AND (NEW.account_id IS NULL OR NEW.account_id = OLD.account_id)
     AND (NEW.campaign_id IS NULL OR NEW.campaign_id = OLD.campaign_id)
     AND (to_jsonb(NEW) - 'user_id' - 'account_id' - 'campaign_id') = (to_jsonb(OLD) - 'user_id' - 'account_id' - 'campaign_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'meta_changes é somente inclusão: o registro de alterações não pode ser editado nem apagado';
END $$;
CREATE TRIGGER meta_changes_no_update BEFORE UPDATE OR DELETE ON meta_changes FOR EACH ROW EXECUTE FUNCTION meta_changes_readonly();
