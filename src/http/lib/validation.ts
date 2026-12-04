import type { z } from 'zod';
import type { AppContext } from '../types';
import { DomainError } from '../../domain/errors';

function firstIssue(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) {
    return 'Invalid request.';
  }
  const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
  return `${path}${issue.message}`;
}

export async function parseBody<T>(c: AppContext, schema: z.ZodType<T>): Promise<T> {
  const body: unknown = await c.req.json().catch(() => null);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new DomainError('VALIDATION_ERROR', firstIssue(parsed.error));
  }
  return parsed.data;
}

export function parseQuery<T>(c: AppContext, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(c.req.query());
  if (!parsed.success) {
    throw new DomainError('VALIDATION_ERROR', firstIssue(parsed.error));
  }
  return parsed.data;
}

export function requireParam(c: AppContext, name: string): string {
  const value = c.req.param(name);
  if (!value) {
    throw new DomainError('VALIDATION_ERROR', `Missing path parameter: ${name}.`);
  }
  return value;
}
