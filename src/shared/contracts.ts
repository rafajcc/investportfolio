export interface SessionUser {
  id: string;
  email: string;
  displayName: string | null;
}

export interface SessionResponse {
  authenticated: true;
  user: SessionUser;
  expiresAt: string;
}

export interface LoginRequest {
  code?: string;
  backupCode?: string;
}

export interface BackupCodesResponse {
  codes: string[];
  generatedAt: string;
}

export interface LogoutResponse {
  ok: true;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  checks: {
    database: 'ok' | 'error';
  };
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}
