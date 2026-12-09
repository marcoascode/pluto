-- 061 · v0.18.81 · Agência Autônoma: teste de LP de uma semana com o A/B da Publeno na LP única
/* Antes, cada LP nova ganhava 5 páginas iguais (uma por gatilho) e uma campanha por dia, cada uma numa página. Agora:
   - a LP tem UMA página com o A/B da Publeno (ciclo 1: 4 versões — o bloco atual, o outro formato e uma versão da IA de
     cada formato); o Elemento próprio, que o A/B não troca, segue numa segunda página só para ele (parâmetro
     lpOwnElementPage);
   - uma campanha por página; campanha nova para a mesma página só quando o Otimizador encerra a anterior (todos os
     criativos pausados pelas regras), num dia de campanha dentro da janela de 7 dias;
   - LP aprovada abre o ciclo 2 do A/B, com até 8 versões (parâmetro test.armsPerLp).
   Os experimentos das LPs ficam na mesma tabela dos testes de gatilho: test_id vazio, lp_test_id e cycle preenchidos. */
ALTER TABLE arb_rewarded_test_runs
  ALTER COLUMN test_id DROP NOT NULL,
  ADD COLUMN lp_test_id BIGINT REFERENCES arb_lp_tests(id) ON DELETE CASCADE,
  ADD COLUMN cycle      INT NOT NULL DEFAULT 1 CHECK (cycle IN (1, 2)),
  ADD CONSTRAINT arb_rewarded_test_runs_owner CHECK ((test_id IS NULL) <> (lp_test_id IS NULL));
CREATE INDEX arb_rewarded_test_runs_lp_test ON arb_rewarded_test_runs (lp_test_id, cycle) WHERE lp_test_id IS NOT NULL;

/* Campanhas por página: a 1ª e as que substituem uma campanha encerrada pelo Otimizador (task_id = a mais recente). */
ALTER TABLE arb_lp_variants ADD COLUMN campaigns INT NOT NULL DEFAULT 0;
UPDATE arb_lp_variants SET campaigns = 1 WHERE status = 'launched';
