-- 057 · v0.18.77 · Agência Autônoma: blocos rewarded enviados à Publeno pela API (MCP upsert_ad_block)
/* O Pluto cria, liga e desliga na Publeno os blocos rewarded das LPs (antes, copiados à mão no painel).
   publeno_config_id = id_config do bloco na Publeno (list_ad_blocks / upsert_ad_block);
   publeno_state     = situação do bloco na Publeno da última sincronização: 'on' (status "1") ou 'off' (status "0");
   publeno_sync_hash = hash dos valores enviados da última vez (evita reenvio sem mudança);
   publeno_sync_error / publeno_sync_attempts = última falha e tentativas seguidas sem sucesso (zera no sucesso). */
ALTER TABLE arb_rewarded_blocks
  ADD COLUMN publeno_config_id     BIGINT,
  ADD COLUMN publeno_state         TEXT CHECK (publeno_state IS NULL OR publeno_state IN ('on', 'off')),
  ADD COLUMN publeno_synced_at     TIMESTAMPTZ,
  ADD COLUMN publeno_sync_hash     TEXT,
  ADD COLUMN publeno_sync_error    TEXT,
  ADD COLUMN publeno_sync_attempts INT NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX arb_rewarded_blocks_publeno ON arb_rewarded_blocks (site_id, publeno_config_id) WHERE publeno_config_id IS NOT NULL;
