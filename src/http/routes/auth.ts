import { Hono } from 'hono';
import { setCookie } from 'hono/cookie';
import type { AppEnv } from '../types';
import type {
  BackupCodesResponse,
  LogoutResponse,
  SessionResponse,
  SessionUser,
} from '../../shared/contracts';
import { apiError } from '../lib/errors';
import { clearSessionCookie, requireSession } from '../middleware/auth';
import { loginSchema } from '../dto/auth';
import {
  AuthConfigurationError,
  issueBackupCodes,
  login,
  revokeAllSessions,
} from '../../infrastructure/auth/auth-service';
import { getSessionTtlSeconds, SESSION_COOKIE_NAME } from '../../infrastructure/auth/session';
import type { UserRow } from '../../infrastructure/db/schema';

export const authRoutes = new Hono<AppEnv>();

function toSessionUser(user: UserRow): SessionUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
  };
}

authRoutes.post('/login', async (c) => {
  const body: unknown = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(
      c,
      400,
      'VALIDATION_ERROR',
      parsed.error.issues[0]?.message ?? 'Invalid request.',
    );
  }

  try {
    const outcome = await login(c.env, parsed.data, {
      ipAddress: c.req.header('CF-Connecting-IP') ?? 'unknown',
    });

    if (!outcome.ok) {
      if (outcome.reason === 'rate_limited') {
        c.header('Retry-After', String(outcome.retryAfterSeconds));
        return apiError(
          c,
          429,
          'RATE_LIMITED',
          'Too many authentication attempts. Try again later.',
        );
      }
      return apiError(c, 401, 'INVALID_CREDENTIALS', 'Invalid authentication code.');
    }

    setCookie(c, SESSION_COOKIE_NAME, outcome.token, {
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
      path: '/',
      maxAge: getSessionTtlSeconds(c.env),
    });

    const response: SessionResponse = {
      authenticated: true,
      user: toSessionUser(outcome.user),
      expiresAt: outcome.expiresAt,
    };
    return c.json(response);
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
});

authRoutes.post('/logout', (c) => {
  clearSessionCookie(c);
  const response: LogoutResponse = { ok: true };
  return c.json(response);
});

authRoutes.get('/session', requireSession, (c) => {
  const session = c.get('session');
  const response: SessionResponse = {
    authenticated: true,
    user: toSessionUser(c.get('user')),
    expiresAt: new Date(session.exp * 1000).toISOString(),
  };
  return c.json(response);
});

/**
 * Revokes every existing session by incrementing users.session_version, then
 * clears the current browser cookie.
 */
authRoutes.post('/logout-all', requireSession, async (c) => {
  await revokeAllSessions(c.env, c.get('user').id);
  clearSessionCookie(c);
  const response: LogoutResponse = { ok: true };
  return c.json(response);
});

/**
 * Issues the ten recovery codes exactly once. The plaintext is returned only in
 * this response; D1 stores SHA-256 hashes.
 */
authRoutes.post('/backup-codes', requireSession, async (c) => {
  const outcome = await issueBackupCodes(c.env, c.get('user').id);
  if (!outcome.ok) {
    return apiError(
      c,
      409,
      'BACKUP_CODES_ALREADY_ISSUED',
      'Backup codes have already been issued for this account.',
    );
  }

  const response: BackupCodesResponse = {
    codes: outcome.codes,
    generatedAt: outcome.generatedAt,
  };
  return c.json(response);
});
