-- 064 · v0.18.87 · Redator de push: categorias e caminhos que os links do Fluxo de boas-vindas não podem usar
/* Ex.: num site de vagas, a categoria "united-states" (e as subcategorias) guarda vagas que são apagadas de tempos em
   tempos: um push com esse link vira 404. Cada item é o slug de uma categoria do WordPress (vale para ela e as
   subcategorias, consultadas pela REST API do site) e também bloqueia qualquer URL com esse trecho no caminho. */
ALTER TABLE arb_sites ADD COLUMN IF NOT EXISTS push_link_exclusions TEXT[] NOT NULL DEFAULT '{}';
