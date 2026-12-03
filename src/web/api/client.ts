import type {
  ApiErrorBody,
  BackupCodesResponse,
  HealthResponse,
  LogoutResponse,
  SessionResponse,
} from '../../shared/contracts';

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; code?: string };

async function request<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  headers.set('X-Requested-With', 'fetch');
  if (init.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Could not reach the server. Check your connection and try again.',
    };
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (response.ok) {
    return { ok: true, status: response.status, data: body as T };
  }

  const errorBody = body as ApiErrorBody | null;
  return {
    ok: false,
    status: response.status,
    error: errorBody?.error?.message ?? `Request failed (${response.status}).`,
    code: errorBody?.error?.code,
  };
}

export const api = {
  session: () => request<SessionResponse>('/api/auth/session'),

  loginWithTotp: (code: string) =>
    request<SessionResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  loginWithBackupCode: (backupCode: string) =>
    request<SessionResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ backupCode }),
    }),

  logout: () =>
    request<LogoutResponse>('/api/auth/logout', {
      method: 'POST',
    }),

  logoutAll: () =>
    request<LogoutResponse>('/api/auth/logout-all', {
      method: 'POST',
    }),

  generateBackupCodes: () =>
    request<BackupCodesResponse>('/api/auth/backup-codes', {
      method: 'POST',
    }),

  health: () => request<HealthResponse>('/api/health'),
};
