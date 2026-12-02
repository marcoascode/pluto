/**
 * 0.18.31 · Agência Autônoma — chave da API do Claude por site e despesas de API.
 *
 * Cada site da Agência usa uma chave própria (criada na Claude Console: a API da Anthropic não cria chaves).
 * Com a Admin API key da organização (ANTHROPIC_ADMIN_KEY, só leitura aqui):
 *  - o teste "Claude" acha o ID da chave do site (apikey_…) comparando a dica parcial da chave (partial_key_hint);
 *  - o job agency.costs lê o custo por dia × chave × modelo (Usage and Cost Analytics API) e grava em arb_api_costs.
 * O custo da Anthropic chega com algumas horas de atraso; o mês corrente vai sendo completado a cada execução.
 */
import Anthropic from '@anthropic-ai/sdk';
import { config } from '../config.js';
import { one, q, tx } from '../db.js';
import { decrypt } from '../lib/crypto.js';
import type { JobResult } from './sync/index.js';

const errText = (e: unknown) => (e instanceof Anthropic.APIError ? `${e.status ?? ''} ${e.message}`.trim() : e instanceof Error ? e.message : String(e));

let admin: Anthropic | null = null;
/** Cliente da Admin API (null sem ANTHROPIC_ADMIN_KEY). */
export function adminClient(): Anthropic | null {
  if (!config.anthropic.adminKey) return null;
  return (admin ??= new Anthropic({ apiKey: config.anthropic.adminKey, timeout: 60_000, maxRetries: 2 }));
}

/** Cliente do Claude com a chave do site (para os agentes da Agência: o custo cai na chave do site). */
export function siteClaude(site: { anthropic_api_key_enc: Buffer | null }): Anthropic {
  if (!site.anthropic_api_key_enc) throw new Error('O site não tem chave da API do Claude cadastrada.');
  return new Anthropic({ apiKey: decrypt(site.anthropic_api_key_enc), timeout: config.anthropic.timeoutMs, maxRetries: 2 });
}

/** "sk-ant-api03-AbC...xYz9" → a chave bate se começa e termina como a dica. */
export function hintMatches(hint: string | null, secret: string): boolean {
  if (!hint) return false;
  const parts = hint.split(/\.{3,}|…/);
  if (parts.length !== 2) return false;
  const [head, tail] = parts;
  return head.length >= 6 && tail.length >= 2 && secret.startsWith(head) && secret.endsWith(tail);
}

export interface ClaudeKeyCheck {
  ok: boolean; message: string;
  key?: { id: string; name: string; workspaceId: string | null };
}

/**
 * Teste da chave do site: (1) a API aceita a chave (lista de modelos, sem custo); (2) com a Admin API, acha o ID da chave
 * na organização. Recusa a chave principal do Pluto e chave já usada por outro site (o custo não daria para separar).
 */
export async function checkClaudeKey(siteId: string, enc: Buffer | null): Promise<ClaudeKeyCheck> {
  if (!enc) return { ok: false, message: 'Informe a chave da API do Claude exclusiva deste site.' };
  const secret = decrypt(enc);
  if (config.anthropic.apiKey && secret === config.anthropic.apiKey) {
    return { ok: false, message: 'Esta é a chave principal do Pluto (ANTHROPIC_API_KEY). Crie uma chave só para este site, para o custo dele ficar separado.' };
  }
  try {
    const c = new Anthropic({ apiKey: secret, timeout: 20_000, maxRetries: 1 });
    await c.models.list({ limit: 1 });
  } catch (e) {
    return { ok: false, message: `A API do Claude recusou a chave: ${errText(e)}` };
  }
  const a = adminClient();
  if (!a) return { ok: false, message: 'Chave aceita pela API do Claude, mas o servidor não tem ANTHROPIC_ADMIN_KEY: sem ela o custo do site não pode ser lido.' };
  const found: { id: string; name: string; workspaceId: string | null }[] = [];
  try {
    for await (const k of a.beta.organization.apiKeys.list({ status: 'active', limit: 100 })) {
      if (hintMatches(k.partial_key_hint, secret)) found.push({ id: k.id, name: k.name, workspaceId: k.scope.type === 'workspace' ? k.scope.workspace_id : null });
    }
  } catch (e) {
    return { ok: false, message: `Chave aceita, mas a Admin API recusou a consulta das chaves: ${errText(e)}. Confira a ANTHROPIC_ADMIN_KEY.` };
  }
  if (found.length !== 1) {
    return { ok: false, message: found.length
      ? 'Chave aceita, mas mais de uma chave ativa da organização tem o mesmo início e fim. Crie uma chave nova para este site.'
      : 'Chave aceita, mas ela não aparece entre as chaves ativas da organização da ANTHROPIC_ADMIN_KEY. Crie a chave na mesma organização da Admin key.' };
  }
  const key = found[0];
  const dup = await one<{ hostname: string }>(`SELECT d.hostname FROM arb_sites s JOIN domains d ON d.id = s.domain_id WHERE s.anthropic_api_key_id = $1 AND s.id <> $2`, [key.id, siteId]);
  if (dup) return { ok: false, message: `A chave "${key.name}" já é usada por ${dup.hostname}. Cada site precisa de uma chave própria para o custo ficar separado.` };
  return { ok: true, message: `Chave "${key.name}" aceita (${key.id}). O custo deste site é lido por ela.`, key };
}

/* ---------------- job agency.costs ---------------- */
const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** Janela padrão: do 1º dia do mês anterior (UTC) até agora. O relatório aceita no máximo 31 dias por consulta. */
function chunks(from: Date, to: Date): [Date, Date][] {
  const out: [Date, Date][] = [];
  for (let s = from; s < to; ) {
    const e = new Date(Math.min(s.getTime() + 31 * DAY, to.getTime()));
    out.push([s, e]);
    s = e;
  }
  return out;
}

export async function runAgencyCosts(): Promise<JobResult> {
  const a = adminClient();
  if (!a) return { status: 'skipped', message: 'ANTHROPIC_ADMIN_KEY não configurada no servidor' };
  const sites = await q<{ id: string; key_id: string }>(`SELECT id::text, anthropic_api_key_id AS key_id FROM arb_sites WHERE anthropic_api_key_id IS NOT NULL`);
  if (!sites.length) return { status: 'skipped', message: 'nenhum site da Agência com chave do Claude testada' };
  const siteOf = new Map(sites.map((s) => [s.key_id, s.id]));

  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
  // fim exclusivo: início do próximo dia UTC (o relatório cobre horas inteiras; o dia de hoje vem parcial)
  const to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  type Row = { date: string; keyId: string; model: string; amount: number; list: number; requests: number | null };
  const rows = new Map<string, Row>();
  let refreshed: string | null = null;
  for (const [s, e] of chunks(from, to)) {
    let page = await a.beta.organization.analytics.cost.list({
      starting_at: s.toISOString(), ending_at: e.toISOString(), time_bucket_width: '1d',
      group_by: ['api_key_id', 'model'], api_key_ids: [...siteOf.keys()], limit: 1000,
    });
    for (;;) {
      for (const it of page.data) {
        const keyId = it.group.api_key_id;
        if (!keyId || !siteOf.has(keyId)) continue;
        const date = it.starting_at.slice(0, 10), model = it.group.model ?? '';
        const k = `${date}|${keyId}|${model}`;
        const r = rows.get(k) ?? { date, keyId, model, amount: 0, list: 0, requests: null };
        r.amount += Number(it.cost.amount) / 100;        // centavos (string decimal) → USD
        r.list += Number(it.cost.list_amount) / 100;
        if (it.cost.requests != null) r.requests = (r.requests ?? 0) + it.cost.requests;
        rows.set(k, r);
      }
      if (page.data_refreshed_at && (!refreshed || page.data_refreshed_at > refreshed)) refreshed = page.data_refreshed_at;
      if (!page.hasNextPage()) break;
      page = await page.getNextPage();
    }
  }

  await tx(async (c) => {
    await q(`DELETE FROM arb_api_costs WHERE provider = 'anthropic' AND date >= $1::date AND date < $2::date`, [isoDay(from), isoDay(to)], c);
    for (const r of rows.values()) {
      await q(`INSERT INTO arb_api_costs (provider, date, key_id, site_id, model, amount_usd, list_amount_usd, requests) VALUES ('anthropic', $1, $2, $3, $4, $5, $6, $7)`,
        [r.date, r.keyId, siteOf.get(r.keyId), r.model, r.amount, r.list, r.requests], c);
    }
  });
  const total = [...rows.values()].reduce((t, r) => t + r.amount, 0);
  return { status: 'success', message: `${sites.length} site(s) · ${rows.size} linhas · US$ ${total.toFixed(2)} de ${isoDay(from)} a hoje${refreshed ? ` · dados da Anthropic até ${refreshed.slice(0, 16).replace('T', ' ')} UTC` : ''}` };
}
