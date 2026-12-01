import type { RequestHandler } from 'express';

/**
 * 0.18.27 · A Agência Autônoma só existe para quem o SuperAdmin autorizou.
 * Tira o campo canUseAgency de todo usuário que sai nas respostas JSON (login, /auth/me, lista e edição de usuários),
 * exceto para o SuperAdmin (que atribui a permissão) e para o próprio usuário autorizado (que precisa do menu).
 * Assim um Admin, Gerente ou Gestor sem a permissão não descobre o módulo nem quem o usa.
 */
type Viewer = { id: string; role: string } | undefined;

function strip(u: unknown, viewer: Viewer): unknown {
  if (!u || typeof u !== 'object' || Array.isArray(u) || !('canUseAgency' in u)) return u;
  const o = u as { id?: string; canUseAgency?: boolean };
  if (viewer?.role === 'superadmin') return u;
  // sem viewer = resposta de login (o usuário devolvido é quem acabou de entrar)
  if (o.canUseAgency === true && (!viewer || o.id === viewer.id)) return u;
  const { canUseAgency: _hidden, ...rest } = o;
  return rest;
}

export function hideAgencyFlag(body: unknown, viewer: Viewer): unknown {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const b = body as Record<string, unknown>;
  if ('canUseAgency' in b) return strip(b, viewer);
  let out = b;
  if (b.user && typeof b.user === 'object') out = { ...out, user: strip(b.user, viewer) };
  if (Array.isArray(b.users)) out = { ...out, users: b.users.map((x) => strip(x, viewer)) };
  return out;
}

/** Middleware: aplica hideAgencyFlag em todo res.json (o req.user é lido na hora da resposta, depois do requireAuth). */
export const hideAgencyMiddleware: RequestHandler = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body?: unknown) => json(hideAgencyFlag(body, req.user ? { id: req.user.id, role: req.user.role } : undefined));
  next();
};
