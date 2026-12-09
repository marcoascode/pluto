/**
 * 0.18.31 · API da Publeno (https://publeno.com/api/client, token Bearer gerado no painel da Publeno → API).
 *
 * A Publeno já soma, por dia × domínio × país, a receita e o delivery do Ad Manager e os key-values utm_campaign /
 * utm_content que o site manda ao GPT (custom=key_values), sem os limites de relatório de Key-values / EKV / dimensão
 * personalizada que obrigam o Pluto a estimar parte da receita por campanha (services/tracker.ts e trackerShare.ts).
 * Ela também entrega as métricas de audiência medidas pela tag dela (session), que o Pluto não tinha.
 *
 * Relatórios por janela (no máximo 30 dias por chamada; janelas maiores são fatiadas):
 *   base     date × idDomain × domain × country                → total do balde (dia × domínio × país) e sessões
 *   kv       o mesmo + custom=key_values                      → receita/sessões por utm_campaign × utm_content
 *   article  o mesmo + article                                → divide cada linha entre as páginas do balde (tela URLs)
 *
 * Dono da receita (domains.revenue_source / revenue_from, ver revenueOwner em common.ts):
 *   - domínio × dia da Publeno: grava receita, delivery, campanha e sessões (origem 'publeno') e apaga, na mesma
 *     transação, as linhas do Ad Manager ('gam') desses dias — o worker do Ad Manager também deixa de gravá-los;
 *   - domínio × dia do Ad Manager: grava SÓ as sessões (por campanha quando a Publeno informar), sem receita, para a
 *     receita continuar vindo do Ad Manager e o RPS passar a ter denominador.
 * Receita gravada BRUTA em USD (o revShare do domínio é aplicado na consulta, como no Ad Manager). Se a Publeno devolver
 * em BRL (Integrações → Publeno → moeda), converte pela cotação do dia.
 * Linhas com campanha levam unattributed_reason nulo; o que sobra do total sem key-value vai como "sem campanha".
 */
import { config } from '../../config.js';
import { one, q } from '../../db.js';
import { decrypt } from '../../lib/crypto.js';
import { addDays } from '../../lib/dates.js';
import { domainResolver, emptyFact, normHost, replaceFacts, revenueOwner, urlCache, type DomainRow, type Fact } from './common.js';
import { attribute, attributeContent, attributionIndex, EMPTY, normSource, urlPath } from './gam.js';
import { PUBLENO_PUSH_CAMPAIGN, PUBLENO_PUSH_SOURCE, retentionChannel } from '../metrics.js';
import { requestJson, SyncError } from './http.js';
import type { JobResult } from './index.js';

/* ---------------- conexão ---------------- */
export async function publenoSettings(): Promise<{ currency: 'USD' | 'BRL' }> {
  const r = await one<{ value: { currency?: string } }>(`SELECT value FROM app_settings WHERE key = 'publeno'`);
  return { currency: r?.value?.currency === 'BRL' ? 'BRL' : 'USD' };
}
export async function publenoToken(): Promise<string> {
  const r = await one<{ t: Buffer | null }>(`SELECT access_token_enc AS t FROM integration_connections WHERE provider = 'publeno'`);
  if (!r?.t) throw new SyncError('not_connected', 'Publeno não conectada: cole o token da API em Integrações → Publeno.');
  try { return decrypt(r.t); } catch { throw new SyncError('token', 'Token da Publeno ilegível (chave de criptografia trocada?). Cole o token de novo.'); }
}

const base = () => config.api.publeno;
async function get<T>(token: string, path: string, params: Record<string, string> = {}): Promise<T> {
  const qs = new URLSearchParams(params).toString();
  try {
    return await requestJson<T>(`${base()}/api/client/${path}${qs ? `?${qs}` : ''}`, { headers: { Authorization: `Bearer ${token}` }, timeoutMs: 120_000 });
  } catch (e) {
    const se = e instanceof SyncError ? e : null;
    if (se?.http === 401) throw new SyncError('token', 'A Publeno recusou o token (401). Gere um novo em Publeno → API e cole em Integrações → Publeno.', 401, se.body);
    throw new SyncError(se?.code ?? 'api', `Publeno (${path}): ${(e as Error).message}`, se?.http, se?.body);
  }
}
const rowsOf = (j: unknown): Rec[] => {
  const x = j as { data?: unknown } | unknown[];
  const arr = Array.isArray(x) ? x : Array.isArray((x as { data?: unknown })?.data) ? (x as { data: unknown[] }).data : [];
  return arr.filter((r): r is Rec => !!r && typeof r === 'object' && !Array.isArray(r));
};

export interface PubDomain { id: string; host: string }
export async function fetchPublenoDomains(token: string): Promise<PubDomain[]> {
  return rowsOf(await get(token, 'domain')).map((r) => {
    const f = flat(r);
    return { id: String(f.get('id') ?? f.get('iddomain') ?? ''), host: normHost(String(f.get('domain') ?? f.get('url') ?? '').replace(/^https?:\/\//i, '').split('/')[0]) };
  }).filter((d) => d.id && d.host);
}

/** Relatório cru (usado também pelo "Testar conexão" da tela). */
export async function fetchPublenoReport(token: string, p: { from: string; to: string; dimensions: string[]; metrics: string[]; custom?: string }): Promise<Rec[]> {
  return rowsOf(await get(token, 'report', {
    date_start: p.from, date_end: p.to, dimensions: p.dimensions.join(','), metrics: p.metrics.join(','), ...(p.custom ? { custom: p.custom } : {}),
  }));
}

/**
 * Liga os domínios da Publeno aos do Pluto pelo hostname (domínio exato ou pai cadastrado, sem criar domínio novo).
 * Grava domains.publeno_domain_id. Devolve os ligados (id da Publeno → domínio do Pluto) e os que não têm par.
 */
export async function linkPublenoDomains(list: PubDomain[]) {
  const dom = await domainResolver();
  const linked = new Map<string, DomainRow>();
  const unmatched: string[] = [];
  for (const d of list) {
    const row = dom.byHost(d.host) as DomainRow | null;
    if (!row || row.pending) { unmatched.push(d.host); continue; }
    linked.set(d.id, row);
    await q('UPDATE domains SET publeno_domain_id = $2 WHERE id = $1 AND publeno_domain_id IS DISTINCT FROM $2::bigint', [row.id, /^\d+$/.test(d.id) ? d.id : null]);
  }
  return { linked, unmatched, byHost: dom.byHost };
}

/* ---------------- leitura tolerante das linhas ---------------- */
type Rec = Record<string, unknown>;
/** Nomes de campo sem "_" e em minúsculas (revenue, responses_served = responsesserved…), incluindo objetos aninhados
 *  (ex.: {"key_values": {"utm_campaign": …}}). A documentação da Publeno não mostra todos os nomes da resposta. */
function flat(r: Rec, out = new Map<string, unknown>()): Map<string, unknown> {
  for (const [k, v] of Object.entries(r)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) { flat(v as Rec, out); continue; }
    const nk = k.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!out.has(nk)) out.set(nk, v);
  }
  return out;
}
const pick = (f: Map<string, unknown>, ...names: string[]) => { for (const n of names) { const v = f.get(n); if (v !== undefined && v !== null && v !== '') return v; } return undefined; };
/** "1234.5", "1.234,50", "1,234.50", 12 → número */
export function pnum(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v !== 'string') return 0;
  let s = v.replace(/[^\d.,-]/g, '');
  const c = s.lastIndexOf(','), d = s.lastIndexOf('.');
  if (c > d) s = s.replace(/\./g, '').replace(',', '.'); else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}
/** "2026-02-08", "2026-02-08T00:00:00Z", "08/02/2026", 20260208 → "2026-02-08" */
export function pdate(v: unknown): string | null {
  const s = String(v ?? '').trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
/** País: ISO-2 ou o nome (inglês ou português) → ISO-2. Desconhecido = ZZ. */
const COUNTRY_BY_NAME = (() => {
  const m = new Map<string, string>();
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (const lang of ['en', 'pt-BR', 'es']) {
    let dn: Intl.DisplayNames;
    try { dn = new Intl.DisplayNames([lang], { type: 'region' }); } catch { continue; }
    for (const a of A) for (const b of A) {
      const code = a + b;
      try { const n = dn.of(code); if (n && n !== code) m.set(fold(n), code); } catch { /* código inexistente */ }
    }
  }
  return m;
})();
function fold(s: string) { return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, ''); }
export function pcountry(v: unknown): string {
  const s = String(v ?? '').trim();
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return COUNTRY_BY_NAME.get(fold(s)) ?? 'ZZ';
}
/** Valor de "article": caminho, URL completa ou slug → caminho com "/" no começo ('' = sem página). */
export function particle(v: unknown): string {
  const s = String(v ?? '').trim();
  if (!s || EMPTY.test(s) || /[{}]/.test(s)) return '';
  if (s.startsWith('/')) return s.split(/[?#]/)[0];
  if (/^https?:\/\//i.test(s) || /^[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(s)) return urlPath(s);
  return '/' + s.split(/[?#]/)[0].replace(/^\/+/, '');
}

/* ---------------- métricas ---------------- */
const METRICS = ['revenue', 'impressions', 'clicks', 'responses_served', 'eligible_ad_requests', 'activeViewViewableImpressions', 'session'];
type V = { revenueUsd: number; impressions: number; adRequests: number; responsesServed: number; adClicks: number; viewable: number; sessions: number };
const ZERO: V = { revenueUsd: 0, impressions: 0, adRequests: 0, responsesServed: 0, adClicks: 0, viewable: 0, sessions: 0 };
const KEYS = Object.keys(ZERO) as (keyof V)[];
const add = (a: V, b: V) => { for (const k of KEYS) a[k] += b[k]; };
const tiny = (v: V) => v.revenueUsd < 0.0000005 && v.impressions < 0.0005 && v.adRequests < 0.0005 && v.sessions < 0.0005;

/** Câmbio para a receita: valor na moeda da Publeno → USD pela cotação do dia (ou a anterior mais próxima, até 10 dias). */
async function toUsdFn(cur: 'USD' | 'BRL', from: string, to: string) {
  if (cur === 'USD') return (v: number) => v;
  const rows = await q<{ date: string; r: number }>(`SELECT date::text, rate_per_usd AS r FROM currency_rates WHERE currency = $1 AND date BETWEEN ($2::date - 10) AND $3::date`, [cur, from, to]);
  const by = new Map(rows.map((x) => [x.date, Number(x.r)]));
  return (v: number, day: string) => {
    for (let d = day, i = 0; i < 11; d = addDays(d, -1), i++) { const r = by.get(d); if (r) return v / r; }
    throw new SyncError('fx_missing', `Sem cotação USD/${cur} perto de ${day} para converter a receita da Publeno. Rode a atualização de câmbio.`);
  };
}

/** Janela em blocos de até 30 dias (limite da API). */
export function chunks(from: string, to: string, size = 30): { from: string; to: string }[] {
  const out: { from: string; to: string }[] = [];
  for (let a = from; a <= to; a = addDays(a, size)) { const b = addDays(a, size - 1); out.push({ from: a, to: b < to ? b : to }); }
  return out;
}

/* ---------------- worker ---------------- */
/**
 * only: ids (do Pluto) dos domínios a sincronizar (ex.: domínio que acabou de passar para a Publeno, com revenue_from no
 * passado). Sem only, todos os domínios ligados à Publeno.
 */
export async function runPubleno(w: { from: string; to: string }, isFinal = false, only?: string[]): Promise<JobResult> {
  let token: string;
  try { token = await publenoToken(); } catch (e) {
    if (e instanceof SyncError && e.code === 'not_connected') return { status: 'skipped', message: e.message };
    throw e;
  }
  const settings = await publenoSettings();
  try {
    const res = await syncWindow(token, settings.currency, w, isFinal, only);
    await q(`UPDATE integration_connections SET status = $1 WHERE provider = 'publeno'`, [res.warn ? 'warn' : 'ok']);
    return { status: res.skipped ? 'skipped' : 'success', message: res.message.slice(0, 500) };
  } catch (e) {
    await q(`UPDATE integration_connections SET status = $1 WHERE provider = 'publeno'`, [e instanceof SyncError && e.code === 'token' ? 'token' : 'error']).catch(() => {});
    throw e;
  }
}

async function syncWindow(token: string, currency: 'USD' | 'BRL', w: { from: string; to: string }, isFinal: boolean, only?: string[]) {
  const { linked, unmatched, byHost } = await linkPublenoDomains(await fetchPublenoDomains(token));
  const targets = new Map([...linked].filter(([, d]) => !only || only.includes(d.id)));
  if (!targets.size) {
    return { skipped: true, warn: false, message: linked.size ? 'nenhum domínio a sincronizar' : `nenhum domínio da Publeno cadastrado no Pluto${unmatched.length ? ` (sem par: ${unmatched.slice(0, 5).join(', ')})` : ''}` };
  }
  const targetIds = new Set([...targets.values()].map((d) => d.id));
  const domOf = (f: Map<string, unknown>): DomainRow | null => {
    const id = pick(f, 'iddomain', 'domainid');
    const byId = id != null ? targets.get(String(id)) : undefined;
    if (byId) return byId;
    const h = pick(f, 'domain', 'hostname');
    const d = h ? (byHost(String(h).replace(/^https?:\/\//i, '').split('/')[0]) as DomainRow | null) : null;
    return d && targetIds.has(d.id) ? d : null;
  };
  const toUsd = await toUsdFn(currency, w.from, w.to);
  const idx = await attributionIndex();
  const url = urlCache();
  const read = (r: Rec) => {
    const f = flat(r);
    const day = pdate(pick(f, 'date', 'day', 'data'));
    const d = domOf(f);
    if (!day || !d || day < w.from || day > w.to) return null;
    const v: V = {
      revenueUsd: toUsd(pnum(pick(f, 'revenue', 'receita')), day), impressions: pnum(pick(f, 'impressions')),
      adRequests: pnum(pick(f, 'eligibleadrequests', 'adrequests')), responsesServed: pnum(pick(f, 'responsesserved')),
      adClicks: pnum(pick(f, 'clicks', 'adclicks')), viewable: pnum(pick(f, 'activeviewviewableimpressions', 'viewableimpressions')),
      sessions: pnum(pick(f, 'session', 'sessions')),
    };
    const cc = pcountry(pick(f, 'country', 'countrycode', 'pais'));
    return { f, day, d, v, bucket: `${day}|${d.id}|${cc}`, cc };
  };

  const dims = ['date', 'idDomain', 'domain', 'country'];
  const tot = new Map<string, { day: string; d: DomainRow; cc: string; v: V }>();
  const kv = new Map<string, { bucket: string; c: string; ct: string; s: string; v: V }>();
  const pages = new Map<string, Map<string, V>>();
  const warns: string[] = [];
  let kvRows = 0, kvHasSessions = false;
  const needsPages = [...targets.values()].some((d) => d.revenueSource === 'publeno');
  for (const ch of chunks(w.from, w.to)) {
    for (const r of await fetchPublenoReport(token, { ...ch, dimensions: dims, metrics: METRICS })) {
      const x = read(r); if (!x) continue;
      const t = tot.get(x.bucket) ?? { day: x.day, d: x.d, cc: x.cc, v: { ...ZERO } };
      add(t.v, x.v); tot.set(x.bucket, t);
    }
    for (const r of await fetchPublenoReport(token, { ...ch, dimensions: dims, metrics: METRICS, custom: 'key_values' })) {
      const x = read(r); if (!x) continue;
      kvRows++;
      if (pick(x.f, 'session', 'sessions') !== undefined) kvHasSessions = true;
      const c = String(pick(x.f, 'utmcampaign', 'campaign') ?? '').trim(), ct = String(pick(x.f, 'utmcontent', 'content') ?? '').trim();
      const s = String(pick(x.f, 'utmsource') ?? '').trim();   // 0.18.85: se a Publeno passar a mandar utm_source
      const k = `${x.bucket}\u0001${c}\u0001${ct}\u0001${s}`;
      const e = kv.get(k) ?? { bucket: x.bucket, c, ct, s, v: { ...ZERO } };
      add(e.v, x.v); kv.set(k, e);
      // balde só no relatório de key-values (o total veio vazio): o total passa a ser a soma dos key-values
      if (!tot.has(x.bucket)) tot.set(x.bucket, { day: x.day, d: x.d, cc: x.cc, v: { ...ZERO } });
    }
    if (needsPages) {
      try {
        for (const r of await fetchPublenoReport(token, { ...ch, dimensions: [...dims, 'article'], metrics: METRICS })) {
          const x = read(r); if (!x || revenueOwner(x.d, x.day) !== 'publeno') continue;
          const path = particle(pick(x.f, 'article', 'url', 'path'));
          if (!path) continue;
          const m = pages.get(x.bucket) ?? new Map<string, V>();
          const pv = m.get(path) ?? { ...ZERO }; add(pv, x.v); m.set(path, pv); pages.set(x.bucket, m);
        }
      } catch (e) {
        if (e instanceof SyncError && e.code === 'token') throw e;
        warns.push(`páginas (article) indisponíveis neste sync: ${(e as Error).message.slice(0, 140)}`);
      }
    }
  }
  // buckets que só existiam no relatório de key-values: total = soma dos key-values
  const kvBy = new Map<string, { c: string; ct: string; s: string; v: V }[]>();
  for (const e of kv.values()) kvBy.set(e.bucket, [...(kvBy.get(e.bucket) ?? []), e]);
  for (const [b, t] of tot) if (KEYS.every((k) => !t.v[k])) for (const e of kvBy.get(b) ?? []) add(t.v, e.v);

  type Pre = { b: string; day: string; d: DomainRow; cc: string; v: V; platform: Fact['platform']; campaignId: string | null; adGroupId: string | null; adId: string | null; reason: string | null; utmSource?: string | null };
  const pre: Pre[] = [];
  const stats = new Map<string, { host: string; rev: number; attr: number }>();
  let sessions = 0, pushRev = 0;
  for (const [b, t] of tot) {
    const own = revenueOwner(t.d, t.day);
    const list = kvBy.get(b) ?? [];
    const sum = { ...ZERO }; for (const e of list) add(sum, e.v);
    // key-values somando mais que o total (arredondamento da Publeno): reduz na mesma proporção
    const scale = Object.fromEntries(KEYS.map((k) => [k, sum[k] > t.v[k] && t.v[k] > 0 ? t.v[k] / sum[k] : 1])) as Record<keyof V, number>;
    const left = { ...t.v };
    for (const e of list) {
      const v = { ...ZERO };
      for (const k of KEYS) { v[k] = Math.min(e.v[k] * scale[k], left[k]); left[k] = Math.max(0, left[k] - v[k]); }
      let platform: Fact['platform'] = 'none', campaignId: string | null = null, adGroupId: string | null = null, adId: string | null = null, reason: string | null = null;
      const noC = !e.c || EMPTY.test(e.c), noCt = !e.ct || EMPTY.test(e.ct);
      // 0.18.85 · retenção: push enviado pelo Pluto (utm_campaign=push-<id>) ou utm_source de retenção sem campanha
      const src = normSource(e.s);
      const ret = PUBLENO_PUSH_CAMPAIGN.test(e.c) ? (src && retentionChannel(src) ? src : PUBLENO_PUSH_SOURCE) : noC && src && retentionChannel(src) ? src : null;
      if (ret) {
        pre.push({ b, day: t.day, d: t.d, cc: t.cc, v, platform: 'none', campaignId: null, adGroupId: null, adId: null, reason: 'missing_campaign_id', utmSource: ret });
        if (retentionChannel(ret) === 'push') pushRev += v.revenueUsd;
        continue;
      }
      if (noC && noCt) reason = 'missing_campaign_id';
      else if (/[{}]/.test(e.c) || /[{}]/.test(e.ct)) reason = 'invalid_utm';
      else {
        const a = !noC ? attribute(idx, e.c, noCt ? '' : e.ct, '') : attributeContent(idx, e.ct);
        if ('reason' in a) reason = a.reason; else ({ platform, campaignId, adGroupId, adId } = a);
      }
      pre.push({ b, day: t.day, d: t.d, cc: t.cc, v, platform, campaignId, adGroupId, adId, reason });
    }
    pre.push({ b, day: t.day, d: t.d, cc: t.cc, v: left, platform: 'none', campaignId: null, adGroupId: null, adId: null, reason: 'missing_campaign_id' });
    sessions += t.v.sessions;
    if (own === 'publeno') {
      const s = stats.get(t.d.id) ?? { host: t.d.hostname, rev: 0, attr: 0 };
      s.rev += t.v.revenueUsd; stats.set(t.d.id, s);
    }
  }

  const facts: Fact[] = [];
  for (const p of pre) {
    const own = revenueOwner(p.d, p.day);
    // dia do Ad Manager: só as sessões (a receita continua do relatório do Ad Manager)
    const v = own === 'publeno' ? p.v : { ...ZERO, sessions: p.v.sessions };
    if (tiny(v)) continue;
    if (own === 'publeno' && p.campaignId) stats.get(p.d.id)!.attr += v.revenueUsd;
    const base = { date: p.day, domainId: p.d.id, platform: p.platform, campaignId: p.campaignId, adGroupId: p.adGroupId, adId: p.adId, country: p.cc, reason: p.reason, utmSource: p.utmSource ?? null };
    const pg = own === 'publeno' ? pages.get(p.b) : undefined;
    const t = tot.get(p.b)!.v;
    if (!pg?.size) { facts.push(emptyFact({ ...base, ...v })); continue; }
    // divide a linha entre as páginas do balde pela participação de cada página (as 100 maiores; o resto fica sem URL)
    const top = [...pg].sort((a, z) => z[1].revenueUsd - a[1].revenueUsd).slice(0, 100);
    const rest = { ...v };
    for (const [path, pv] of top) {
      const part = { ...ZERO };
      for (const k of KEYS) {
        const den = Math.max(t[k], top.reduce((a, [, x]) => a + x[k], 0));
        part[k] = den > 0 ? v[k] * (pv[k] / den) : 0;
        rest[k] = Math.max(0, rest[k] - part[k]);
      }
      if (!tiny(part)) facts.push(emptyFact({ ...base, urlId: await url(p.d.id, path), ...part }));
    }
    if (!tiny(rest)) facts.push(emptyFact({ ...base, ...rest }));
  }

  // dias que passaram a ser da Publeno: apaga as linhas do Ad Manager desses domínio × dias na mesma transação
  const parts = [...targets.values()].filter((d) => d.revenueSource === 'publeno').map((d) => ({ domainId: d.id, from: d.revenueFrom && d.revenueFrom > w.from ? d.revenueFrom : w.from, to: w.to }));
  const n = await replaceFacts('publeno', w.from, w.to, { domains: [...targetIds] }, facts, isFinal, { source: 'gam', parts });

  const usd = (x: number) => `US$ ${x.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const owned = [...stats.values()].sort((a, z) => z.rev - a.rev);
  const totRev = owned.reduce((a, s) => a + s.rev, 0), totAttr = owned.reduce((a, s) => a + s.attr, 0);
  if (!kvRows && owned.length) warns.push('o relatório com key-values veio vazio: confira se os sites mandam utm_campaign/utm_content ao GPT');
  if (unmatched.length) warns.push(`${unmatched.length} domínio(s) da Publeno sem cadastro no Pluto: ${unmatched.slice(0, 5).join(', ')}${unmatched.length > 5 ? '…' : ''}`);
  const message = [
    `${targets.size} domínio(s) · ${n} linhas`,
    owned.length ? `receita pela Publeno ${usd(totRev)}, ${totRev > 0 ? Math.round((totAttr / totRev) * 100) : 0}% com campanha (${owned.slice(0, 4).map((s) => `${s.host} ${s.rev > 0 ? Math.round((s.attr / s.rev) * 100) : 0}%`).join(', ')})` : 'receita: todos os domínios ainda pelo Ad Manager (só sessões)',
    `${Math.round(sessions).toLocaleString('pt-BR')} sessões${kvRows && !kvHasSessions ? ' (sem divisão por campanha)' : ''}`,
    ...(pushRev > 0.005 ? [`push ${usd(pushRev)}`] : []),
    ...warns,
  ].join(' · ');
  return { skipped: false, warn: warns.length > 0, message };
}
