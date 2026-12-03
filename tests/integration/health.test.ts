import { describe, expect, it } from 'vitest';
import { apiFetch } from '../helpers/api';

describe('GET /api/health', () => {
  it('reports the service and database as healthy', async () => {
    const response = await apiFetch('/api/health');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');

    const body = (await response.json()) as {
      status: string;
      service: string;
      checks: { database: string };
    };

    expect(body.status).toBe('ok');
    expect(body.service).toBe('portfolio-control-center');
    expect(body.checks.database).toBe('ok');
  });

  it('sets API security headers', async () => {
    const response = await apiFetch('/api/health');

    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    expect(response.headers.get('Cross-Origin-Opener-Policy')).toBe('same-origin');
    expect(response.headers.get('Cross-Origin-Resource-Policy')).toBe('same-origin');
    expect(response.headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
    expect(response.headers.get('Content-Security-Policy')).toContain("default-src 'none'");
  });
});
