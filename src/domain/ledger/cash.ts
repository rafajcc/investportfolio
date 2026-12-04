import { normaliseDecimal, parseDecimal, SCALES, type Decimal } from '../money/decimal';
import { cashMovementsFor } from './transaction';
import type { CashBucket, LedgerTransaction } from './types';

interface WorkingCashBucket {
  portfolioId: string;
  accountId: string;
  currency: string;
  balance: Decimal;
  baseCostBasis: Decimal;
}

export interface CashState {
  readonly buckets: Map<string, WorkingCashBucket>;
}

function bucketKey(accountId: string, currency: string): string {
  return `${accountId}|${currency}`;
}

export function createCashState(): CashState {
  return { buckets: new Map() };
}

function getBucket(state: CashState, transaction: LedgerTransaction, currency: string) {
  const key = bucketKey(transaction.accountId, currency);
  let bucket = state.buckets.get(key);
  if (!bucket) {
    bucket = {
      portfolioId: transaction.portfolioId,
      accountId: transaction.accountId,
      currency,
      balance: parseDecimal('0'),
      baseCostBasis: parseDecimal('0'),
    };
    state.buckets.set(key, bucket);
  }
  return bucket;
}

export function applyTransactionToCash(state: CashState, transaction: LedgerTransaction): void {
  for (const movement of cashMovementsFor(transaction)) {
    const bucket = getBucket(state, transaction, movement.currency);
    const amount = parseDecimal(movement.amount);
    bucket.balance = bucket.balance.plus(amount);

    const fxRateToBase = parseDecimal(transaction.fxRateToBase);
    const isTargetMovement =
      transaction.type === 'FX_CONVERSION' &&
      movement.currency === transaction.fxTargetCurrency &&
      movement.amount === transaction.fxTargetAmount;

    if (isTargetMovement && transaction.fxRate) {
      bucket.baseCostBasis = bucket.baseCostBasis.plus(
        amount.dividedBy(parseDecimal(transaction.fxRate)).times(fxRateToBase),
      );
    } else {
      bucket.baseCostBasis = bucket.baseCostBasis.plus(amount.times(fxRateToBase));
    }
  }
}

export function serialiseCash(state: CashState): CashBucket[] {
  return [...state.buckets.values()]
    .map((bucket) => ({
      portfolioId: bucket.portfolioId,
      accountId: bucket.accountId,
      currency: bucket.currency,
      balance: normaliseDecimal(bucket.balance, SCALES.money),
      baseCostBasis: normaliseDecimal(bucket.baseCostBasis, SCALES.money),
      negative: bucket.balance.isNegative(),
    }))
    .sort(
      (left, right) =>
        left.accountId.localeCompare(right.accountId) ||
        left.currency.localeCompare(right.currency),
    );
}
