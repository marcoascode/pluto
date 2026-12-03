/**
 * 0.18.37 · Agência Autônoma — registro de cada chamada de API dos agentes (tabela arb_api_calls).
 *
 * O custo faturado vem do relatório da Anthropic (job agency.costs, por dia × chave × modelo). Aqui fica o detalhe de
 * cada chamada: quando, qual site, qual agente, qual tarefa, tokens e uma despesa ESTIMADA pela tabela abaixo.
 * Falha ao gravar o registro nunca derruba a tarefa do agente (só vai para o log).
 */
import type Anthropic from '@anthropic-ai/sdk';
import { q } from '../db.js';

/** US$ por milhão de tokens. cacheRead/cacheWrite ausentes: 0,1× e 1,25× do input. Atualize quando a Anthropic mudar os preços. */
interface Price { input: number; output: number; cacheRead?: number; cacheWrite?: number }
const CLAUDE_PRICES: [prefix: string, p: Price][] = [
  ['claude-fable-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-fable-5-1', { input: 10, output: 50 }],
  ['claude-fable-5', { input: 10, output: 50 }],
  ['claude-opus-5-5', { input: 4, output: 20, cacheRead: 0.2 }],
  ['claude-opus-5', { input: 5, output: 25 }],
  ['claude-opus-4', { input: 5, output: 25 }],
  ['claude-sonnet-5-5', { input: 2, output: 10, cacheRead: 0.1 }],
  ['claude-sonnet-5', { input: 2, output: 10 }],
  ['claude-sonnet-4', { input: 3, output: 15 }],
  ['claude-haiku-5-5', { input: 0.1, output: 0.5 }],
  ['claude-haiku-4', { input: 1, output: 5 }],
];

export interface CallUsage { inputTokens: number; outputTokens: number; cacheReadTokens?: number; cacheWriteTokens?: number }

/** Despesa estimada em US$ (null se o modelo não está na tabela). */
export function estimateClaudeCost(model: string, u: CallUsage): number | null {
  const p = CLAUDE_PRICES.find(([prefix]) => model.startsWith(prefix))?.[1];
  if (!p) return null;
  const cr = p.cacheRead ?? p.input * 0.1, cw = p.cacheWrite ?? p.input * 1.25;
  return (u.inputTokens * p.input + u.outputTokens * p.output + (u.cacheReadTokens ?? 0) * cr + (u.cacheWriteTokens ?? 0) * cw) / 1_000_000;
}

export interface ApiCallEntry { siteId: string | null; agent: string; task: string; userId?: string | null }

/** Grava uma chamada ao Claude (Messages API) a partir da resposta. */
export async function logClaudeCall(e: ApiCallEntry, msg: Pick<Anthropic.Message, 'model' | 'usage'>): Promise<void> {
  const u: CallUsage = {
    inputTokens: msg.usage.input_tokens ?? 0,
    outputTokens: msg.usage.output_tokens ?? 0,
    cacheReadTokens: msg.usage.cache_read_input_tokens ?? 0,
    cacheWriteTokens: msg.usage.cache_creation_input_tokens ?? 0,
  };
  try {
    await q(`INSERT INTO arb_api_calls (site_id, agent, task, provider, api, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, est_cost_usd, user_id)
             VALUES ($1, $2, $3, 'anthropic', 'Claude · Messages API', $4, $5, $6, $7, $8, $9, $10)`,
      [e.siteId, e.agent.slice(0, 120), e.task.slice(0, 300), msg.model, u.inputTokens, u.outputTokens, u.cacheReadTokens, u.cacheWriteTokens,
        estimateClaudeCost(msg.model, u) ?? 0, e.userId ?? null]);
  } catch (err) {
    console.error('[api-call-log]', (err as Error).message);
  }
}
