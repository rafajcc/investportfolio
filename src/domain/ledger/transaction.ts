import { assertIsoDate } from '../dates';
import { DomainError } from '../errors';
import { assertCurrency } from '../money';
import { Decimal, normaliseDecimal, parseDecimal, SCALES } from '../money/decimal';
import type { CashMovement, TransactionType } from './types';
import { TRANSACTION_TYPES } from './types';

export interface TransactionInput {
  readonly type: TransactionType;
  readonly quantity?: string | null;
  readonly unitPrice?: string | null;
  readonly grossAmount?: string | null;
  readonly commission?: string | null;
  readonly taxes?: string | null;
  readonly withholdingTax?: string | null;
  readonly cashEffect?: string | null;
  readonly currency: string;
  readonly fxRateToBase?: string | null;
  readonly fxRateDate?: string | null;
  readonly fxTargetCurrency?: string | null;
  readonly fxTargetAmount?: string | null;
  readonly fxRate?: string | null;
  readonly settlementDate?: string | null;
  readonly note?: string | null;
  readonly externalRef?: string | null;
  readonly correctionOf?: string | null;
}

export interface PreparedTransactionValues {
  readonly type: TransactionType;
  readonly quantity: string | null;
  readonly unitPrice: string | null;
  readonly grossAmount: string;
  readonly commission: string;
  readonly taxes: string;
  readonly withholdingTax: string;
  readonly cashEffect: string;
  readonly currency: string;
  readonly fxRateToBase: string;
  readonly fxRateDate: string;
  readonly fxTargetCurrency: string | null;
  readonly fxTargetAmount: string | null;
  readonly fxRate: string | null;
  readonly settlementDate: string | null;
  readonly note: string | null;
  readonly externalRef: string | null;
  readonly correctionOf: string | null;
}

export interface PrepareTransactionOptions {
  readonly tradeDate: string;
  readonly baseCurrency: string;
}

const INPUT_DECIMAL_PATTERN = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u;
const ASSET_TYPES = new Set<TransactionType>(['BUY', 'SELL']);

function optionalText(value: string | null | undefined): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function parseInputDecimal(value: string, field: string): Decimal {
  const trimmed = value.trim();
  if (!INPUT_DECIMAL_PATTERN.test(trimmed)) {
    throw new DomainError('INVALID_DECIMAL', `${field} is not a valid decimal.`);
  }
  return new Decimal(trimmed);
}

function decimalOrZero(value: string | null | undefined, field: string): Decimal {
  const text = optionalText(value);
  return text ? parseInputDecimal(text, field) : new Decimal(0);
}

function requiredDecimal(value: string | null | undefined, field: string): Decimal {
  const text = optionalText(value);
  if (!text) {
    throw new DomainError('VALIDATION_ERROR', `${field} is required.`);
  }
  return parseInputDecimal(text, field);
}

function assertNonNegative(value: Decimal, field: string): void {
  if (value.isNegative()) {
    throw new DomainError('VALIDATION_ERROR', `${field} cannot be negative.`);
  }
}

function assertPositive(value: Decimal, field: string): void {
  if (!value.isPositive()) {
    throw new DomainError('VALIDATION_ERROR', `${field} must be positive.`);
  }
}

function assertZero(value: Decimal, field: string): void {
  if (!value.isZero()) {
    throw new DomainError('VALIDATION_ERROR', `${field} is not supported for this type.`);
  }
}

function normaliseMoney(value: Decimal): string {
  return normaliseDecimal(value, SCALES.money);
}

function normaliseQuantity(value: Decimal): string {
  return normaliseDecimal(value, SCALES.quantity);
}

function normalisePrice(value: Decimal): string {
  return normaliseDecimal(value, SCALES.unitPrice);
}

function normaliseFx(value: Decimal): string {
  return normaliseDecimal(value, SCALES.fx);
}

function assertType(value: string): asserts value is TransactionType {
  if (!(TRANSACTION_TYPES as readonly string[]).includes(value)) {
    throw new DomainError('INVALID_TRANSACTION_TYPE', 'Unsupported transaction type.');
  }
}

export function prepareTransaction(
  input: TransactionInput,
  options: PrepareTransactionOptions,
): PreparedTransactionValues {
  assertType(input.type);
  assertIsoDate(options.tradeDate, 'trade date');

  const currency = assertCurrency(input.currency.trim().toUpperCase());
  const baseCurrency = assertCurrency(options.baseCurrency.trim().toUpperCase());
  const settlementDate = optionalText(input.settlementDate);
  if (settlementDate) {
    assertIsoDate(settlementDate, 'settlement date');
  }

  const fxRateToBaseText = optionalText(input.fxRateToBase);
  const fxRateToBase = fxRateToBaseText
    ? parseInputDecimal(fxRateToBaseText, 'FX rate to base')
    : new Decimal(1);
  assertPositive(fxRateToBase, 'FX rate to base');
  if (currency !== baseCurrency && !fxRateToBaseText) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'A manual FX rate to the portfolio base currency is required.',
    );
  }
  if (currency === baseCurrency && fxRateToBaseText && !fxRateToBase.equals(1)) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'FX rate to base must be 1 when the transaction currency is the base currency.',
    );
  }

  const fxRateDate = optionalText(input.fxRateDate) ?? options.tradeDate;
  assertIsoDate(fxRateDate, 'FX rate date');

  let quantity: Decimal | null = null;
  let unitPrice: Decimal | null = null;
  let gross: Decimal;
  let commission = decimalOrZero(input.commission, 'commission');
  let taxes = decimalOrZero(input.taxes, 'taxes');
  let withholding = decimalOrZero(input.withholdingTax, 'withholding tax');
  let cashEffect: Decimal;
  let fxTargetCurrency: string | null = null;
  let fxTargetAmount: Decimal | null = null;
  let fxRate: Decimal | null = null;
  const correctionOf = optionalText(input.correctionOf);

  assertNonNegative(commission, 'commission');
  assertNonNegative(taxes, 'taxes');
  assertNonNegative(withholding, 'withholding tax');

  if (input.type === 'BUY' || input.type === 'SELL') {
    quantity = requiredDecimal(input.quantity, 'quantity');
    unitPrice = requiredDecimal(input.unitPrice, 'unit price');
    assertPositive(quantity, 'quantity');
    assertNonNegative(unitPrice, 'unit price');

    const computedGross = quantity.times(unitPrice);
    const providedGross = optionalText(input.grossAmount);
    if (providedGross) {
      const parsed = parseInputDecimal(providedGross, 'gross amount');
      assertNonNegative(parsed, 'gross amount');
      if (
        !parsed.toDecimalPlaces(SCALES.money).equals(computedGross.toDecimalPlaces(SCALES.money))
      ) {
        throw new DomainError(
          'VALIDATION_ERROR',
          'Gross amount must equal quantity multiplied by unit price.',
        );
      }
    }
    gross = computedGross;

    if (input.type === 'BUY') {
      cashEffect = gross.plus(commission).plus(taxes).plus(withholding).negated();
    } else {
      cashEffect = gross.minus(commission).minus(taxes).minus(withholding);
      quantity = quantity.negated();
    }
  } else if (input.type === 'DIVIDEND') {
    gross = requiredDecimal(input.grossAmount, 'gross dividend');
    assertPositive(gross, 'gross dividend');
    if (withholding.greaterThan(gross)) {
      throw new DomainError('VALIDATION_ERROR', 'Withholding tax cannot exceed the gross amount.');
    }
    cashEffect = gross.minus(withholding).minus(taxes).minus(commission);
    quantity = null;
    unitPrice = null;
  } else if (input.type === 'DEPOSIT' || input.type === 'WITHDRAWAL') {
    gross = requiredDecimal(input.grossAmount, 'amount');
    assertPositive(gross, 'amount');
    assertZero(commission, 'commission');
    assertZero(taxes, 'taxes');
    assertZero(withholding, 'withholding tax');
    cashEffect = input.type === 'DEPOSIT' ? gross : gross.negated();
    quantity = null;
    unitPrice = null;
  } else if (input.type === 'FEE' || input.type === 'TAX') {
    const fallback = input.type === 'FEE' ? input.commission : input.taxes;
    gross = requiredDecimal(input.grossAmount ?? fallback, 'amount');
    assertPositive(gross, 'amount');
    cashEffect = gross.negated();
    commission = new Decimal(0);
    taxes = new Decimal(0);
    withholding = new Decimal(0);
    quantity = null;
    unitPrice = null;
  } else if (input.type === 'FX_CONVERSION') {
    gross = requiredDecimal(input.grossAmount, 'source amount');
    assertPositive(gross, 'source amount');
    assertZero(commission, 'commission');
    assertZero(taxes, 'taxes');
    assertZero(withholding, 'withholding tax');

    const targetText = optionalText(input.fxTargetCurrency);
    if (!targetText) {
      throw new DomainError('VALIDATION_ERROR', 'FX target currency is required.');
    }
    fxTargetCurrency = assertCurrency(targetText.toUpperCase(), 'FX target currency');
    if (fxTargetCurrency === currency) {
      throw new DomainError('VALIDATION_ERROR', 'FX target currency must differ from the source.');
    }

    fxRate = requiredDecimal(input.fxRate, 'FX conversion rate');
    assertPositive(fxRate, 'FX conversion rate');
    const computedTarget = gross.times(fxRate);
    const providedTarget = optionalText(input.fxTargetAmount);
    if (providedTarget) {
      const parsed = parseInputDecimal(providedTarget, 'FX target amount');
      assertPositive(parsed, 'FX target amount');
      if (
        !parsed.toDecimalPlaces(SCALES.money).equals(computedTarget.toDecimalPlaces(SCALES.money))
      ) {
        throw new DomainError(
          'VALIDATION_ERROR',
          'FX target amount must equal the source amount multiplied by the FX rate.',
        );
      }
      fxTargetAmount = parsed;
    } else {
      fxTargetAmount = computedTarget;
    }

    cashEffect = gross.negated();
    quantity = null;
    unitPrice = null;
  } else {
    // ADJUSTMENT: a signed delta linked to an earlier transaction.
    if (!correctionOf) {
      throw new DomainError(
        'INVALID_CORRECTION',
        'An adjustment must reference the transaction it corrects.',
      );
    }

    const quantityText = optionalText(input.quantity);
    const unitPriceText = optionalText(input.unitPrice);
    const grossText = optionalText(input.grossAmount);

    if (quantityText) {
      quantity = parseInputDecimal(quantityText, 'quantity');
      if (quantity.isZero()) {
        quantity = null;
      }
    }
    if (unitPriceText) {
      unitPrice = parseInputDecimal(unitPriceText, 'unit price');
      assertNonNegative(unitPrice, 'unit price');
    }

    if (quantity) {
      if (unitPrice) {
        const computedGross = quantity.abs().times(unitPrice);
        if (grossText) {
          const parsed = parseInputDecimal(grossText, 'gross amount');
          assertNonNegative(parsed, 'gross amount');
          if (
            !parsed
              .toDecimalPlaces(SCALES.money)
              .equals(computedGross.toDecimalPlaces(SCALES.money))
          ) {
            throw new DomainError(
              'VALIDATION_ERROR',
              'Gross amount must equal absolute quantity multiplied by unit price.',
            );
          }
        }
        gross = computedGross;
      } else if (grossText) {
        gross = parseInputDecimal(grossText, 'gross amount');
        assertNonNegative(gross, 'gross amount');
      } else {
        throw new DomainError(
          'VALIDATION_ERROR',
          'A quantity adjustment requires a unit price or gross amount.',
        );
      }
    } else {
      if (input.currency === undefined) {
        throw new DomainError('VALIDATION_ERROR', 'Currency is required.');
      }
      gross = grossText ? parseInputDecimal(grossText, 'gross amount') : new Decimal(0);
      assertNonNegative(gross, 'gross amount');
    }

    if (quantity && !input.unitPrice && grossText && quantity.abs().isPositive()) {
      unitPrice = gross.dividedBy(quantity.abs());
    }

    if (input.cashEffect !== undefined && input.cashEffect !== null && input.cashEffect !== '') {
      cashEffect = parseInputDecimal(input.cashEffect, 'cash effect');
    } else {
      cashEffect = new Decimal(0);
    }
  }

  return {
    type: input.type,
    quantity: quantity === null ? null : normaliseQuantity(quantity),
    unitPrice: unitPrice === null ? null : normalisePrice(unitPrice),
    grossAmount: normaliseMoney(gross),
    commission: normaliseMoney(commission),
    taxes: normaliseMoney(taxes),
    withholdingTax: normaliseMoney(withholding),
    cashEffect: normaliseMoney(cashEffect),
    currency,
    fxRateToBase: normaliseFx(fxRateToBase),
    fxRateDate,
    fxTargetCurrency,
    fxTargetAmount: fxTargetAmount === null ? null : normaliseMoney(fxTargetAmount),
    fxRate: fxRate === null ? null : normaliseFx(fxRate),
    settlementDate,
    note: optionalText(input.note),
    externalRef: optionalText(input.externalRef),
    correctionOf,
  };
}

export function isAssetTransaction(type: TransactionType): boolean {
  return ASSET_TYPES.has(type);
}

/**
 * Cash movements implied by a stored transaction. Most types have one movement;
 * an FX conversion also credits the target currency bucket.
 */
export function cashMovementsFor(transaction: {
  accountId: string;
  type: TransactionType;
  currency: string;
  cashEffect: string;
  fxTargetCurrency: string | null;
  fxTargetAmount: string | null;
}): CashMovement[] {
  const movements: CashMovement[] = [
    {
      accountId: transaction.accountId,
      currency: transaction.currency,
      amount: transaction.cashEffect,
    },
  ];

  if (
    transaction.type === 'FX_CONVERSION' &&
    transaction.fxTargetCurrency &&
    transaction.fxTargetAmount
  ) {
    movements.push({
      accountId: transaction.accountId,
      currency: transaction.fxTargetCurrency,
      amount: transaction.fxTargetAmount,
    });
  }

  return movements;
}

export function transactionBaseAmount(transaction: {
  type: TransactionType;
  cashEffect: string;
  fxRateToBase: string;
  fxTargetCurrency: string | null;
  fxTargetAmount: string | null;
  fxRate: string | null;
}): Decimal {
  const base = parseDecimal(transaction.cashEffect).times(parseDecimal(transaction.fxRateToBase));
  if (
    transaction.type === 'FX_CONVERSION' &&
    transaction.fxTargetCurrency &&
    transaction.fxTargetAmount &&
    transaction.fxRate
  ) {
    return base.plus(
      parseDecimal(transaction.fxTargetAmount)
        .dividedBy(parseDecimal(transaction.fxRate))
        .times(parseDecimal(transaction.fxRateToBase)),
    );
  }
  return base;
}
