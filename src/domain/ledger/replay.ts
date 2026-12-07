import { DomainError } from '../errors';
import type { LedgerReplayResult, LedgerTransaction, PositionValuation } from './types';
import { MAX_TRANSACTIONS_INLINE } from './limits';
import { applyTransactionToCash, createCashState, serialiseCash } from './cash';
import {
  applyTransactionToLots,
  createFifoState,
  serialiseConsumptions,
  serialiseLots,
} from './fifo';
import { buildAccountPositions, consolidatePositions } from './positions';
import { parseDecimal } from '../money/decimal';

export interface ReplayOptions {
  /** Optional valuations keyed by asset id. The engine never invents a price. */
  readonly valuations?: Record<string, PositionValuation>;
}

export function sortLedgerTransactions(
  transactions: readonly LedgerTransaction[],
): LedgerTransaction[] {
  return [...transactions].sort(
    (left, right) =>
      left.tradeDate.localeCompare(right.tradeDate) ||
      left.createdAt.localeCompare(right.createdAt) ||
      left.id.localeCompare(right.id),
  );
}

/**
 * Rebuilds FIFO lots, cash buckets, realized gains and positions from the
 * authoritative append-only ledger. Nothing derived is persisted.
 */
export function replayLedger(
  transactions: readonly LedgerTransaction[],
  options: ReplayOptions = {},
): LedgerReplayResult {
  if (transactions.length > MAX_TRANSACTIONS_INLINE) {
    throw new DomainError(
      'LIMIT_EXCEEDED',
      `A single ledger replay is limited to ${MAX_TRANSACTIONS_INLINE} transactions; narrow the date range.`,
      { limit: MAX_TRANSACTIONS_INLINE, requested: transactions.length },
    );
  }

  const ordered = sortLedgerTransactions(transactions);
  const fifoState = createFifoState();
  const cashState = createCashState();

  for (const transaction of ordered) {
    applyTransactionToLots(fifoState, transaction);
    applyTransactionToCash(cashState, transaction);
  }

  const lots = serialiseLots(fifoState);
  const consumptions = serialiseConsumptions(fifoState);
  const cash = serialiseCash(cashState);
  const valuations = options.valuations ?? {};
  const accountPositions = buildAccountPositions(lots, consumptions, valuations);
  const positions = consolidatePositions(accountPositions, valuations);

  const warnings: string[] = [];
  for (const bucket of cash) {
    if (bucket.negative) {
      warnings.push(
        `Negative cash in account ${bucket.accountId} (${bucket.currency}); brokers may allow borrowing, review the ledger.`,
      );
    }
  }
  for (const position of positions) {
    if (parseDecimal(position.quantity).isPositive() && !position.valuation) {
      warnings.push(
        `No valuation supplied for asset ${position.assetId}; unrealized result is not fabricated.`,
      );
    }
  }

  return {
    transactions: ordered,
    lots,
    consumptions,
    cash,
    positions,
    accountPositions,
    warnings,
  };
}
