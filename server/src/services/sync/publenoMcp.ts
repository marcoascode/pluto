/**
 * 0.18.35 · Cliente mínimo do servidor MCP da Publeno (https://publeno.com/api/mcp, HTTP "streamable").
 *
 * O MCP aceita o mesmo token da API (Integrações → Publeno) no header Authorization: Bearer. Leitura: Journey 360 (funil
 * do rewarded/quiz por página) e blocos de anúncio do domínio (list_ad_blocks). 0.18.77: a única ferramenta que grava
 * liberada para o servidor é upsert_ad_block (blocos rewarded das LPs, services/publenoRewarded.ts), sempre por
 * publenoWriteTool; as demais que gravam (regras de preço, Publeno Ads, apagar bloco) não são chamadas. 0.18.84: create_push
 * (web push para os inscritos dos sites) também é liberada, só por services/publenoPush.ts.
 *
 * Fluxo JSON-RPC: initialize → notifications/initialized → tools/call. A resposta pode vir como JSON ou como SSE
 * ("data: {...}"); as duas formas são aceitas.
 */
import { config } from '../../config.js';
import { fetchPublenoDomains, publenoToken } from './publeno.js';
import { normHost } from './common.js';
import { SyncError } from './http.js';

const url = () => `${config.api.publeno}/api/mcp`;
const READ_ONLY = new Set(['journey_domains', 'journey_overview', 'journey_articles', 'journey_article', 'list_domains', 'list_ad_blocks', 'get_ab_test', 'list_ab_tests']);
/** 0.18.77 · ferramentas que gravam liberadas para o servidor (chamadas só por publenoWriteTool, com dry_run=false). */
const WRITE = new Set(['upsert_ad_block', 'set_ab_test_status', 'apply_ab_test_winner']);
/** 0.18.79 · grava só um rascunho de teste A/B (nada muda no site até o start): não tem dry_run.
 *  0.18.84 · create_push também não tem dry_run: ENVIA de verdade (quem chama já confirmou com o SuperAdmin). */
const WRITE_NO_DRY_RUN = new Set(['create_ab_test', 'create_push']);

function parseBody(text: string): any {
  const t = text.trim();
  if (t.startsWith('{')) return JSON.parse(t);
  // SSE: pega a última mensagem "data:" que for JSON-RPC
  const datas = t.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean);
  for (let i = datas.length - 1; i >= 0; i--) { try { const j = JSON.parse(datas[i]); if (j && (j.result !== undefined || j.error)) return j; } catch { /* próxima */ } }
  throw new SyncError('api', 'Publeno (MCP): resposta em formato inesperado.');
}

async function rpc(token: string, body: unknown, session?: string): Promise<{ json: any; session?: string }> {
  const r = await fetch(url(), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      ...(session ? { 'Mcp-Session-Id': session } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  });
  const text = await r.text();
  if (r.status === 401) throw new SyncError('token', 'A Publeno recusou o token no MCP (401). Gere um novo em Publeno → API e cole em Integrações → Publeno.', 401);
  if (!r.ok) throw new SyncError('api', `Publeno (MCP): HTTP ${r.status}`, r.status, text.slice(0, 300));
  return { json: text ? parseBody(text) : {}, session: r.headers.get('mcp-session-id') ?? session };
}

/** Chama uma ferramenta de leitura do MCP da Publeno e devolve o conteúdo estruturado. */
export async function publenoTool<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  if (!READ_ONLY.has(name)) throw new Error(`Ferramenta da Publeno não liberada para o servidor: ${name}`);
  return callTool<T>(name, args);
}

/**
 * 0.18.77 · Chama uma ferramenta que GRAVA na Publeno (muda o que os visitantes veem). As ferramentas de escrita da
 * Publeno simulam por padrão (dry_run=true); aqui o dry_run=false vai explícito, porque quem chama já decidiu gravar.
 */
export async function publenoWriteTool<T = unknown>(name: string, args: Record<string, unknown>): Promise<T> {
  if (WRITE_NO_DRY_RUN.has(name)) return callTool<T>(name, args);
  if (!WRITE.has(name)) throw new Error(`Ferramenta de escrita da Publeno não liberada para o servidor: ${name}`);
  return callTool<T>(name, { ...args, dry_run: false });
}

async function callTool<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const token = await publenoToken();
  const init = await rpc(token, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pluto', version: '1' } } });
  if (init.json?.error) throw new SyncError('api', `Publeno (MCP): ${init.json.error.message ?? 'falha ao iniciar'}`);
  await rpc(token, { jsonrpc: '2.0', method: 'notifications/initialized' }, init.session).catch(() => undefined);
  const { json } = await rpc(token, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } }, init.session);
  if (json?.error) throw new SyncError('api', `Publeno (MCP ${name}): ${json.error.message ?? 'erro'}`);
  const res = json?.result ?? {};
  const text = Array.isArray(res.content) ? res.content.find((c: any) => c?.type === 'text')?.text : undefined;
  if (res.isError) throw new SyncError('api', `Publeno (MCP ${name}): ${String(text ?? 'erro').slice(0, 300)}`);
  if (res.structuredContent !== undefined) return res.structuredContent as T;
  try { return JSON.parse(text ?? 'null') as T; } catch { throw new SyncError('api', `Publeno (MCP ${name}): resposta sem JSON.`); }
}

export interface JourneyArticle {
  id_domain_article: number; path: string; title: string | null; visitors: number; page_views: number; pages_per_session: number | null;
  impressions_per_pv: number | null; rewarded_completion_pct: number | null; avg_scroll_pct: number | null; revenue: number | null; alerts: unknown[];
}

/** Journey 360 por página (no máximo 500, as mais visitadas primeiro). Dados dos últimos 90 dias. */
export async function journeyArticles(idDomain: number, start: string, end: string): Promise<{ articles: JourneyArticle[]; truncated: boolean }> {
  const r = await publenoTool<{ articles?: JourneyArticle[]; truncated?: boolean }>('journey_articles', { id_domain: idDomain, start, end, limit: 500 });
  return { articles: Array.isArray(r?.articles) ? r.articles : [], truncated: !!r?.truncated };
}

/** id do domínio na Publeno: o ligado pela integração ou, se faltar, o de mesmo hostname na lista da Publeno (null se não há). */
export async function publenoDomainId(site: { hostname: string; publeno_domain_id: string | null }): Promise<number | null> {
  if (site.publeno_domain_id) return Number(site.publeno_domain_id);
  const list = await fetchPublenoDomains(await publenoToken());
  const found = list.find((d) => d.host === normHost(site.hostname));
  return found && /^\d+$/.test(found.id) ? Number(found.id) : null;
}
