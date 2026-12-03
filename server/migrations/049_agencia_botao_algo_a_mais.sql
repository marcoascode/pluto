-- 049 · v0.18.52 · Agência Autônoma: modelo e cor do botão do "algo a mais" das LPs (por site)
/* model: pulse (borda pulsante) · shine (brilho) · solid · outline · link (link simples, como antes).
   color: #RRGGBB · fullWidth: botão na largura do texto · middle: repete o botão antes do H2 do meio da LP. */
ALTER TABLE arb_sites ADD COLUMN cta_style JSONB NOT NULL DEFAULT '{"model": "pulse", "color": "#16a34a", "fullWidth": true, "middle": false}'::jsonb;
