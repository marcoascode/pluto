-- 051 · v0.18.60 · Flag própria para editar campanhas Meta Ads pelo dash (pausar / ativar / excluir campanha, conjunto e anúncio)
/* can_edit_meta_ads: separada de can_create_meta_campaigns (criação automatizada). Só o SuperAdmin liga/desliga
   (PUT /admin/users/:id/meta-ads-edit); granted_* guarda quem e quando. Como no Google Ads, Gestor e Gerente com a flag
   são obrigados a ativar o 2FA e confirmar o código para alterar. Ninguém recebe a flag automaticamente. */
ALTER TABLE users ADD COLUMN can_edit_meta_ads BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN meta_ads_edit_granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN meta_ads_edit_granted_at TIMESTAMPTZ;
