-- 052 · v0.18.63 · Agência Autônoma: teste de LP de uma semana (uma campanha por dia útil, cada uma com um gatilho rewarded)
/* Antes: cada LP nova ganhava UMA campanha; se a campanha fosse encerrada pelo Otimizador, a LP ficava de lado.
   Agora cada LP publicada abre um teste de testDays dias (padrão 7). Em cada dia útil do teste o Orquestrador abre uma
   campanha nova para a LP, com criativos novos, apontando para uma VARIANTE da LP: uma página do WordPress com o mesmo
   conteúdo e um gatilho rewarded diferente (quiz de 1, 2 ou 3 perguntas, Elemento Customizado ou Elemento próprio).
   Cada variante tem o seu caminho, então a segmentação "Apenas Páginas" da Publeno separa os blocos e o Journey 360 mede o
   drop-off de cada gatilho. No fim da janela, ROI da LP (todas as campanhas do teste) ≥ ROI mínimo do site → aprovada;
   abaixo → descartada (não recebe mais campanhas); sem gasto → expirada (dá para reiniciar). */
CREATE TABLE arb_lp_tests (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id      BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  task_id      BIGINT REFERENCES arb_tasks(id) ON DELETE SET NULL,          -- tarefa new_lp que escreveu a LP
  lp_draft_id  BIGINT REFERENCES arb_lp_drafts(id) ON DELETE SET NULL,
  keyword      TEXT NOT NULL,
  title        TEXT NOT NULL,
  lp_url       TEXT NOT NULL,                                               -- página principal (variante 1)
  lp_path      TEXT NOT NULL,
  wp_page_id   BIGINT,
  status       TEXT NOT NULL DEFAULT 'testing' CHECK (status IN ('testing', 'approved', 'discarded', 'expired', 'cancelled')),
  test_days    INT NOT NULL DEFAULT 7,
  started_on   DATE,                                                        -- dia da primeira campanha (fuso do Pluto)
  ends_on      DATE,                                                        -- último dia da janela (started_on + test_days - 1)
  result       JSONB,                                                       -- números da decisão
  decided_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX arb_lp_tests_site ON arb_lp_tests (site_id, status, created_at DESC);

CREATE TABLE arb_lp_variants (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  test_id       BIGINT NOT NULL REFERENCES arb_lp_tests(id) ON DELETE CASCADE,
  site_id       BIGINT NOT NULL REFERENCES arb_sites(id) ON DELETE CASCADE,
  seq           INT NOT NULL,                                               -- ordem de uso (1 = primeira campanha)
  trigger       TEXT NOT NULL CHECK (trigger IN ('quiz', 'element_custom', 'element_custom_user')),
  quiz_questions INT CHECK (quiz_questions BETWEEN 1 AND 3),
  lp_url        TEXT,
  lp_path       TEXT,
  wp_page_id    BIGINT,
  block_id      BIGINT REFERENCES arb_rewarded_blocks(id) ON DELETE SET NULL,
  task_id       BIGINT REFERENCES arb_tasks(id) ON DELETE SET NULL,          -- tarefa new_test da campanha desta variante
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'created', 'launched', 'failed', 'skipped')),
  attempts      INT NOT NULL DEFAULT 0,
  error         TEXT,
  launched_on   DATE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (test_id, seq)
);
CREATE INDEX arb_lp_variants_site ON arb_lp_variants (site_id, status);
