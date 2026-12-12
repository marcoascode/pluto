-- 068 · v0.18.95 · Pesquisa de palavras-chave: público do tema na Meta e ROI das LPs parecidas entram na nota da pauta.
ALTER TABLE arb_topics ADD COLUMN IF NOT EXISTS base_score     NUMERIC(14,4);   -- lance × volume (nota antiga)
ALTER TABLE arb_topics ADD COLUMN IF NOT EXISTS fb_interest    TEXT;            -- interesse da Meta mais parecido com a palavra-chave
ALTER TABLE arb_topics ADD COLUMN IF NOT EXISTS fb_audience    BIGINT;          -- público desse interesse (limite superior da Meta)
ALTER TABLE arb_topics ADD COLUMN IF NOT EXISTS hist_roi_pct   NUMERIC(8,1);    -- ROI ponderado pelo gasto das LPs parecidas do nicho
ALTER TABLE arb_topics ADD COLUMN IF NOT EXISTS hist_spend_brl NUMERIC(12,2);   -- gasto somado dessas LPs
ALTER TABLE arb_topics ADD COLUMN IF NOT EXISTS hist_lps       INT;             -- quantas LPs parecidas
