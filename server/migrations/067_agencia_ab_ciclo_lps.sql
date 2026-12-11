-- 067 · v0.18.91 · A/B do rewarded por ciclo de LPs: cada LP do ciclo (nova, mantida ou existente escolhida) ganha o
-- experimento do ciclo; o run guarda o ciclo de LPs que o abriu, e termina junto com ele.
ALTER TABLE arb_rewarded_test_runs ADD COLUMN IF NOT EXISTS lp_cycle_id BIGINT REFERENCES arb_lp_cycles(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS arb_rewarded_test_runs_lp_cycle ON arb_rewarded_test_runs (lp_cycle_id) WHERE lp_cycle_id IS NOT NULL;
