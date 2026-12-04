import { DomainError } from './errors';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/u;

/**
 * Validates a calendar date without constructing a local-time Date. Business
 * dates are date-only strings and never pass through timezone conversion.
 */
export function assertIsoDate(value: string, field = 'date'): string {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) {
    throw new DomainError('INVALID_DATE', `${field} must be an ISO date (YYYY-MM-DD).`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new DomainError('INVALID_DATE', `${field} is not a valid calendar date.`);
  }

  return value;
}

export function todayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function compareIsoDates(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
