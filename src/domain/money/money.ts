import { DomainError } from '../errors';
import { Decimal, parseDecimal, SCALES, type DecimalInput } from './decimal';

export interface Money {
  readonly amount: Decimal;
  readonly currency: string;
}

const CURRENCY_PATTERN = /^[A-Z]{3}$/u;

export function assertCurrency(currency: string, field = 'currency'): string {
  if (!CURRENCY_PATTERN.test(currency)) {
    throw new DomainError('INVALID_CURRENCY', `${field} must be an ISO 4217 code.`);
  }
  return currency;
}

export function createMoney(amount: DecimalInput, currency: string): Money {
  return { amount: parseDecimal(amount), currency: assertCurrency(currency) };
}

function assertSameCurrency(left: Money, right: Money): void {
  if (left.currency !== right.currency) {
    throw new DomainError('CURRENCY_MISMATCH', 'Money values must share a currency.');
  }
}

export function addMoney(left: Money, right: Money): Money {
  assertSameCurrency(left, right);
  return { amount: left.amount.plus(right.amount), currency: left.currency };
}

export function subtractMoney(left: Money, right: Money): Money {
  assertSameCurrency(left, right);
  return { amount: left.amount.minus(right.amount), currency: left.currency };
}

export function multiplyMoney(value: Money, factor: DecimalInput): Money {
  return { amount: value.amount.times(parseDecimal(factor)), currency: value.currency };
}

export function divideMoney(value: Money, divisor: DecimalInput): Money {
  const parsed = parseDecimal(divisor);
  if (parsed.isZero()) {
    throw new DomainError('VALIDATION_ERROR', 'Cannot divide money by zero.');
  }
  return { amount: value.amount.dividedBy(parsed), currency: value.currency };
}

export function negateMoney(value: Money): Money {
  return { amount: value.amount.negated(), currency: value.currency };
}

/**
 * Applies an explicit FX rate (target units per one source unit). A rate must
 * always be supplied for a real conversion; this function never guesses one.
 */
export function convertMoney(value: Money, rate: DecimalInput, targetCurrency: string): Money {
  const parsedRate = parseDecimal(rate);
  if (!parsedRate.isPositive()) {
    throw new DomainError('VALIDATION_ERROR', 'FX rate must be positive.');
  }

  return {
    amount: value.amount.times(parsedRate),
    currency: assertCurrency(targetCurrency, 'target currency'),
  };
}

function normaliseScale(scale: number): number {
  if (!Number.isInteger(scale) || scale < 0 || scale > 20) {
    throw new DomainError('VALIDATION_ERROR', 'Allocation scale must be an integer from 0 to 20.');
  }
  return scale;
}

/**
 * Largest-remainder allocation. The returned values sum exactly to the amount
 * rounded to `scale`; ties are resolved by input order for determinism.
 */
export function allocateDecimals(
  amountInput: DecimalInput,
  weightInputs: DecimalInput[],
  scale: number = SCALES.money,
): Decimal[] {
  const safeScale = normaliseScale(scale);
  if (weightInputs.length === 0) {
    throw new DomainError('VALIDATION_ERROR', 'At least one allocation weight is required.');
  }

  const scaleFactor = new Decimal(10).pow(safeScale);
  const amount = parseDecimal(amountInput).toDecimalPlaces(safeScale, Decimal.ROUND_HALF_EVEN);
  const zero = new Decimal(0);
  const unit = new Decimal(1).dividedBy(scaleFactor);

  if (amount.isZero()) {
    return weightInputs.map(() => zero);
  }

  if (amount.isNegative()) {
    return allocateDecimals(amount.abs(), weightInputs, safeScale).map((part) => part.negated());
  }

  const weights = weightInputs.map((weight) => parseDecimal(weight));
  if (weights.some((weight) => weight.isNegative())) {
    throw new DomainError('VALIDATION_ERROR', 'Allocation weights cannot be negative.');
  }

  const totalWeight = weights.reduce((sum, weight) => sum.plus(weight), zero);
  if (!totalWeight.isPositive()) {
    throw new DomainError('VALIDATION_ERROR', 'Allocation weights must sum to more than zero.');
  }

  const exact = weights.map((weight) => amount.times(weight).dividedBy(totalWeight));
  const parts = exact.map((value) => value.toDecimalPlaces(safeScale, Decimal.ROUND_DOWN));
  const allocated = parts.reduce((sum, part) => sum.plus(part), zero);
  const remainderUnits = amount
    .minus(allocated)
    .times(scaleFactor)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN)
    .toNumber();

  const order = exact
    .map((value, index) => ({ index, remainder: value.minus(parts[index]!) }))
    .sort((left, right) => right.remainder.comparedTo(left.remainder) || left.index - right.index);

  for (let unitIndex = 0; unitIndex < remainderUnits; unitIndex += 1) {
    const target = order[unitIndex % order.length]!.index;
    parts[target] = parts[target]!.plus(unit);
  }

  return parts;
}

export function allocateMoney(
  value: Money,
  weights: DecimalInput[],
  scale: number = SCALES.money,
): Money[] {
  return allocateDecimals(value.amount, weights, scale).map((amount) => ({
    amount,
    currency: value.currency,
  }));
}
