/**
 * Expected domain failures. Routes map these to HTTP without leaking amounts
 * or stack traces. Programmer errors keep using normal `Error`.
 */
export type DomainErrorCode =
  | 'INVALID_DECIMAL'
  | 'INVALID_DATE'
  | 'INVALID_CURRENCY'
  | 'INVALID_TRANSACTION_TYPE'
  | 'INVALID_QUANTITY'
  | 'INVALID_CORRECTION'
  | 'VALIDATION_ERROR'
  | 'CURRENCY_MISMATCH'
  | 'INSUFFICIENT_LOTS'
  | 'LIMIT_EXCEEDED'
  | 'NOT_FOUND'
  | 'CONFLICT';

export class DomainError extends Error {
  readonly code: DomainErrorCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: DomainErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.details = details;
  }
}
