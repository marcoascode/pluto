/**
 * 0.18.84 · Web push da Publeno enviado pelo Pluto (MCP create_push).
 *
 * A tag da Publeno pede a inscrição no push (soft prompt + permissão do navegador) e guarda os inscritos por domínio; o
 * create_push manda a notificação a eles. Não existe simulação: a chamada envia para pessoas reais. Por isso:
 *  - só SuperAdmin (a rota confere) e só domínios do Pluto ligados à Publeno;
 *  - o link precisa ser de um dos domínios escolhidos (a Publeno também recusa) e recebe as UTMs do push
 *    (utm_source=publeno_push, utm_medium=push, utm_campaign=push-<id>) quando não as tiver, para a receita da visita
 *    aparecer separada da mídia paga nos key-values;
 *  - o mesmo push (título + link) para os mesmos domínios nos últimos 10 minutos é recusado (clique duplo / reenvio);
 *  - cada envio fica em publeno_pushes (auditoria), com a resposta da Publeno ou o erro.
 */
import { one, q } from '../db.js';
import { HttpError } from '../lib/http.js';
import { PUBLENO_PUSH_SOURCE } from './metrics.js';
import { normHost } from './sync/common.js';
import { publenoWriteTool } from './sync/publenoMcp.js';

export interface PushInput {
  domainIds: string[]; title: string; body: string; link: string; icon: string;
  scheduleAt?: string | null; ttlSeconds?: number | null; utm?: boolean;
}

export interface PushRow {
  id: string; createdBy: string | null; domains: string[]; title: string; body: string; link: string; icon: string;
  ttlSeconds: number | null; scheduleAt: string | null; status: 'sending' | 'sent' | 'scheduled' | 'failed'; error: string | null; createdAt: string;
}

const sameHost = (a: string, b: string) => { const x = normHost(a), y = normHost(b); return x === y || x.endsWith(`.${y}`); };

/** Acrescenta as UTMs do push ao link (sem mexer nas que já existem). */
export function withPushUtm(link: string, pushId: string): string {
  const u = new URL(link);
  const set = (k: string, v: string) => { if (!u.searchParams.has(k)) u.searchParams.set(k, v); };
  set('utm_source', PUBLENO_PUSH_SOURCE); set('utm_medium', 'push'); set('utm_campaign', `push-${pushId}`);
  return u.toString();
}

/** Envia (ou agenda) o push na Publeno e registra. Erros de validação saem como HttpError 422/409. */
export async function sendPush(userId: string, b: PushInput): Promise<PushRow> {
  const ids = [...new Set(b.domainIds)];
  const doms = await q<{ id: string; hostname: string; pid: number }>(
    `SELECT id::text, hostname, publeno_domain_id::int AS pid FROM domains WHERE id = ANY($1::bigint[]) AND publeno_domain_id IS NOT NULL`, [ids]);
  if (doms.length !== ids.length) throw new HttpError(422, 'domain_not_linked', 'Há domínio escolhido que não está ligado à Publeno.');

  let link: URL;
  try { link = new URL(b.link); } catch { throw new HttpError(422, 'invalid_link', 'Link inválido.'); }
  if (link.protocol !== 'https:') throw new HttpError(422, 'invalid_link', 'O link precisa ser https.');
  if (!doms.some((d) => sameHost(link.hostname, d.hostname))) throw new HttpError(422, 'link_outside_domains', 'O link precisa ser de um dos domínios escolhidos.');

  if (b.scheduleAt) {
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(b.scheduleAt)) throw new HttpError(422, 'invalid_schedule', 'Agendamento no formato AAAA-MM-DD HH:MM.');
    const nowSp = new Date().toLocaleString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 16);
    if (b.scheduleAt <= nowSp) throw new HttpError(422, 'invalid_schedule', 'O agendamento precisa ser no futuro (horário de Brasília).');
  }

  const dup = await one(`SELECT 1 FROM publeno_pushes WHERE title = $1 AND domain_ids @> $2::bigint[] AND domain_ids <@ $2::bigint[]
                           AND status <> 'failed' AND created_at > now() - interval '10 minutes' AND split_part(link, '?', 1) = $3`,
    [b.title, ids, `${link.origin}${link.pathname}`]);
  if (dup) throw new HttpError(409, 'push_duplicate', 'Este push já foi enviado para esses domínios há menos de 10 minutos.');

  const row = await one<{ id: string }>(`INSERT INTO publeno_pushes (created_by, domain_ids, publeno_ids, title, body, link, icon, ttl_seconds, schedule_at, status)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'sending') RETURNING id::text`,
    [userId, ids, doms.map((d) => d.pid), b.title, b.body, b.link, b.icon, b.ttlSeconds ?? null, b.scheduleAt || null]);
  const id = row!.id;
  const finalLink = b.utm === false ? b.link : withPushUtm(b.link, id);
  try {
    const res = await publenoWriteTool('create_push', {
      domains: doms.map((d) => d.pid), title: b.title, body: b.body, link: finalLink, icon: b.icon,
      ...(b.scheduleAt ? { date_schedule: b.scheduleAt } : {}), ...(b.ttlSeconds != null ? { ttl_seconds: b.ttlSeconds } : {}),
    });
    await q(`UPDATE publeno_pushes SET status = $2, link = $3, response = $4::jsonb WHERE id = $1`,
      [id, b.scheduleAt ? 'scheduled' : 'sent', finalLink, JSON.stringify(res ?? null)]);
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    await q(`UPDATE publeno_pushes SET status = 'failed', link = $2, error = $3 WHERE id = $1`, [id, finalLink, msg]);
    throw new HttpError(502, 'publeno_push_failed', msg);
  }
  return (await listPushes(1, id))[0];
}

/** Histórico dos pushes (mais recentes primeiro). */
export async function listPushes(limit = 50, id?: string): Promise<PushRow[]> {
  return q<PushRow>(`
    SELECT p.id::text, u.name AS "createdBy",
           ARRAY(SELECT d.hostname FROM domains d WHERE d.id = ANY(p.domain_ids) ORDER BY d.hostname) AS domains,
           p.title, p.body, p.link, p.icon, p.ttl_seconds AS "ttlSeconds", p.schedule_at AS "scheduleAt", p.status, p.error, p.created_at AS "createdAt"
      FROM publeno_pushes p LEFT JOIN users u ON u.id = p.created_by
     ${id ? 'WHERE p.id = $2' : ''}
     ORDER BY p.created_at DESC LIMIT $1`, id ? [limit, id] : [limit]);
}
