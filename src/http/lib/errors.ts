import type { ContentfulStatusCode } from 'hono/utils/http-status';
import type { AppContext } from '../types';

export function apiError(
  c: AppContext,
  status: ContentfulStatusCode,
  code: string,
  message: string,
): Response {
  return c.json(
    {
      error: {
        code,
        message,
        requestId: c.get('requestId'),
      },
    },
    status,
  );
}
