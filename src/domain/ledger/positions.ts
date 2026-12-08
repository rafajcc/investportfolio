import { DomainError } from '../errors';
import { normaliseDecimal, parseDecimal, SCALES, type Decimal } from '../money/decimal';
import type { Lot, LotConsumption, Position, PositionValuation } from './types';

interface PositionAccumulator {
  portfolioId: string;
  accountId: string | null;
  assetId: string;
  currency: string;
  quantity: Decimal;
  remainingCost: Decimal;
  realizedResult: Decimal;
  baseRemainingCost: Decimal;
  baseRealizedResult: Decimal;
}

function emptyAccumulator(
  portfolioId: string,
  accountId: string | null,
  assetId: string,
  currency: string,
): PositionAccumulator {
  return {
    portfolioId,
    accountId,
    assetId,
    currency,
    quantity: parseDecimal('0'),
    remainingCost: parseDecimal('0'),
    realizedResult: parseDecimal('0'),
    baseRemainingCost: parseDecimal('0'),
    baseRealizedResult: parseDecimal('0'),
  };
}

function toPosition(
  accumulator: PositionAccumulator,
  valuation: PositionValuation | undefined,
): Position {
  const quantity = accumulator.quantity;
  const averageUnitCost = quantity.isPositive()
    ? normaliseDecimal(accumulator.remainingCost.dividedBy(quantity), SCALES.unitPrice)
    : '0';

  let unrealizedResult: string | null = null;
  let baseUnrealizedResult: string | null = null;
  let appliedValuation: PositionValuation | null = null;

  const valuationApplies =
    valuation !== undefined &&
    quantity.isPositive() &&
    (valuation.kind === 'unit' || accumulator.accountId === null);

  if (valuationApplies && valuation) {
    if (valuation.currency !== accumulator.currency) {
      throw new DomainError(
        'CURRENCY_MISMATCH',
        'A valuation currency must match the position currency.',
      );
    }
    let marketValue: Decimal;
    if (valuation.kind === 'unit') {
      if (!valuation.unitPrice) {
        throw new DomainError('VALIDATION_ERROR', 'A unit valuation requires a unit price.');
      }
      marketValue = quantity.times(parseDecimal(valuation.unitPrice));
    } else {
      if (!valuation.totalValue) {
        throw new DomainError('VALIDATION_ERROR', 'A total valuation requires a total value.');
      }
      // A total value is an asset-level assertion; it is never allocated across
      // accounts, so it only applies to consolidated positions.
      marketValue = parseDecimal(valuation.totalValue);
    }
    const baseMarketValue = marketValue.times(parseDecimal(valuation.fxRateToBase));
    unrealizedResult = normaliseDecimal(marketValue.minus(accumulator.remainingCost), SCALES.money);
    baseUnrealizedResult = normaliseDecimal(
      baseMarketValue.minus(accumulator.baseRemainingCost),
      SCALES.money,
    );
    appliedValuation = valuation;
  }

  return {
    portfolioId: accumulator.portfolioId,
    assetId: accumulator.assetId,
    accountId: accumulator.accountId,
    scope: accumulator.accountId ? 'account' : 'portfolio',
    currency: accumulator.currency,
    quantity: normaliseDecimal(quantity, SCALES.quantity),
    totalAcquisitionCost: normaliseDecimal(accumulator.remainingCost, SCALES.money),
    remainingFifoCost: normaliseDecimal(accumulator.remainingCost, SCALES.money),
    averageUnitCost,
    realizedResult: normaliseDecimal(accumulator.realizedResult, SCALES.money),
    baseTotalAcquisitionCost: normaliseDecimal(accumulator.baseRemainingCost, SCALES.money),
    baseRemainingFifoCost: normaliseDecimal(accumulator.baseRemainingCost, SCALES.money),
    baseRealizedResult: normaliseDecimal(accumulator.baseRealizedResult, SCALES.money),
    unrealizedResult,
    baseUnrealizedResult,
    valuation: appliedValuation,
  };
}

export function buildAccountPositions(
  lots: Lot[],
  consumptions: LotConsumption[],
  valuations: Record<string, PositionValuation> = {},
): Position[] {
  const positions = new Map<string, PositionAccumulator>();

  const get = (portfolioId: string, accountId: string, assetId: string, currency: string) => {
    const key = `${accountId}|${assetId}`;
    let accumulator = positions.get(key);
    if (!accumulator) {
      accumulator = emptyAccumulator(portfolioId, accountId, assetId, currency);
      positions.set(key, accumulator);
    } else if (accumulator.currency !== currency) {
      throw new DomainError('CURRENCY_MISMATCH', 'An asset position cannot mix cost currencies.');
    }
    return accumulator;
  };

  for (const lot of lots) {
    const accumulator = get(lot.portfolioId, lot.accountId, lot.assetId, lot.currency);
    accumulator.quantity = accumulator.quantity.plus(parseDecimal(lot.quantityRemaining));
    accumulator.remainingCost = accumulator.remainingCost.plus(parseDecimal(lot.remainingCost));
    accumulator.baseRemainingCost = accumulator.baseRemainingCost.plus(
      parseDecimal(lot.baseRemainingCost),
    );
  }

  for (const consumption of consumptions) {
    const accumulator = get(
      consumption.portfolioId,
      consumption.accountId,
      consumption.assetId,
      consumption.currency,
    );
    accumulator.realizedResult = accumulator.realizedResult.plus(
      parseDecimal(consumption.realizedGain),
    );
    accumulator.baseRealizedResult = accumulator.baseRealizedResult.plus(
      parseDecimal(consumption.baseRealizedGain),
    );
  }

  return [...positions.values()]
    .map((accumulator) => toPosition(accumulator, valuations[accumulator.assetId]))
    .sort(
      (left, right) =>
        left.assetId.localeCompare(right.assetId) ||
        (left.accountId ?? '').localeCompare(right.accountId ?? ''),
    );
}

/**
 * Consolidates account-scoped FIFO lots by portfolio + asset + currency. This
 * is a display aggregation only: FIFO consumption itself is account-scoped, so
 * a sale in one account can never consume another account's lots.
 */
export function consolidatePositions(
  accountPositions: Position[],
  valuations: Record<string, PositionValuation> = {},
): Position[] {
  const consolidated = new Map<string, PositionAccumulator>();

  for (const position of accountPositions) {
    const key = `${position.assetId}|${position.currency}`;
    let accumulator = consolidated.get(key);
    if (!accumulator) {
      accumulator = emptyAccumulator(
        position.portfolioId,
        null,
        position.assetId,
        position.currency,
      );
      consolidated.set(key, accumulator);
    }

    accumulator.quantity = accumulator.quantity.plus(parseDecimal(position.quantity));
    accumulator.remainingCost = accumulator.remainingCost.plus(
      parseDecimal(position.remainingFifoCost),
    );
    accumulator.realizedResult = accumulator.realizedResult.plus(
      parseDecimal(position.realizedResult),
    );
    accumulator.baseRemainingCost = accumulator.baseRemainingCost.plus(
      parseDecimal(position.baseRemainingFifoCost),
    );
    accumulator.baseRealizedResult = accumulator.baseRealizedResult.plus(
      parseDecimal(position.baseRealizedResult),
    );
  }

  return [...consolidated.values()]
    .map((accumulator) => toPosition(accumulator, valuations[accumulator.assetId]))
    .sort((left, right) => left.assetId.localeCompare(right.assetId));
}
