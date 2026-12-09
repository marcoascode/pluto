-- 058 · v0.18.78 · Agência Autônoma: LP sem imagem destacada; imagem opcional no corpo, a critério do Redator
/* A LP é publicada como página (0.18.63) e deixa de ter imagem destacada. O Redator decide se uma imagem enriquece o
   conteúdo: image_prompt (inglês) + image_alt (idioma do site); image_prompt nulo = LP sem imagem. Na publicação, a
   imagem é gerada em memória, enviada à Mídia do WordPress e entra logo depois da introdução (o html publicado fica no
   rascunho, para as variantes). */
ALTER TABLE arb_lp_drafts ADD COLUMN image_alt TEXT;
-- rascunhos ainda não publicados: o image_prompt era da imagem destacada (do Estrategista), não uma decisão do Redator
UPDATE arb_lp_drafts SET image_prompt = NULL WHERE status <> 'published' AND image_prompt IS NOT NULL;
