import Decimal from 'decimal.js';
import { DomainError } from '../errors';

Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_EVEN,
  toExpPos: 40,
  toExpNeg: -40,
});

export { Decimal };

/** Canonical storage format: no exponent, no leading zeros, no leading plus. */
export const DECIMAL_PATTERN = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/u;

export const SCALES = {
  quantity: 12,
  unitPrice: 10,
  money: 8,
  fx: 12,
  ratio: 12,
  displayMoney: 2,
} as const;

export type DecimalInput = string | Decimal;

export function parseDecimal(input: DecimalInput): Decimal {
  if (input instanceof Decimal) {
    return input;
  }

  if (typeof input !== 'string' || !DECIMAL_PATTERN.test(input)) {
    throw new DomainError('INVALID_DECIMAL', 'Value is not a canonical decimal string.');
  }

  const value = new Decimal(input);
  if (!value.isFinite()) {
    throw new DomainError('INVALID_DECIMAL', 'Value must be finite.');
  }
  return value;
}

export function isCanonicalDecimal(input: unknown): input is string {
  return typeof input === 'string' && DECIMAL_PATTERN.test(input);
}

/**
 * Converts a human-entered decimal into the canonical storage format:
 * trims whitespace, accepts a leading plus and leading zeros, rejects exponent
 * notation and unit-less strings, then rounds half-even to the declared scale.
 */
export function normaliseInputDecimal(input: string, scale: number): string {
  const trimmed = input.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(trimmed)) {
    throw new DomainError('INVALID_DECIMAL', 'Value is not a valid decimal.');
  }

  const value = new Decimal(trimmed);
  if (!value.isFinite()) {
    throw new DomainError('INVALID_DECIMAL', 'Value must be finite.');
  }
  return normaliseDecimal(value, scale);
}

/** Rounds half-even and returns a canonical string without trailing zeros. */
export function normaliseDecimal(input: DecimalInput, scale: number): string {
  const value = parseDecimal(input).toDecimalPlaces(scale, Decimal.ROUND_HALF_EVEN);
  if (value.isZero()) {
    return '0';
  }

  const text = value.toFixed();
  if (!text.includes('.')) {
    return text;
  }
  return text.replace(/0+$/u, '').replace(/\.$/u, '');
}

/** Currency display formatting: half-up and exactly `scale` decimals. */
export function formatDecimal(input: DecimalInput, scale: number = SCALES.displayMoney): string {
  return parseDecimal(input).toDecimalPlaces(scale, Decimal.ROUND_HALF_UP).toFixed(scale);
}

export function decimalSum(values: DecimalInput[], initial: Decimal = new Decimal(0)): Decimal {
  return values.reduce<Decimal>((sum, value) => sum.plus(parseDecimal(value)), initial);
}
