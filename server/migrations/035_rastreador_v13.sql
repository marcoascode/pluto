-- 035 · v0.18.28 · Rastreador do Pluto v1.3 (Agência Autônoma, Fase 1)
/* Visitas (sessões) no agregado diário: a v1.3 manda ss=1 na 1ª página de cada visita (nova, outro anúncio ou 30 min
   parada). A v1.2 não manda: sessions fica 0 nos dias/sites ainda com a v1.2. */
ALTER TABLE tracker_daily ADD COLUMN IF NOT EXISTS sessions BIGINT NOT NULL DEFAULT 0;

/* Agregado por HORA (UTC) × site × UTMs × tipo de página × país × dispositivo, só da v1.3. É a base do lucro por hora e
   das decisões de corte dos agentes. Impressões separadas por formato e o funil do rewarded:
   oferecido (rewardedSlotReady) → exibido (renderizado) → recompensa (rewardedSlotGranted); fechado (rewardedSlotClosed).
   Recusa/abandono do rewarded = oferecido − exibido. Guardado por 180 dias (limpeza na própria coleta). */
CREATE TABLE IF NOT EXISTS tracker_hourly (
  hour          TIMESTAMPTZ NOT NULL,              -- início da hora, UTC
  domain_id     BIGINT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  utm_campaign  TEXT NOT NULL DEFAULT '',
  utm_content   TEXT NOT NULL DEFAULT '',
  utm_source    TEXT NOT NULL DEFAULT '',
  page_type     TEXT NOT NULL DEFAULT '',          -- lp | job | post | page | home | archive | … ('' = desconhecido)
  country       TEXT NOT NULL DEFAULT '',
  device        TEXT NOT NULL DEFAULT '',
  sessions      BIGINT NOT NULL DEFAULT 0,
  pageviews     BIGINT NOT NULL DEFAULT 0,
  impressions   BIGINT NOT NULL DEFAULT 0,
  im_display    BIGINT NOT NULL DEFAULT 0,
  im_rewarded   BIGINT NOT NULL DEFAULT 0,
  im_outofpage  BIGINT NOT NULL DEFAULT 0,         -- interstitial, âncora e outros blocos sem espaço na página
  rw_offered    BIGINT NOT NULL DEFAULT 0,
  rw_shown      BIGINT NOT NULL DEFAULT 0,
  rw_granted    BIGINT NOT NULL DEFAULT 0,
  rw_closed     BIGINT NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (hour, domain_id, utm_campaign, utm_content, utm_source, page_type, country, device)
);
CREATE INDEX IF NOT EXISTS tracker_hourly_dom_idx ON tracker_hourly (domain_id, hour);

/* Formato observado de cada bloco de anúncios (caminho no GPT), com as impressões contadas em cada formato.
   Serve para separar display, rewarded e out-of-page na estimativa de receita por eCPM do bloco. */
CREATE TABLE IF NOT EXISTS tracker_unit_formats (
  domain_id    BIGINT NOT NULL REFERENCES domains(id) ON DELETE CASCADE,
  ad_unit      TEXT NOT NULL,
  format       TEXT NOT NULL CHECK (format IN ('display', 'rewarded', 'outofpage')),
  impressions  BIGINT NOT NULL DEFAULT 0,
  first_seen   DATE NOT NULL DEFAULT current_date,
  last_seen    DATE NOT NULL DEFAULT current_date,
  PRIMARY KEY (domain_id, ad_unit, format)
);
