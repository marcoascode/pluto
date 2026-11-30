/**
 * 0.18.22 · Edição Google Ads — Etapa 4: Registro de alterações (Admin e SuperAdmin; /admin já exige isso).
 *  GET /admin/gads-log?user=&kind=&account=&before=   ações feitas no Google Ads pelo dash, mais novas primeiro.
 *      Uma ação em lote (ex.: excluir 5 placements em 3 campanhas) volta como UM item com as linhas dentro.
 *  GET /admin/gads-log/filters                         usuários, contas e tipos para os seletores.
 *  GET /admin/security-log?user=&before=               2FA ativado/resetado, bloqueios, permissão de edição.
 * Admin: só as contas com campanhas nos domínios das Empresas em que é sócio (0.18.11) e os usuários que ele vê.
 * Somente leitura: o banco recusa editar ou apagar o registro.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { q } from '../../db.js';
import { parse } from '../../lib/http.js';
import { adminScope, adminVisibleUserIds } from '../../auth/scope.js';

export const gadsLogRouter = Router();

/** Tipo técnico → grupo do filtro "Tipo". */
export const KIND_GROUP: Record<string, 'target' | 'budget' | 'placement' | 'status'> = {
  target_cpa: 'target', target_roas: 'target', budget: 'budget',
  campaign_pause: 'status', campaign_enable: 'status', campaign_remove: 'status',
  placement_exclude: 'placement', placement_exclude_list: 'placement', placement_list_attach: 'placement', placement_list_create: 'placement',
  placement_target: 'placement', placement_unexclude: 'placement', placement_unexclude_list: 'placement', placement_untarget: 'placement',
};
const GROUP_KINDS = (g: string) => Object.entries(KIND_GROUP).filter(([, v]) => v === g).map(([k]) => k);

/** Contas que o Admin enxerga (null = todas, SuperAdmin). */
async function visibleAccounts(req: Request): Promise<string[] | null> {
  const sc = await adminScope(req);
  if (!sc) return null;
  return (await q<{ id: string }>(`SELECT DISTINCT account_id::text AS id FROM campaigns WHERE domain_id = ANY($1::bigint[])`, [sc.domainIds])).map((r) => r.id);
}

const PAGE = 50;
const id = z.string().regex(/^\d+$/);

gadsLogRouter.get('/gads-log/filters', async (req, res) => {
  const accs = await visibleAccounts(req);
  const users = await adminVisibleUserIds(req);
  const [u, a] = await Promise.all([
    q<{ id: string; name: string }>(`SELECT DISTINCT ON (g.user_id) g.user_id::text AS id, COALESCE(x.name, g.user_name) AS name
      FROM gads_changes g LEFT JOIN users x ON x.id = g.user_id WHERE g.user_id IS NOT NULL ORDER BY g.user_id`),
    q<{ id: string; name: string }>(`SELECT DISTINCT a.id::text, a.name FROM gads_changes g JOIN integration_accounts a ON a.id = g.account_id ORDER BY a.name`),
  ]);
  res.json({
    users: u.filter((x) => !users || users.has(x.id)).sort((x, y) => x.name.localeCompare(y.name)),
    accounts: a.filter((x) => !accs || accs.includes(x.id)),
    kinds: [{ id: 'target', label: 'CPA / ROAS desejado' }, { id: 'budget', label: 'Orçamento' }, { id: 'placement', label: 'Placements' }, { id: 'status', label: 'Pausar / ativar / excluir campanha' }],
  });
});

interface Row {
  id: string; batch: string; created_at: string; user_id: string | null; user_name: string; account_id: string | null; account_name: string | null; customer_id: string;
  campaign_ext: string | null; campaign_name: string | null; kind: string; before_value: { value?: number | null; status?: string } | null; after_value: { typed?: number; value?: number | null; groups?: number; placement?: string; status?: string | null } | null;
  change_pct: number | null; status: string; error: string | null; ip: string | null; placement: string | null; currency: string | null;
}

gadsLogRouter.get('/gads-log', async (req, res) => {
  const f = parse(z.object({
    user: id.optional(), account: id.optional(), kind: z.enum(['target', 'budget', 'placement', 'status']).optional(),
    before: z.string().datetime({ offset: true }).optional(),
  }), req.query);
  const accs = await visibleAccounts(req);
  const users = await adminVisibleUserIds(req);
  const where: string[] = [], params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('$?', `$${params.length}`)); };
  if (f.user) add('g.user_id = $?::bigint', f.user);
  if (f.account) add('g.account_id = $?::bigint', f.account);
  if (f.kind) add('g.kind = ANY($?::text[])', GROUP_KINDS(f.kind));
  if (accs) add('g.account_id = ANY($?::bigint[])', accs);
  // Admin: além das contas, só o que foi feito por usuários que ele enxerga (o próprio, os que cadastrou, os dos Squads dele)
  if (users) add('(g.user_id IS NULL OR g.user_id = ANY($?::bigint[]))', [...users]);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  // paginação por lote, pelo início de cada lote: um lote nunca fica dividido entre duas páginas
  let having = '';
  if (f.before) { params.push(f.before); having = `HAVING min(g.created_at) < $${params.length}::timestamptz`; }
  const batches = await q<{ batch: string; at: string }>(`
    SELECT COALESCE(g.batch_id::text, 'r' || g.id) AS batch, min(g.created_at) AS at FROM gads_changes g ${w}
     GROUP BY 1 ${having} ORDER BY 2 DESC LIMIT ${PAGE + 1}`, params);
  const startOf = new Map(batches.map((b) => [b.batch, new Date(b.at).toISOString()]));
  const more = batches.length > PAGE;
  const keys = batches.slice(0, PAGE).map((b) => b.batch);
  const rows = keys.length ? await q<Row>(`
    SELECT g.id::text, COALESCE(g.batch_id::text, 'r' || g.id) AS batch, g.created_at, g.user_id::text, COALESCE(x.name, g.user_name) AS user_name,
           g.account_id::text, a.name AS account_name, g.customer_id, g.campaign_ext, g.campaign_name, g.kind, g.before_value, g.after_value,
           g.change_pct::float, g.status, g.error, g.ip, a.currency,
           -- desfazer/remover: o placement vem da linha que criou o critério
           COALESCE(NULLIF(g.placement, ''), (SELECT p.placement FROM gads_changes p WHERE p.resource = g.resource AND p.id <> g.id AND NULLIF(p.placement, '') IS NOT NULL ORDER BY p.created_at DESC LIMIT 1)) AS placement
      FROM gads_changes g LEFT JOIN users x ON x.id = g.user_id LEFT JOIN integration_accounts a ON a.id = g.account_id
     WHERE COALESCE(g.batch_id::text, 'r' || g.id) = ANY($1::text[])
     ORDER BY g.created_at DESC, g.id`, [keys]) : [];
  const items = keys.map((k) => {
    const rs = rows.filter((r) => r.batch === k);
    const r0 = rs[0];
    const statuses = new Set(rs.map((r) => r.status));
    const status = statuses.size === 1 ? r0.status : statuses.has('error') && (statuses.has('ok') || statuses.has('partial')) ? 'partial' : r0.status;
    return {
      id: k, at: startOf.get(k)!, userId: r0.user_id, userName: r0.user_name, ip: r0.ip, kind: r0.kind, group: KIND_GROUP[r0.kind] ?? 'placement', status,
      accounts: [...new Set(rs.map((r) => r.account_name ?? r.customer_id))],
      currency: r0.currency,
      rows: rs.map((r) => ({
        kind: r.kind, status: r.status, error: r.error, campaignId: r.campaign_ext, campaignName: r.campaign_name, accountName: r.account_name ?? r.customer_id,
        placement: r.placement || null, before: r.before_value?.value ?? null, typed: r.after_value?.typed ?? null, after: r.after_value?.value ?? null,
        groups: r.after_value?.groups ?? null, pct: r.change_pct,
        statusBefore: r.before_value?.status ?? null, statusAfter: r.after_value?.status ?? null,
      })),
    };
  });
  res.json({ items, next: more && items.length ? items[items.length - 1].at : null });
});

gadsLogRouter.get('/security-log', async (req, res) => {
  const f = parse(z.object({ user: id.optional(), before: z.string().datetime({ offset: true }).optional() }), req.query);
  const users = await adminVisibleUserIds(req);
  const where: string[] = [], params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); where.push(sql.replace('$?', `$${params.length}`)); };
  if (f.user) add('e.user_id = $?::bigint', f.user);
  if (users) add('e.user_id = ANY($?::bigint[])', [...users]);
  if (f.before) add('e.created_at < $?::timestamptz', f.before);
  const rows = await q<{ id: string; created_at: string; event: string; user_name: string | null; actor_name: string | null; ip: string | null; detail: unknown }>(`
    SELECT e.id::text, e.created_at, e.event, u.name AS user_name, a.name AS actor_name, e.ip, e.detail
      FROM security_events e LEFT JOIN users u ON u.id = e.user_id LEFT JOIN users a ON a.id = e.actor_id
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY e.created_at DESC LIMIT ${PAGE + 1}`, params);
  const more = rows.length > PAGE;
  const items = rows.slice(0, PAGE).map((r) => ({ id: r.id, at: new Date(r.created_at).toISOString(), event: r.event, userName: r.user_name, actorName: r.actor_name, ip: r.ip, detail: r.detail }));
  res.json({ items, next: more && items.length ? items[items.length - 1].at : null });
});
