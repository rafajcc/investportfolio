import { Hono } from 'hono';
import type { AppEnv } from '../types';
import type { HealthResponse } from '../../shared/contracts';

export const healthRoutes = new Hono<AppEnv>();

healthRoutes.get('/', async (c) => {
  let databaseOk = true;
  try {
    await c.env.DB.prepare('SELECT 1 AS ok').first();
  } catch {
    databaseOk = false;
  }

  const response: HealthResponse = {
    status: databaseOk ? 'ok' : 'degraded',
    service: 'portfolio-control-center',
    version: c.env.APP_VERSION ?? 'unknown',
    environment: c.env.APP_ENV ?? 'unknown',
    timestamp: new Date().toISOString(),
    checks: {
      database: databaseOk ? 'ok' : 'error',
    },
  };

  return c.json(response, databaseOk ? 200 : 503);
});
