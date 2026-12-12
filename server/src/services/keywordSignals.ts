/**
 * 0.18.95 · Sinais extras da Pesquisa de palavras-chave, além do Keyword Planner (lance de topo × buscas):
 *  - histórico: ROI das LPs do Pluto já testadas no mesmo nicho (todos os sites), ponderado pelo gasto, para as palavras-
 *    chave parecidas. É o dado mais confiável: mede o que de fato deu lucro com tráfego do Facebook;
 *  - Meta: o público do interesse da Meta mais parecido com a palavra-chave (busca de interesses da API de anúncios).
 *    É uma medida de quanta gente no Facebook se interessa pelo tema; não é a segmentação da campanha (na categoria
 *    especial Emprego a segmentação por interesse nem é permitida), e o número da Meta é mundial, não do país.
 * Nota final = lance × log10(buscas + 10) × fator do histórico × fator da Meta. Sem dado, o fator é 1 (neutro).
 */
import { q } from '../db.js';
import { addDays, today } from '../lib/dates.js';
import { decrypt } from '../lib/crypto.js';
import { lpTestNumbers } from './lpTests.js';
import { graphGet } from './metaGraph.js';

export interface KeywordSignalParams { useHistory?: boolean; facebookAudience?: boolean; minFbAudience?: number }

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(['the', 'and', 'for', 'how', 'what', 'with', 'your', 'you', 'are', 'near', 'que', 'como', 'para', 'con', 'los', 'las', 'del', 'una', 'uno', 'por', 'sin',
  'de', 'en', 'el', 'la', 'to', 'of', 'in', 'a', 'do', 'da', 'dos', 'das', 'em', 'um', 'guide', 'guia', '2025', '2026', '2027']);
const tokens = (s: string) => new Set(norm(s).split(' ').filter((w) => w.length > 2 && !STOP.has(w)).map((w) => (w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w)));
/** Parecença entre duas palavras-chave: palavras em comum sobre o tamanho da menor (0 a 1). */
export function similarity(a: string, b: string): number {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  // mesma palavra, ou uma começa com a outra (4+ letras: "tech" × "technician")
  const hit = (w: string) => B.has(w) || (w.length >= 4 && [...B].some((x) => x.length >= 4 && (x.startsWith(w) || w.startsWith(x))));
  let n = 0;
  for (const w of A) if (hit(w)) n++;
  return n / Math.min(A.size, B.size);
}

export interface LpHistory { keyword: string; title: string; roiPct: number; spendBrl: number; revenueBrl: number; sameSite: boolean }

/** LPs testadas do nicho (todos os sites da Agência), com gasto: resultado final ou, em teste, os números até ontem. */
export async function lpHistory(site: { id: string; niche: string }, limit = 60): Promise<LpHistory[]> {
  const rows = await q<{ id: string; keyword: string; title: string; status: string; result: { spendBrl?: number; revenueBrl?: number; roiPct?: number | null } | null;
    started_on: string | null; domain_id: string; site_id: string }>(`
    SELECT t.id::text, t.keyword, t.title, t.status, t.result, t.started_on::text, s.domain_id::text, t.site_id::text
      FROM arb_lp_tests t JOIN arb_sites s ON s.id = t.site_id
     WHERE s.niche = $1 AND t.status <> 'cancelled' AND t.started_on IS NOT NULL
     ORDER BY t.started_on DESC LIMIT $2`, [site.niche, limit]);
  const out: LpHistory[] = [];
  const yesterday = addDays(today(), -1);
  for (const r of rows) {
    let n = r.result;
    if (!n && r.status === 'testing') n = await lpTestNumbers(r.domain_id, r.id, r.started_on!, yesterday).catch(() => null);
    const spend = Number(n?.spendBrl ?? 0);
    if (!n || spend <= 0) continue;
    const revenue = Number(n.revenueBrl ?? 0);
    out.push({ keyword: r.keyword, title: r.title, spendBrl: spend, revenueBrl: revenue, roiPct: n.roiPct ?? ((revenue - spend) / spend) * 100, sameSite: r.site_id === site.id });
  }
  return out;
}

export interface HistorySignal { roiPct: number | null; spendBrl: number; lps: number; factor: number }
/** ROI ponderado das LPs parecidas (parecença ≥ 0,5). Fator: 1 + confiança × (1 + ROI/100 − 1), entre 0,25 e 2; confiança cheia com R$ 150 de gasto. */
export function historySignal(keyword: string, hist: LpHistory[]): HistorySignal {
  const like = hist.filter((h) => similarity(keyword, h.keyword) >= 0.5);
  const spend = like.reduce((s, h) => s + h.spendBrl, 0);
  if (!like.length || spend <= 0) return { roiPct: null, spendBrl: 0, lps: 0, factor: 1 };
  const revenue = like.reduce((s, h) => s + h.revenueBrl, 0);
  const roi = ((revenue - spend) / spend) * 100;
  const conf = Math.min(1, spend / 150);
  const raw = Math.min(2, Math.max(0.25, 1 + roi / 100));
  return { roiPct: Math.round(roi * 10) / 10, spendBrl: Math.round(spend * 100) / 100, lps: like.length, factor: 1 + conf * (raw - 1) };
}

export interface MetaSignal { interest: string | null; audience: number | null; factor: number; error?: string }
const LOCALE: Record<string, string> = { en: 'en_US', es: 'es_LA', pt: 'pt_BR' };

/**
 * Público do interesse da Meta mais parecido com a palavra-chave. Fator: log10(público) / 7, entre 0,5 e 1,25 (10 milhões
 * ≈ 1); sem interesse parecido, 0,6; erro na API, 1 (neutro).
 */
export async function metaSignal(token: string, keyword: string, lang: string): Promise<MetaSignal> {
  try {
    const r = await graphGet<{ data?: { name?: string; audience_size_lower_bound?: number; audience_size_upper_bound?: number }[] }>(
      token, 'search', { type: 'adinterest', q: keyword, limit: '5', locale: LOCALE[lang] ?? 'en_US' });
    const best = (r.data ?? [])
      .map((x) => ({ name: String(x.name ?? ''), audience: Number(x.audience_size_upper_bound ?? x.audience_size_lower_bound ?? 0) }))
      .filter((x) => x.name && x.audience > 0 && similarity(keyword, x.name) >= 0.5)
      .sort((a, b) => b.audience - a.audience)[0];
    if (!best) return { interest: null, audience: null, factor: 0.6 };
    return { interest: best.name, audience: best.audience, factor: Math.min(1.25, Math.max(0.5, Math.log10(best.audience) / 7)) };
  } catch (e) {
    return { interest: null, audience: null, factor: 1, error: (e as Error).message };
  }
}

/** Token da Meta do site (o mesmo do Gestor de mídia), ou null. */
export const metaToken = (site: { meta_token_enc: Buffer | null }) => {
  try { return site.meta_token_enc ? decrypt(site.meta_token_enc) : null; } catch { return null; }
};

/** Executa fn em cada item com no máximo `n` chamadas ao mesmo tempo. */
export async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}
