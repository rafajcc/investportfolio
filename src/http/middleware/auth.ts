import { getCookie, setCookie } from 'hono/cookie';
import type { MiddlewareHandler } from 'hono';
import type { AppEnv } from '../types';
import { apiError } from '../lib/errors';
import {
  authenticateSession,
  AuthConfigurationError,
} from '../../infrastructure/auth/auth-service';
import { SESSION_COOKIE_NAME } from '../../infrastructure/auth/session';

export function clearSessionCookie(c: Parameters<MiddlewareHandler<AppEnv>>[0]): void {
  setCookie(c, SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: 0,
  });
}

export const requireSession: MiddlewareHandler<AppEnv> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE_NAME);
  if (!token) {
    return apiError(c, 401, 'UNAUTHENTICATED', 'Authentication required.');
  }

  try {
    const session = await authenticateSession(c.env, token);
    if (!session) {
      clearSessionCookie(c);
      return apiError(c, 401, 'UNAUTHENTICATED', 'Authentication required.');
    }

    c.set('user', session.user);
    c.set('session', session.payload);
  } catch (error) {
    if (error instanceof AuthConfigurationError) {
      console.error(
        JSON.stringify({
          level: 'error',
          requestId: c.get('requestId'),
          code: 'AUTH_NOT_CONFIGURED',
          message: error.message,
        }),
      );
      return apiError(c, 503, 'AUTH_NOT_CONFIGURED', 'Authentication is not configured.');
    }
    throw error;
  }

  await next();
};
