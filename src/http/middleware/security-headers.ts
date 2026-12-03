import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';

const API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'";

export const securityHeadersMiddleware: MiddlewareHandler<AppEnv> = async (c, next) => {
  const url = new URL(c.req.url);

  c.header('X-Content-Type-Options', 'nosniff');
  c.header('Referrer-Policy', 'no-referrer');
  c.header('X-Frame-Options', 'DENY');
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  c.header('Cross-Origin-Opener-Policy', 'same-origin');
  c.header('Cross-Origin-Resource-Policy', 'same-origin');

  if (url.protocol === 'https:') {
    c.header('Strict-Transport-Security', 'max-age=31536000');
  }

  if (url.pathname.startsWith('/api/')) {
    c.header('Cache-Control', 'no-store');
    c.header('Pragma', 'no-cache');
    c.header('Content-Security-Policy', API_CSP);
  }

  await next();
};
