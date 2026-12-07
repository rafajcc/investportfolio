import Decimal from 'decimal.js';
import { DomainError } from '../errors';

/**
 * Internal precision is deliberately wider than the largest accepted input so
 * products and sums of valid values never lose digits before persistence.
 * The public input contract is bounded by `MAX_SIGNIFICANT_DIGITS` instead.
 */
Decimal.set({
  precision: 80,
  rounding: Decimal.ROUND_HALF_EVEN,
  toExpPos: 100,
  toExpNeg: -100,
});

export { Decimal };

/** Canonical storage format: no exponent, no leading zeros, no leading plus. */
export const DECIMAL_PATTERN = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/u;

/** Human input accepts a leading plus, leading zeros and a bare leading dot. */
export const INPUT_DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u;

/**
 * Maximum significant digits accepted for one user-supplied decimal. This keeps
 * every accepted product inside the wider internal precision and rejects the
 * 64-character HTTP boundary value instead of silently rounding it.
 */
export const MAX_SIGNIFICANT_DIGITS = 28;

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
 * Parses a human-entered decimal for a field with a declared maximum scale.
 * Over-precision is rejected before any calculation; accepted input is never
 * silently rounded. Trailing zeros do not count as precision because
 * Decimal.js normalises them while constructing the value.
 */
export function parseScaledDecimal(input: string, scale: number, field = 'value'): Decimal {
  const trimmed = input.trim();
  if (!INPUT_DECIMAL_PATTERN.test(trimmed)) {
    throw new DomainError('INVALID_DECIMAL', `${field} is not a valid decimal.`);
  }

  const value = new Decimal(trimmed);
  if (!value.isFinite()) {
    throw new DomainError('INVALID_DECIMAL', `${field} must be finite.`);
  }
  if (value.decimalPlaces() > scale) {
    throw new DomainError('INVALID_DECIMAL', `${field} supports at most ${scale} decimal places.`);
  }
  if (value.sd() > MAX_SIGNIFICANT_DIGITS) {
    throw new DomainError(
      'INVALID_DECIMAL',
      `${field} supports at most ${MAX_SIGNIFICANT_DIGITS} significant digits.`,
    );
  }

  return value;
}

/**
 * Converts a human-entered decimal into the canonical storage format:
 * trims whitespace, accepts a leading plus and leading zeros, rejects exponent
 * notation, over-precision and unit-less strings. Accepted digits are preserved;
 * this function never rounds user input.
 */
export function normaliseInputDecimal(input: string, scale: number, field = 'value'): string {
  return normaliseDecimal(parseScaledDecimal(input, scale, field), scale);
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
