import { Hono } from 'hono';
import type { AppEnv } from './types';
import { apiError } from './lib/errors';
import { requestIdMiddleware } from './middleware/request-id';
import { securityHeadersMiddleware } from './middleware/security-headers';
import { csrfMiddleware } from './middleware/csrf';
import { healthRoutes } from './routes/health';
import { authRoutes } from './routes/auth';
import { financeRoutes } from './routes/finance';
import { AuthConfigurationError } from '../infrastructure/auth/auth-service';
import { DomainError } from '../domain/errors';

export const app = new Hono<AppEnv>();

app.use('*', requestIdMiddleware);
app.use('*', securityHeadersMiddleware);
app.use('/api/*', csrfMiddleware);

app.route('/api/health', healthRoutes);
app.route('/api/auth', authRoutes);
app.route('/api', financeRoutes);

app.notFound((c) => {
  const pathname = new URL(c.req.url).pathname;
  if (pathname.startsWith('/api/')) {
    return apiError(c, 404, 'NOT_FOUND', 'Route not found.');
  }

  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }

  return c.text('Not found', 404);
});

function domainStatus(code: DomainError['code']): 400 | 404 | 409 | 422 {
  switch (code) {
    case 'NOT_FOUND':
      return 404;
    case 'CONFLICT':
      return 409;
    case 'INSUFFICIENT_LOTS':
    case 'LIMIT_EXCEEDED':
      return 422;
    default:
      return 400;
  }
}

app.onError((error, c) => {
  if (error instanceof DomainError) {
    return apiError(c, domainStatus(error.code), error.code, error.message);
  }

  const isConfigurationError = error instanceof AuthConfigurationError;
  const status = isConfigurationError ? 503 : 500;
  const code = isConfigurationError ? 'AUTH_NOT_CONFIGURED' : 'INTERNAL_ERROR';
  const message = isConfigurationError
    ? 'Authentication is not configured.'
    : 'Unexpected server error.';

  console.error(
    JSON.stringify({
      level: 'error',
      requestId: c.get('requestId'),
      code,
      name: error.name,
      message: error.message,
      stack: c.env.APP_ENV === 'production' ? undefined : error.stack,
    }),
  );

  return apiError(c, status, code, message);
});
