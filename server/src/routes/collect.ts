/**
 * 0.18 · Coleta do rastreador próprio (script do Pluto nos sites WordPress). Pública, sem sessão.
 *
 *  POST /collect   (https://app.plutomidia.com.br/api/collect)
 *       corpo text/plain (navigator.sendBeacon, sem preflight de CORS):
 *       {"h":"site.com","c":"<utm_campaign>","ct":"<utm_content>","s":"<utm_source>","pv":1,"im":3}
 *       pv = páginas vistas, im = impressões renderizadas pelo GPT desde o último envio.
 *  v1.2 (v: 2) também manda as visitas SEM UTM e, por impressão, o bloco e o dispositivo:
 *       {"v":2,"h":"site.com","c":"","ct":"","s":"","pv":1,"im":3,"d":"smartphone","u":{"/1234/site/topo":2,"/1234/site/meio":1}}
 *       → tracker_impressions (dia × site × UTMs × bloco × país × dispositivo). O país vem do IP (services/geo.ts),
 *       que não é gravado.
 *  v1.3 (v: 3, 0.18.28) manda tudo da v1.2 e mais:
 *       ss = 1 na 1ª página da visita (sessão) · pt = tipo de página (lp, job, post, page, home, archive…)
 *       uf = formato de cada bloco {caminho: "d"|"r"|"o"} · fm = impressões por formato {d, r, o}
 *       rw = funil do rewarded {r: oferecido, v: exibido, g: recompensa, c: fechado}
 *       → tracker_hourly (hora UTC × site × UTMs × tipo de página × país × dispositivo), tracker_daily.sessions
 *         e tracker_unit_formats (formato observado de cada bloco).
 *
 * Só aceita sites cadastrados em Domínios (e Origin do mesmo site, quando o navegador manda). Os envios são somados
 * em memória e gravados a cada 10 s (um UPSERT por lote e por tabela). Sempre responde 204: o site nunca espera.
 */
import express, { Router } from 'express';
import { q } from '../db.js';
import { today } from '../lib/dates.js';
import { countryOf, warmGeo } from '../services/geo.js';

export const collectRouter = Router();

const FLUSH_MS = 10_000;
const MAX_IM = 200, MAX_PV = 50, MAX_RW = 20;
const HOURLY_RETENTION_DAYS = 180;
/** valores de UTM: até 100 caracteres, sem controle; macros não resolvidas ({{…}}) descartadas */
const clean = (v: unknown) => {
  if (typeof v !== 'string') return '';
  const s = v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
  return /[{}]/.test(s) ? '' : s;
};
const DEVICES = new Set(['desktop', 'smartphone', 'tablet']);
const FORMATS: Record<string, 'display' | 'rewarded' | 'outofpage'> = { d: 'display', r: 'rewarded', o: 'outofpage' };
const MAX_UNITS = 40;
/** caminho do bloco no GPT: /rede[,filho]/a/b — até 200 caracteres */
const unitPath = (v: string) => (v.length <= 200 && /^\/[\w\-.,/]+$/.test(v) ? v : '');
const count = (v: unknown, max: number) => (Number.isFinite(Number(v)) ? Math.min(max, Math.max(0, Math.floor(Number(v)))) : 0);
const host = (h: string) => h.trim().toLowerCase().replace(/^www\./, '');
const pageType = (v: unknown) => (typeof v === 'string' && /^[a-z0-9_-]{1,20}$/.test(v) ? v : '');
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
/** início da hora atual em UTC (ISO) */
const hourNow = () => { const t = new Date(); t.setUTCMinutes(0, 0, 0); return t.toISOString(); };

let domains = new Map<string, string>(), domainsAt = 0;
async function domainId(h: string): Promise<string | undefined> {
  if (Date.now() - domainsAt > 5 * 60_000) {
    domains = new Map((await q<{ id: string; hostname: string }>('SELECT id::text, hostname FROM domains WHERE NOT is_technical')).map((d) => [host(d.hostname), d.id]));
    domainsAt = Date.now();
  }
  return domains.get(host(h));
}

/** 300 envios por minuto por IP (um visitante manda poucos; acima disso é abuso). */
const hits = new Map<string, { n: number; at: number }>();
const limited = (ip: string) => {
  const now = Date.now(), x = hits.get(ip);
  if (!x || now - x.at > 60_000) { hits.set(ip, { n: 1, at: now }); return false; }
  return ++x.n > 300;
};

type Agg = { date: string; dom: string; c: string; ct: string; s: string; pv: number; im: number; ss: number };
type UAgg = { date: string; dom: string; c: string; ct: string; s: string; unit: string; cc: string; dev: string; im: number };
type HAgg = { hour: string; dom: string; c: string; ct: string; s: string; pt: string; cc: string; dev: string;
  ss: number; pv: number; im: number; imD: number; imR: number; imO: number; rwR: number; rwV: number; rwG: number; rwC: number };
type FAgg = { dom: string; unit: string; format: string; im: number };
let buf = new Map<string, Agg>();
let ubuf = new Map<string, UAgg>();
let hbuf = new Map<string, HAgg>();
let fbuf = new Map<string, FAgg>();
let purgedOn = '';

const col = <T, K extends keyof T>(rows: T[], k: K) => rows.map((r) => r[k]);

async function flush() {
  if (ubuf.size) {
    const u = [...ubuf.values()]; ubuf = new Map();
    try {
      await q(`
        INSERT INTO tracker_impressions (date, domain_id, utm_campaign, utm_content, utm_source, ad_unit, country, device, impressions)
        SELECT * FROM unnest($1::date[], $2::bigint[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::bigint[])
        ON CONFLICT (date, domain_id, utm_campaign, utm_content, utm_source, ad_unit, country, device)
        DO UPDATE SET impressions = tracker_impressions.impressions + EXCLUDED.impressions, updated_at = now()`,
      [col(u, 'date'), col(u, 'dom'), col(u, 'c'), col(u, 'ct'), col(u, 's'), col(u, 'unit'), col(u, 'cc'), col(u, 'dev'), col(u, 'im')]);
    } catch (e) { console.error('[collect] falha ao gravar impressões por bloco', (e as Error).message); }
  }
  if (hbuf.size) {
    const h = [...hbuf.values()]; hbuf = new Map();
    try {
      await q(`
        INSERT INTO tracker_hourly (hour, domain_id, utm_campaign, utm_content, utm_source, page_type, country, device,
                                    sessions, pageviews, impressions, im_display, im_rewarded, im_outofpage, rw_offered, rw_shown, rw_granted, rw_closed)
        SELECT * FROM unnest($1::timestamptz[], $2::bigint[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[],
                             $9::bigint[], $10::bigint[], $11::bigint[], $12::bigint[], $13::bigint[], $14::bigint[], $15::bigint[], $16::bigint[], $17::bigint[], $18::bigint[])
        ON CONFLICT (hour, domain_id, utm_campaign, utm_content, utm_source, page_type, country, device) DO UPDATE SET
          sessions = tracker_hourly.sessions + EXCLUDED.sessions, pageviews = tracker_hourly.pageviews + EXCLUDED.pageviews,
          impressions = tracker_hourly.impressions + EXCLUDED.impressions, im_display = tracker_hourly.im_display + EXCLUDED.im_display,
          im_rewarded = tracker_hourly.im_rewarded + EXCLUDED.im_rewarded, im_outofpage = tracker_hourly.im_outofpage + EXCLUDED.im_outofpage,
          rw_offered = tracker_hourly.rw_offered + EXCLUDED.rw_offered, rw_shown = tracker_hourly.rw_shown + EXCLUDED.rw_shown,
          rw_granted = tracker_hourly.rw_granted + EXCLUDED.rw_granted, rw_closed = tracker_hourly.rw_closed + EXCLUDED.rw_closed, updated_at = now()`,
      [col(h, 'hour'), col(h, 'dom'), col(h, 'c'), col(h, 'ct'), col(h, 's'), col(h, 'pt'), col(h, 'cc'), col(h, 'dev'),
        col(h, 'ss'), col(h, 'pv'), col(h, 'im'), col(h, 'imD'), col(h, 'imR'), col(h, 'imO'), col(h, 'rwR'), col(h, 'rwV'), col(h, 'rwG'), col(h, 'rwC')]);
    } catch (e) { console.error('[collect] falha ao gravar agregado por hora', (e as Error).message); }
  }
  if (fbuf.size) {
    const f = [...fbuf.values()]; fbuf = new Map();
    try {
      await q(`
        INSERT INTO tracker_unit_formats (domain_id, ad_unit, format, impressions)
        SELECT * FROM unnest($1::bigint[], $2::text[], $3::text[], $4::bigint[])
        ON CONFLICT (domain_id, ad_unit, format) DO UPDATE SET impressions = tracker_unit_formats.impressions + EXCLUDED.impressions, last_seen = current_date`,
      [col(f, 'dom'), col(f, 'unit'), col(f, 'format'), col(f, 'im')]);
    } catch (e) { console.error('[collect] falha ao gravar formatos dos blocos', (e as Error).message); }
  }
  if (buf.size) {
    const rows = [...buf.values()]; buf = new Map();
    try {
      await q(`
        INSERT INTO tracker_daily (date, domain_id, utm_campaign, utm_content, utm_source, pageviews, impressions, sessions)
        SELECT * FROM unnest($1::date[], $2::bigint[], $3::text[], $4::text[], $5::text[], $6::bigint[], $7::bigint[], $8::bigint[])
        ON CONFLICT (date, domain_id, utm_campaign, utm_content, utm_source)
        DO UPDATE SET pageviews = tracker_daily.pageviews + EXCLUDED.pageviews, impressions = tracker_daily.impressions + EXCLUDED.impressions,
                      sessions = tracker_daily.sessions + EXCLUDED.sessions, updated_at = now()`,
      [col(rows, 'date'), col(rows, 'dom'), col(rows, 'c'), col(rows, 'ct'), col(rows, 's'), col(rows, 'pv'), col(rows, 'im'), col(rows, 'ss')]);
    } catch (e) { console.error('[collect] falha ao gravar lote', (e as Error).message); }
  }
  // limpeza diária do agregado por hora (o diário e o por bloco seguem sem prazo, como antes)
  const d = today();
  if (purgedOn !== d) {
    purgedOn = d;
    q(`DELETE FROM tracker_hourly WHERE hour < now() - make_interval(days => $1)`, [HOURLY_RETENTION_DAYS])
      .catch((e) => console.error('[collect] falha na limpeza do agregado por hora', (e as Error).message));
  }
  if (hits.size > 50_000) hits.clear();
}
warmGeo();
const timer = setInterval(() => { void flush(); }, FLUSH_MS);
timer.unref();
export const flushCollect = flush;

collectRouter.post('/collect', express.text({ type: '*/*', limit: '8kb' }), async (req, res) => {
  res.status(204).end();
  try {
    if (limited(req.ip ?? '')) return;
    const b = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body ?? {}) as Record<string, unknown>;
    const h = typeof b.h === 'string' ? b.h : '';
    const origin = req.headers.origin;
    if (origin) { try { if (host(new URL(origin).hostname) !== host(h)) return; } catch { return; } }
    const dom = h && (await domainId(h));
    if (!dom) return;
    const v = Number(b.v) || 1;
    const v2 = v >= 2, v3 = v >= 3;
    const pv = count(b.pv, MAX_PV), im = count(b.im, MAX_IM), ss = v3 ? count(b.ss, 1) : 0;
    const rwIn = obj(b.rw);
    const rw = { r: count(rwIn.r, MAX_RW), v: count(rwIn.v, MAX_RW), g: count(rwIn.g, MAX_RW), c: count(rwIn.c, MAX_RW) };
    const hasRw = v3 && (rw.r || rw.v || rw.g || rw.c);
    if (!pv && !im && !ss && !hasRw) return;
    const a: Agg = { date: today(), dom, c: clean(b.c), ct: clean(b.ct), s: clean(b.s).toLowerCase(), pv, im, ss };
    // v1.1 só manda visitas com UTM (só macros não resolvidas: nada a atribuir); v1.2+ manda as orgânicas também
    if (!v2 && !a.c && !a.ct && !a.s) return;
    const cc = v2 ? countryOf(req.ip, req.headers['cf-ipcountry']) : '';
    const dev = typeof b.d === 'string' && DEVICES.has(b.d) ? b.d : '';
    if (v2 && b.u && typeof b.u === 'object' && !Array.isArray(b.u)) {
      const uf = obj(b.uf);
      let left = MAX_IM;
      for (const [path, n] of Object.entries(b.u as Record<string, unknown>).slice(0, MAX_UNITS)) {
        const unit = unitPath(path), k2 = count(n, left);
        if (!unit || !k2) continue;
        left -= k2;
        const uk = [a.date, a.dom, a.c, a.ct, a.s, unit, cc, dev].join('\u0001');
        const ux = ubuf.get(uk);
        if (ux) ux.im += k2; else ubuf.set(uk, { date: a.date, dom: a.dom, c: a.c, ct: a.ct, s: a.s, unit, cc, dev, im: k2 });
        const format = v3 && typeof uf[path] === 'string' ? FORMATS[uf[path] as string] : undefined;
        if (format) {
          const fk = [dom, unit, format].join('\u0001');
          const fx = fbuf.get(fk);
          if (fx) fx.im += k2; else fbuf.set(fk, { dom, unit, format, im: k2 });
        }
      }
    }
    if (v3) {
      const fm = obj(b.fm);
      // impressões por formato limitadas ao total do envio (na ordem rewarded → out-of-page → display)
      let left = im;
      const imR = count(fm.r, left); left -= imR;
      const imO = count(fm.o, left); left -= imO;
      const imD = count(fm.d, left);
      const hk = { hour: hourNow(), dom, c: a.c, ct: a.ct, s: a.s, pt: pageType(b.pt), cc, dev };
      const key = Object.values(hk).join('\u0001');
      const x = hbuf.get(key);
      if (x) {
        x.ss += ss; x.pv += pv; x.im += im; x.imD += imD; x.imR += imR; x.imO += imO;
        x.rwR += rw.r; x.rwV += rw.v; x.rwG += rw.g; x.rwC += rw.c;
      } else hbuf.set(key, { ...hk, ss, pv, im, imD, imR, imO, rwR: rw.r, rwV: rw.v, rwG: rw.g, rwC: rw.c });
    }
    if (!pv && !im && !ss) return;
    const k = [a.date, a.dom, a.c, a.ct, a.s].join('\u0001');
    const x = buf.get(k);
    if (x) { x.pv += pv; x.im += im; x.ss += ss; } else buf.set(k, a);
  } catch { /* corpo inválido: ignora */ }
});
