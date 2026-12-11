import type { RequestHandler } from 'express';

const OVERRIDABLE_METHODS = new Set(['PUT', 'PATCH', 'DELETE']);

/**
 * X-HTTP-Method-Override support. Some shared hosts (LiteSpeed/ModSecurity)
 * 403 PUT/DELETE/PATCH at the web-server layer before the request reaches
 * Node. Clients send POST + `X-HTTP-Method-Override: DELETE` (or ?_method=)
 * and Express routes it as the real method — no per-endpoint aliases needed.
 * Only POST may be overridden, and only to PUT/PATCH/DELETE.
 */
export const methodOverrideMiddleware: RequestHandler = (req, _res, next) => {
  if (req.method !== 'POST') return next();
  const header = req.get('X-HTTP-Method-Override');
  const query = typeof req.query._method === 'string' ? req.query._method : undefined;
  const override = (header ?? query)?.toUpperCase();
  if (override && OVERRIDABLE_METHODS.has(override)) {
    req.method = override;
  }
  next();
};
