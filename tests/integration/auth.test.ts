import { describe, expect, it } from 'vitest';
import { generateTotp } from '../../src/infrastructure/auth/totp';
import {
  apiFetch,
  getSessionCookie,
  loginWithTotp,
  REQUEST_ORIGIN,
  tamperSessionToken,
  TEST_TOTP_SECRET,
} from '../helpers/api';

describe('Auth API', () => {
  it('rejects protected endpoints without a session', async () => {
    const response = await apiFetch('/api/auth/session');
    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects mutating requests without a same-origin Origin header', async () => {
    const response = await apiFetch('/api/auth/login', {
      method: 'POST',
      csrf: false,
      headers: { 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ code: '123456' }),
    });

    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('INVALID_ORIGIN');
  });

  it('rejects mutating requests without X-Requested-With', async () => {
    const response = await apiFetch('/api/auth/login', {
      method: 'POST',
      csrf: false,
      headers: { Origin: REQUEST_ORIGIN },
      body: JSON.stringify({ code: '123456' }),
    });

    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('MISSING_REQUESTED_WITH');
  });

  it('rejects cross-site requests identified by Sec-Fetch-Site', async () => {
    const response = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify({ code: '123456' }),
    });

    expect(response.status).toBe(403);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('CROSS_SITE_REQUEST');
  });

  it('rejects invalid TOTP codes', async () => {
    const response = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ code: '000000' }),
    });

    expect(response.status).toBe(401);
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('signs in with a valid TOTP code and creates a session', async () => {
    const code = generateTotp(TEST_TOTP_SECRET);
    const loginResponse = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });

    expect(loginResponse.status).toBe(200);
    const cookie = getSessionCookie(loginResponse);
    const loginBody = (await loginResponse.json()) as {
      authenticated: boolean;
      user: { email: string };
    };
    expect(loginBody.authenticated).toBe(true);
    expect(loginBody.user.email).toBe('owner@example.com');

    const sessionResponse = await apiFetch('/api/auth/session', {
      headers: { Cookie: cookie },
    });
    expect(sessionResponse.status).toBe(200);

    const logoutResponse = await apiFetch('/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(logoutResponse.status).toBe(200);
    expect(logoutResponse.headers.get('set-cookie')).toContain('Max-Age=0');
  });

  it('rejects a tampered session cookie and clears it', async () => {
    const cookie = await loginWithTotp();
    const response = await apiFetch('/api/auth/session', {
      headers: { Cookie: tamperSessionToken(cookie) },
    });

    expect(response.status).toBe(401);
    expect(response.headers.get('set-cookie')).toContain('Max-Age=0');
    const body = (await response.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHENTICATED');
  });

  it('revokes every session when signing out everywhere', async () => {
    const cookie = await loginWithTotp();

    const revokeResponse = await apiFetch('/api/auth/logout-all', {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(revokeResponse.status).toBe(200);

    const staleSession = await apiFetch('/api/auth/session', {
      headers: { Cookie: cookie },
    });
    expect(staleSession.status).toBe(401);
  });

  it('issues backup codes once and consumes each code only once', async () => {
    const cookie = await loginWithTotp();

    const issueResponse = await apiFetch('/api/auth/backup-codes', {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(issueResponse.status).toBe(200);
    const issueBody = (await issueResponse.json()) as {
      codes: string[];
      generatedAt: string;
    };
    expect(issueBody.codes).toHaveLength(10);
    expect(issueBody.generatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/u);

    const secondIssue = await apiFetch('/api/auth/backup-codes', {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(secondIssue.status).toBe(409);

    const logoutResponse = await apiFetch('/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(logoutResponse.status).toBe(200);

    const backupCode = issueBody.codes[0]!;
    const firstUse = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ backupCode }),
    });
    expect(firstUse.status).toBe(200);

    const secondUse = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ backupCode }),
    });
    expect(secondUse.status).toBe(401);
  });

  it('rate limits repeated failures for the same IP address', async () => {
    const headers = { 'CF-Connecting-IP': '203.0.113.10' };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: '000000' }),
      });
      expect(response.status).toBe(401);
    }

    const blocked = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers,
      body: JSON.stringify({ code: generateTotp(TEST_TOTP_SECRET) }),
    });

    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('Retry-After')).toMatch(/^\d+$/u);
    const body = (await blocked.json()) as { error: { code: string } };
    expect(body.error.code).toBe('RATE_LIMITED');
  });
});
