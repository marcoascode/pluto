-- 060 · v0.18.80 · Agência Autônoma: o A/B da Publeno de cada LP testa até 8 versões do bloco (formato, copy, cores…)
/* Antes, as versões de um experimento eram os blocos de cada gatilho da LP (arm_blocks). Agora cada experimento leva:
   o bloco atual (controle), o outro formato (quiz × card) e versões geradas pela IA que variam copy, cores, estrutura do
   quiz, posição do card e ícone. As versões são configurações completas guardadas no próprio experimento (arms), não
   blocos: só a vencedora vira bloco, no fim. results e arm_ids passam a ser por posição da versão ("0" = controle). */
ALTER TABLE arb_rewarded_test_runs
  ADD COLUMN arms       JSONB NOT NULL DEFAULT '[]',   -- [{ name, trigger, dims, hypothesis, config }]
  ADD COLUMN winner_arm INT,                           -- posição da versão aplicada (0 = controle)
  DROP COLUMN arm_blocks;
