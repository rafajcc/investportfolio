import { SELF } from 'cloudflare:test';
import { expect } from 'vitest';
import { generateTotp } from '../../src/infrastructure/auth/totp';

export const REQUEST_ORIGIN = 'https://example.com';
export const TEST_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface ApiRequestInit extends RequestInit {
  /** Set to false to test requests that skip the browser CSRF headers. */
  csrf?: boolean;
}

export async function apiFetch(
  path: string,
  init: ApiRequestInit = {},
  requestOrigin = REQUEST_ORIGIN,
): Promise<Response> {
  const { csrf = true, ...requestInit } = init;
  const method = (requestInit.method ?? 'GET').toUpperCase();
  const headers = new Headers(requestInit.headers);

  if (csrf && !SAFE_METHODS.has(method)) {
    headers.set('Origin', requestOrigin);
    headers.set('X-Requested-With', 'fetch');
  }
  if (requestInit.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  return SELF.fetch(`${REQUEST_ORIGIN}${path}`, {
    ...requestInit,
    method,
    headers,
  });
}

export function getSessionCookie(response: Response): string {
  const setCookie = response.headers.get('set-cookie');
  expect(setCookie).toBeTruthy();
  expect(setCookie).toContain('__Host-pcc_session=');
  expect(setCookie).toContain('HttpOnly');
  expect(setCookie).toContain('Secure');
  expect(setCookie).toContain('SameSite=Lax');
  expect(setCookie).toContain('Path=/');
  return setCookie!.split(';', 1)[0]!;
}

export async function loginWithTotp(): Promise<string> {
  const code = generateTotp(TEST_TOTP_SECRET);
  const response = await apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
  expect(response.status).toBe(200);
  return getSessionCookie(response);
}

export function tamperSessionToken(cookie: string): string {
  const [name, token] = cookie.split('=', 2);
  const parts = token!.split('.');
  // Flip a character in the signed payload. Tampering the trailing base64url
  // character of the signature is unreliable because its low bits can decode
  // to the same HMAC bytes.
  const payload = parts[1]!;
  parts[1] = `${payload.startsWith('A') ? 'B' : 'A'}${payload.slice(1)}`;
  return `${name}=${parts.join('.')}`;
}
