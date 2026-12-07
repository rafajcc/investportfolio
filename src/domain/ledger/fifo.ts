import { DomainError } from '../errors';
import { Decimal, normaliseDecimal, parseDecimal, SCALES } from '../money/decimal';
import { allocateDecimals } from '../money/money';
import type { LedgerTransaction, Lot, LotConsumption } from './types';

interface WorkingLot {
  id: string;
  portfolioId: string;
  accountId: string;
  assetId: string;
  openTransactionId: string;
  acquiredDate: string;
  currency: string;
  quantityOriginal: Decimal;
  quantityRemaining: Decimal;
  unitCost: Decimal;
  totalCost: Decimal;
  fxRateToBase: Decimal;
  baseUnitCost: Decimal;
  baseTotalCost: Decimal;
  sourceType: 'BUY' | 'ADJUSTMENT';
}

interface WorkingConsumption {
  id: string;
  transactionId: string;
  lotId: string;
  portfolioId: string;
  accountId: string;
  assetId: string;
  currency: string;
  acquiredDate: string;
  disposedDate: string;
  quantity: Decimal;
  costBasis: Decimal;
  proceeds: Decimal;
  realizedGain: Decimal;
  baseCostBasis: Decimal;
  baseProceeds: Decimal;
  baseRealizedGain: Decimal;
  reason: 'sale' | 'adjustment';
}

export interface FifoState {
  readonly lots: WorkingLot[];
  readonly consumptions: WorkingConsumption[];
  /** Transactions already applied, so a correction can inspect its original. */
  readonly seen: Map<string, LedgerTransaction>;
  /** Replay-order index for each seen transaction (used for late-reversal safety). */
  readonly seenOrder: Map<string, number>;
  /** Quantity already restored for each reversed sale, to prevent double reversal. */
  readonly saleReversals: Map<string, Decimal>;
  /** Quantity already restored per original sale consumption, to restore each once. */
  readonly saleConsumptionRestored: Map<string, Decimal>;
  sequence: number;
}

export function createFifoState(): FifoState {
  return {
    lots: [],
    consumptions: [],
    seen: new Map(),
    seenOrder: new Map(),
    saleReversals: new Map(),
    saleConsumptionRestored: new Map(),
    sequence: 0,
  };
}

function requireAssetId(transaction: LedgerTransaction): string {
  if (!transaction.assetId) {
    throw new DomainError('VALIDATION_ERROR', 'An asset is required for this transaction type.');
  }
  return transaction.assetId;
}

function createLot(
  state: FifoState,
  transaction: LedgerTransaction,
  assetId: string,
  quantity: Decimal,
  cost: Decimal,
  sourceType: 'BUY' | 'ADJUSTMENT',
): void {
  const fxRate = parseDecimal(transaction.fxRateToBase);
  const unitCost = cost.dividedBy(quantity);
  const baseCost = cost.times(fxRate);

  state.lots.push({
    id: `${transaction.id}:lot:${state.sequence}`,
    portfolioId: transaction.portfolioId,
    accountId: transaction.accountId,
    assetId,
    openTransactionId: transaction.id,
    acquiredDate: transaction.tradeDate,
    currency: transaction.currency,
    quantityOriginal: quantity,
    quantityRemaining: quantity,
    unitCost,
    totalCost: cost,
    fxRateToBase: fxRate,
    baseUnitCost: baseCost.dividedBy(quantity),
    baseTotalCost: baseCost,
    sourceType,
  });
  state.sequence += 1;
}

function consumeLots(
  state: FifoState,
  transaction: LedgerTransaction,
  assetId: string,
  quantity: Decimal,
  netProceeds: Decimal | null,
  reason: 'sale' | 'adjustment',
  restrict?: (lot: WorkingLot) => boolean,
): void {
  if (!quantity.isPositive()) {
    throw new DomainError('INVALID_QUANTITY', 'Disposal quantity must be positive.');
  }

  const eligible = state.lots.filter(
    (lot) =>
      lot.accountId === transaction.accountId &&
      lot.assetId === assetId &&
      lot.quantityRemaining.isPositive() &&
      (restrict === undefined || restrict(lot)),
  );

  const available = eligible.reduce((sum, lot) => sum.plus(lot.quantityRemaining), new Decimal(0));

  if (available.lessThan(quantity)) {
    throw new DomainError(
      'INSUFFICIENT_LOTS',
      'The disposal exceeds the quantity held in this account.',
      {
        requested: normaliseDecimal(quantity, SCALES.quantity),
        available: normaliseDecimal(available, SCALES.quantity),
      },
    );
  }

  const takes: { lot: WorkingLot; quantity: Decimal }[] = [];
  let remaining = quantity;
  for (const lot of eligible) {
    if (!remaining.isPositive()) {
      break;
    }
    if (lot.currency !== transaction.currency) {
      throw new DomainError(
        'CURRENCY_MISMATCH',
        'Open lots for this asset use a different currency.',
      );
    }
    const take = Decimal.min(lot.quantityRemaining, remaining);
    takes.push({ lot, quantity: take });
    remaining = remaining.minus(take);
  }

  if (!remaining.isZero()) {
    throw new DomainError('INSUFFICIENT_LOTS', 'The disposal could not be fully allocated.');
  }

  const proceeds =
    netProceeds === null
      ? null
      : allocateDecimals(
          netProceeds,
          takes.map((entry) => entry.quantity),
          SCALES.money,
        );
  const sellFx = parseDecimal(transaction.fxRateToBase);

  takes.forEach((entry, index) => {
    const { lot, quantity: take } = entry;
    const costAllocation = take.times(lot.unitCost);
    const baseCostAllocation = take.times(lot.baseUnitCost);
    // A technical correction reduces the lot but never recognises a result.
    const proceedsAllocation = proceeds === null ? costAllocation : proceeds[index]!;
    const baseProceedsAllocation =
      proceeds === null ? baseCostAllocation : proceedsAllocation.times(sellFx);

    state.consumptions.push({
      id: `${transaction.id}:consumption:${state.sequence}`,
      transactionId: transaction.id,
      lotId: lot.id,
      portfolioId: transaction.portfolioId,
      accountId: transaction.accountId,
      assetId,
      currency: lot.currency,
      acquiredDate: lot.acquiredDate,
      disposedDate: transaction.tradeDate,
      quantity: take,
      costBasis: costAllocation,
      proceeds: proceedsAllocation,
      realizedGain: proceedsAllocation.minus(costAllocation),
      baseCostBasis: baseCostAllocation,
      baseProceeds: baseProceedsAllocation,
      baseRealizedGain: baseProceedsAllocation.minus(baseCostAllocation),
      reason,
    });

    lot.quantityRemaining = lot.quantityRemaining.minus(take);
    state.sequence += 1;
  });
}

/**
 * A positive quantity correction of a SELL restores the units the sale consumed
 * and reverses the realized result proportionally. It never creates a new lot at
 * the correction price, which would fabricate a second cost basis.
 */
function reverseSaleCorrection(
  state: FifoState,
  transaction: LedgerTransaction,
  assetId: string,
  quantity: Decimal,
): void {
  const original = transaction.correctionOf ? state.seen.get(transaction.correctionOf) : undefined;
  if (!original || original.type !== 'SELL') {
    throw new DomainError(
      'INVALID_CORRECTION',
      'A positive quantity correction must reference a sale.',
    );
  }

  const originalIndex = state.seenOrder.get(original.id);
  const saleConsumptions = state.consumptions.filter(
    (entry) => entry.transactionId === original.id && entry.quantity.isPositive(),
  );
  const sold = saleConsumptions.reduce((sum, entry) => sum.plus(entry.quantity), new Decimal(0));
  const alreadyReversed = state.saleReversals.get(original.id) ?? new Decimal(0);
  if (alreadyReversed.plus(quantity).greaterThan(sold)) {
    throw new DomainError(
      'INVALID_CORRECTION',
      'Sale reversals cannot exceed the quantity sold by the original transaction.',
    );
  }

  // Reject late reversals when any later disposal touches this account and
  // asset. Restoring units sold earlier changes FIFO allocation for every later
  // disposal, even one that consumed a different lot, so the stored results
  // would be misattributed.
  const hasLaterDisposal = state.consumptions.some((entry) => {
    if (!entry.quantity.isPositive()) {
      return false;
    }
    if (entry.transactionId === original.id) {
      return false;
    }
    if (entry.accountId !== original.accountId || entry.assetId !== original.assetId) {
      return false;
    }
    const entryIndex = state.seenOrder.get(entry.transactionId);
    return entryIndex !== undefined && originalIndex !== undefined && entryIndex > originalIndex;
  });
  if (hasLaterDisposal) {
    throw new DomainError(
      'INVALID_CORRECTION',
      'A sale reversal cannot be applied after later disposals because FIFO history would be misattributed; record a new compensating transaction instead.',
    );
  }

  let remaining = quantity;
  for (const consumption of saleConsumptions) {
    if (!remaining.isPositive()) {
      break;
    }
    const alreadyRestored = state.saleConsumptionRestored.get(consumption.id) ?? new Decimal(0);
    const available = consumption.quantity.minus(alreadyRestored);
    if (!available.isPositive()) {
      continue;
    }
    const restore = Decimal.min(available, remaining);
    const lot = state.lots.find((entry) => entry.id === consumption.lotId);
    if (!lot) {
      throw new DomainError('INVALID_CORRECTION', 'The original sale lot is no longer available.');
    }

    const ratio = restore.dividedBy(consumption.quantity);
    lot.quantityRemaining = lot.quantityRemaining.plus(restore);
    state.consumptions.push({
      id: `${transaction.id}:consumption:${state.sequence}`,
      transactionId: transaction.id,
      lotId: lot.id,
      portfolioId: transaction.portfolioId,
      accountId: transaction.accountId,
      assetId,
      currency: lot.currency,
      acquiredDate: lot.acquiredDate,
      disposedDate: transaction.tradeDate,
      quantity: restore.negated(),
      costBasis: consumption.costBasis.times(ratio).negated(),
      proceeds: consumption.proceeds.times(ratio).negated(),
      realizedGain: consumption.realizedGain.times(ratio).negated(),
      baseCostBasis: consumption.baseCostBasis.times(ratio).negated(),
      baseProceeds: consumption.baseProceeds.times(ratio).negated(),
      baseRealizedGain: consumption.baseRealizedGain.times(ratio).negated(),
      reason: 'adjustment',
    });
    state.sequence += 1;
    state.saleConsumptionRestored.set(consumption.id, alreadyRestored.plus(restore));
    remaining = remaining.minus(restore);
  }

  if (!remaining.isZero()) {
    throw new DomainError(
      'INVALID_CORRECTION',
      'The sale reversal could not restore the requested quantity.',
    );
  }
  state.saleReversals.set(original.id, alreadyReversed.plus(quantity));
}

/**
 * A negative quantity correction reduces the corrected acquisition itself, not
 * whatever older FIFO lot happens to be first. Removing another lot's cost would
 * silently change the remaining cost basis of an unrelated purchase.
 */
function reduceAcquisitionCorrection(
  state: FifoState,
  transaction: LedgerTransaction,
  assetId: string,
  quantity: Decimal,
): void {
  const original = transaction.correctionOf ? state.seen.get(transaction.correctionOf) : undefined;
  if (!original) {
    throw new DomainError(
      'INVALID_CORRECTION',
      'A quantity correction requires the original transaction.',
    );
  }
  if (original.type === 'SELL') {
    throw new DomainError(
      'INVALID_CORRECTION',
      'A negative correction cannot extend a sale; record a new sell transaction instead.',
    );
  }
  if (original.type !== 'BUY') {
    throw new DomainError(
      'INVALID_CORRECTION',
      'A negative quantity correction is only supported for a BUY transaction.',
    );
  }

  const lots = state.lots.filter(
    (lot) =>
      lot.openTransactionId === original.id &&
      lot.accountId === transaction.accountId &&
      lot.assetId === assetId &&
      lot.quantityRemaining.isPositive(),
  );
  const available = lots.reduce((sum, lot) => sum.plus(lot.quantityRemaining), new Decimal(0));
  if (available.lessThan(quantity)) {
    throw new DomainError(
      'INVALID_CORRECTION',
      'The correction exceeds the quantity still held from the corrected acquisition.',
      {
        requested: normaliseDecimal(quantity, SCALES.quantity),
        available: normaliseDecimal(available, SCALES.quantity),
      },
    );
  }

  consumeLots(
    state,
    transaction,
    assetId,
    quantity,
    null,
    'adjustment',
    (lot) => lot.openTransactionId === original.id,
  );
}

export function applyTransactionToLots(state: FifoState, transaction: LedgerTransaction): void {
  state.seenOrder.set(transaction.id, state.seenOrder.size);
  state.seen.set(transaction.id, transaction);
  if (transaction.type === 'BUY') {
    const assetId = requireAssetId(transaction);
    if (!transaction.quantity) {
      throw new DomainError('VALIDATION_ERROR', 'A buy requires a quantity.');
    }
    const quantity = parseDecimal(transaction.quantity);
    const cost = parseDecimal(transaction.grossAmount)
      .plus(parseDecimal(transaction.commission))
      .plus(parseDecimal(transaction.taxes));
    createLot(state, transaction, assetId, quantity, cost, 'BUY');
    return;
  }

  if (transaction.type === 'SELL') {
    const assetId = requireAssetId(transaction);
    if (!transaction.quantity) {
      throw new DomainError('VALIDATION_ERROR', 'A sell requires a quantity.');
    }
    const quantity = parseDecimal(transaction.quantity).abs();
    const netProceeds = parseDecimal(transaction.grossAmount)
      .minus(parseDecimal(transaction.commission))
      .minus(parseDecimal(transaction.taxes))
      .minus(parseDecimal(transaction.withholdingTax));
    consumeLots(state, transaction, assetId, quantity, netProceeds, 'sale');
    return;
  }

  if (transaction.type === 'ADJUSTMENT') {
    const quantity = transaction.quantity ? parseDecimal(transaction.quantity) : null;
    if (!quantity || quantity.isZero()) {
      // A cash-only correction has no lot effect.
      return;
    }

    const original = transaction.correctionOf
      ? state.seen.get(transaction.correctionOf)
      : undefined;
    if (!original) {
      throw new DomainError(
        'INVALID_CORRECTION',
        'A quantity correction must reference an existing transaction.',
      );
    }

    if (original.type === 'BUY') {
      if (quantity.isPositive()) {
        throw new DomainError(
          'INVALID_CORRECTION',
          'A positive quantity correction is only supported for reversing a sale.',
        );
      }
      reduceAcquisitionCorrection(state, transaction, requireAssetId(transaction), quantity.abs());
      return;
    }

    if (original.type === 'SELL') {
      if (quantity.isNegative()) {
        throw new DomainError(
          'INVALID_CORRECTION',
          'A negative correction cannot extend a sale; record a new sell transaction instead.',
        );
      }
      reverseSaleCorrection(state, transaction, requireAssetId(transaction), quantity);
      return;
    }

    throw new DomainError(
      'INVALID_CORRECTION',
      `A quantity correction is not supported for a ${original.type} transaction.`,
    );
  }
}

export function serialiseLots(state: FifoState): Lot[] {
  return state.lots.map((lot) => {
    const remainingCost = lot.quantityRemaining.times(lot.unitCost);
    const baseRemainingCost = lot.quantityRemaining.times(lot.baseUnitCost);

    return {
      id: lot.id,
      portfolioId: lot.portfolioId,
      accountId: lot.accountId,
      assetId: lot.assetId,
      openTransactionId: lot.openTransactionId,
      acquiredDate: lot.acquiredDate,
      currency: lot.currency,
      quantityOriginal: normaliseDecimal(lot.quantityOriginal, SCALES.quantity),
      quantityRemaining: normaliseDecimal(lot.quantityRemaining, SCALES.quantity),
      unitCost: normaliseDecimal(lot.unitCost, SCALES.unitPrice),
      totalCost: normaliseDecimal(lot.totalCost, SCALES.money),
      remainingCost: normaliseDecimal(remainingCost, SCALES.money),
      fxRateToBase: normaliseDecimal(lot.fxRateToBase, SCALES.fx),
      baseUnitCost: normaliseDecimal(lot.baseUnitCost, SCALES.unitPrice),
      baseTotalCost: normaliseDecimal(lot.baseTotalCost, SCALES.money),
      baseRemainingCost: normaliseDecimal(baseRemainingCost, SCALES.money),
      sourceType: lot.sourceType,
    };
  });
}

export function serialiseConsumptions(state: FifoState): LotConsumption[] {
  return state.consumptions.map((consumption) => ({
    id: consumption.id,
    transactionId: consumption.transactionId,
    lotId: consumption.lotId,
    portfolioId: consumption.portfolioId,
    accountId: consumption.accountId,
    assetId: consumption.assetId,
    currency: consumption.currency,
    acquiredDate: consumption.acquiredDate,
    disposedDate: consumption.disposedDate,
    quantity: normaliseDecimal(consumption.quantity, SCALES.quantity),
    costBasis: normaliseDecimal(consumption.costBasis, SCALES.money),
    proceeds: normaliseDecimal(consumption.proceeds, SCALES.money),
    realizedGain: normaliseDecimal(consumption.realizedGain, SCALES.money),
    baseCostBasis: normaliseDecimal(consumption.baseCostBasis, SCALES.money),
    baseProceeds: normaliseDecimal(consumption.baseProceeds, SCALES.money),
    baseRealizedGain: normaliseDecimal(consumption.baseRealizedGain, SCALES.money),
    reason: consumption.reason,
  }));
}
