-- 031 · v0.18.21 · Edição de campanhas Google Ads — Etapa 3: excluir e adicionar placements
/* O registro (gads_changes) passa a guardar também o placement, o critério criado/removido no Google e o lote:
   uma ação na tela (ex.: excluir 5 placements em 4 campanhas) vira várias linhas com o mesmo batch_id.
   O limite de alterações por hora conta lotes (uma ação = uma alteração). */
ALTER TABLE gads_changes ADD COLUMN placement TEXT;
ALTER TABLE gads_changes ADD COLUMN resource TEXT;
ALTER TABLE gads_changes ADD COLUMN batch_id UUID;
CREATE INDEX gads_changes_resource_idx ON gads_changes (resource) WHERE resource IS NOT NULL;
CREATE INDEX gads_changes_batch_idx ON gads_changes (user_id, batch_id) WHERE batch_id IS NOT NULL;
