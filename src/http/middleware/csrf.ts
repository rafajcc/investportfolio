import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';
import { apiError } from '../lib/errors';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Same-origin CSRF protection for the JSON API:
 * - the Origin must match the request URL;
 * - browser requests must carry X-Requested-With: fetch;
 * - Sec-Fetch-Site, when present, must be same-origin.
 *
 * SameSite=Lax on the session cookie remains the first line of defence.
 */
export const csrfMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) {
    await next();
    return;
  }

  const expectedOrigin = new URL(c.req.url).origin;
  const origin = c.req.header('Origin');
  if (!origin || origin !== expectedOrigin) {
    return apiError(c, 403, 'INVALID_ORIGIN', 'Request origin is not allowed.');
  }

  if (c.req.header('X-Requested-With') !== 'fetch') {
    return apiError(
      c,
      403,
      'MISSING_REQUESTED_WITH',
      'Requests must include X-Requested-With: fetch.',
    );
  }

  const fetchSite = c.req.header('Sec-Fetch-Site');
  if (fetchSite && fetchSite !== 'same-origin') {
    return apiError(c, 403, 'CROSS_SITE_REQUEST', 'Cross-site requests are not allowed.');
  }

  await next();
};
