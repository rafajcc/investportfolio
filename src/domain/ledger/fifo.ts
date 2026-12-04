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
  sequence: number;
}

export function createFifoState(): FifoState {
  return { lots: [], consumptions: [], sequence: 0 };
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
  netProceeds: Decimal,
  reason: 'sale' | 'adjustment',
): void {
  if (!quantity.isPositive()) {
    throw new DomainError('INVALID_QUANTITY', 'Disposal quantity must be positive.');
  }

  const eligible = state.lots.filter(
    (lot) =>
      lot.accountId === transaction.accountId &&
      lot.assetId === assetId &&
      lot.quantityRemaining.isPositive(),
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

  const proceeds = allocateDecimals(
    netProceeds,
    takes.map((entry) => entry.quantity),
    SCALES.money,
  );
  const sellFx = parseDecimal(transaction.fxRateToBase);

  takes.forEach((entry, index) => {
    const { lot, quantity: take } = entry;
    const proceedsAllocation = proceeds[index]!;
    const costAllocation = take.times(lot.unitCost);
    const baseCostAllocation = take.times(lot.baseUnitCost);
    const baseProceedsAllocation = proceedsAllocation.times(sellFx);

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

export function applyTransactionToLots(state: FifoState, transaction: LedgerTransaction): void {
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

  if (transaction.type === 'ADJUSTMENT' && transaction.assetId && transaction.quantity) {
    const quantity = parseDecimal(transaction.quantity);
    if (quantity.isZero()) {
      return;
    }

    if (quantity.isPositive()) {
      const cost = parseDecimal(transaction.grossAmount)
        .plus(parseDecimal(transaction.commission))
        .plus(parseDecimal(transaction.taxes));
      createLot(state, transaction, transaction.assetId, quantity, cost, 'ADJUSTMENT');
      return;
    }

    consumeLots(
      state,
      transaction,
      transaction.assetId,
      quantity.abs(),
      new Decimal(0),
      'adjustment',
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
