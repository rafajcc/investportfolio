import { DomainError } from '../domain/errors';
import { assertIsoDate } from '../domain/dates';
import { newId } from '../domain/ids';
import type { LedgerTransaction, TransactionType } from '../domain/ledger/types';
import { replayLedger } from '../domain/ledger/replay';
import { prepareTransaction, type TransactionInput } from '../domain/ledger/transaction';
import {
  normaliseDecimal,
  parseDecimal,
  parseScaledDecimal,
  SCALES,
  type Decimal,
} from '../domain/money/decimal';
import type { Database } from '../infrastructure/db/client';
import {
  getAsset,
  getLedgerVersion,
  getPortfolio,
  getTransaction,
  getTransactionByExternalRef,
  insertTransactionGuarded,
  listAccounts,
  listAssets,
  listCorrectionsForTransactions,
  listTransactions,
  listTransactionsForReplay,
  listValuations,
  type TransactionFilters,
} from '../infrastructure/db/repositories/finance-repository';
import type { AssetRow, NewAuditLogRow, TransactionRow } from '../infrastructure/db/schema';
import type { LedgerSnapshot, PortfolioEvolutionPoint } from '../shared/finance-contracts';
import { requireOwnedPortfolio, requirePortfolioAccount } from './access';
import { latestValuationsByAsset, mapLedgerSnapshot, toTransaction } from './mappers';

export interface CreateTransactionInput extends Omit<TransactionInput, 'type'> {
  type: TransactionType;
  accountId: string;
  assetId?: string | null;
  tradeDate: string;
}

export interface CorrectionInput {
  tradeDate?: string;
  quantity?: string | null;
  unitPrice?: string | null;
  grossAmount?: string | null;
  commission?: string | null;
  taxes?: string | null;
  withholdingTax?: string | null;
  cashEffect?: string | null;
  note?: string | null;
}

function rowToDomain(row: TransactionRow): LedgerTransaction {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    accountId: row.accountId,
    assetId: row.assetId,
    type: row.type as TransactionType,
    tradeDate: row.tradeDate,
    settlementDate: row.settlementDate,
    quantity: row.quantity,
    unitPrice: row.unitPrice,
    grossAmount: row.grossAmount,
    commission: row.commission,
    taxes: row.taxes,
    withholdingTax: row.withholdingTax,
    cashEffect: row.cashEffect,
    currency: row.currency,
    fxRateToBase: row.fxRateToBase,
    fxRateDate: row.fxRateDate,
    fxTargetCurrency: row.fxTargetCurrency,
    fxTargetAmount: row.fxTargetAmount,
    fxRate: row.fxRate,
    baseCurrency: row.baseCurrency,
    note: row.note,
    externalRef: row.externalRef,
    correctionOf: row.correctionOf,
    createdAt: row.createdAt,
  };
}

async function loadAssetIfPresent(
  db: Database,
  assetId: string | null | undefined,
): Promise<AssetRow | undefined> {
  if (!assetId) {
    return undefined;
  }
  const asset = await getAsset(db, assetId);
  if (!asset) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }
  return asset;
}

function assertAssetCurrency(
  type: TransactionType,
  asset: AssetRow | undefined,
  currency: string,
  hasQuantity: boolean,
): void {
  if (!asset) {
    return;
  }
  if (
    (type === 'BUY' || type === 'SELL' || (type === 'ADJUSTMENT' && hasQuantity)) &&
    asset.quoteCurrency !== currency
  ) {
    throw new DomainError(
      'CURRENCY_MISMATCH',
      'Asset transactions must use the asset quote currency.',
    );
  }
}

async function validateAgainstLedger(
  db: Database,
  portfolioId: string,
  transaction: LedgerTransaction,
): Promise<void> {
  const existing = await listTransactionsForReplay(db, portfolioId);
  replayLedger([...existing.map(rowToDomain), transaction]);
}

const LEDGER_WRITE_ATTEMPTS = 3;

/**
 * D1 surfaces a duplicate `(portfolio_id, external_ref)` as a UNIQUE constraint
 * failure. The message is matched (including wrapped causes) so an idempotent
 * retry can return the originally stored transaction instead of a 500.
 */
function isExternalRefConflict(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && !seen.has(current)) {
    seen.add(current);
    const message = current instanceof Error ? current.message : String(current);
    if (/unique constraint failed/iu.test(message) && /external_ref/iu.test(message)) {
      return true;
    }
    current = current instanceof Error ? (current as Error & { cause?: unknown }).cause : undefined;
  }
  return false;
}

/**
 * An external reference is an idempotency key: retrying the same write returns
 * the stored transaction. Reusing a reference for a different payload is a
 * client error, not a silent overwrite or a second ledger entry.
 */
function reuseExistingTransaction(
  existing: TransactionRow,
  transaction: LedgerTransaction,
): TransactionRow {
  const sameRequest =
    existing.type === transaction.type &&
    existing.accountId === transaction.accountId &&
    (existing.assetId ?? null) === (transaction.assetId ?? null) &&
    existing.tradeDate === transaction.tradeDate &&
    existing.quantity === transaction.quantity &&
    existing.unitPrice === transaction.unitPrice &&
    existing.grossAmount === transaction.grossAmount &&
    existing.commission === transaction.commission &&
    existing.taxes === transaction.taxes &&
    existing.withholdingTax === transaction.withholdingTax &&
    existing.cashEffect === transaction.cashEffect &&
    existing.currency === transaction.currency;

  if (!sameRequest) {
    throw new DomainError(
      'CONFLICT',
      'A transaction with this external reference already exists with different values.',
    );
  }
  return existing;
}

/**
 * Validates against a versioned ledger snapshot and appends atomically. If
 * another writer claimed the version between the read and the batch, the
 * transaction is re-validated against the new ledger; this makes concurrent
 * oversells fail with their real domain error instead of double-inserting.
 */
async function appendValidatedTransaction(
  db: Database,
  portfolioId: string,
  transaction: LedgerTransaction,
  audit: NewAuditLogRow,
  nowIso: string,
): Promise<TransactionRow> {
  for (let attempt = 0; attempt < LEDGER_WRITE_ATTEMPTS; attempt += 1) {
    const portfolio = await getPortfolio(db, portfolioId);
    if (!portfolio || portfolio.baseCurrency !== transaction.baseCurrency) {
      throw new DomainError(
        'CONFLICT',
        'The portfolio base currency changed while the transaction was being validated; retry the request.',
      );
    }

    const expectedVersion = await getLedgerVersion(db, portfolioId);
    await validateAgainstLedger(db, portfolioId, transaction);

    try {
      return await insertTransactionGuarded(
        db,
        portfolioId,
        expectedVersion,
        transaction,
        audit,
        nowIso,
      );
    } catch (error) {
      if (transaction.externalRef && isExternalRefConflict(error)) {
        const existing = await getTransactionByExternalRef(
          db,
          portfolioId,
          transaction.externalRef,
        );
        if (existing) {
          return reuseExistingTransaction(existing, transaction);
        }
      }
      const currentVersion = await getLedgerVersion(db, portfolioId);
      if (currentVersion <= expectedVersion) {
        throw error;
      }
      // Another writer won the version. Retry with a fresh validation.
    }
  }

  throw new DomainError(
    'CONFLICT',
    'The ledger changed repeatedly while the transaction was being validated; retry the request.',
  );
}

export async function createTransaction(
  db: Database,
  userId: string,
  portfolioId: string,
  input: CreateTransactionInput,
  nowIso: string,
) {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  if (portfolio.isArchived) {
    throw new DomainError('CONFLICT', 'Cannot add transactions to an archived portfolio.');
  }
  if (input.type === 'ADJUSTMENT') {
    throw new DomainError(
      'INVALID_CORRECTION',
      'ADJUSTMENT transactions must be created through the dedicated correction endpoint.',
    );
  }

  const account = await requirePortfolioAccount(db, portfolioId, input.accountId);
  if (account.isArchived) {
    throw new DomainError('CONFLICT', 'Cannot add transactions to an archived financial account.');
  }
  const asset = await loadAssetIfPresent(db, input.assetId);

  if ((input.type === 'BUY' || input.type === 'SELL') && !asset) {
    throw new DomainError('VALIDATION_ERROR', 'Buy and sell transactions require an asset.');
  }
  if (input.correctionOf) {
    throw new DomainError(
      'INVALID_CORRECTION',
      'Only an ADJUSTMENT transaction can reference a corrected transaction.',
    );
  }

  const tradeDate = assertIsoDate(input.tradeDate, 'trade date');
  const prepared = prepareTransaction(
    {
      type: input.type,
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      grossAmount: input.grossAmount,
      commission: input.commission,
      taxes: input.taxes,
      withholdingTax: input.withholdingTax,
      cashEffect: input.cashEffect,
      currency: input.currency,
      fxRateToBase: input.fxRateToBase,
      fxRateDate: input.fxRateDate,
      fxTargetCurrency: input.fxTargetCurrency,
      fxTargetAmount: input.fxTargetAmount,
      fxRate: input.fxRate,
      settlementDate: input.settlementDate,
      note: input.note,
      externalRef: input.externalRef,
      correctionOf: input.correctionOf,
    },
    { tradeDate, baseCurrency: portfolio.baseCurrency },
  );

  assertAssetCurrency(
    prepared.type,
    asset,
    prepared.currency,
    prepared.quantity !== null && prepared.quantity !== '0',
  );

  const transaction: LedgerTransaction = {
    id: newId(),
    portfolioId,
    accountId: input.accountId,
    assetId: input.assetId ?? null,
    type: prepared.type,
    tradeDate,
    settlementDate: prepared.settlementDate,
    quantity: prepared.quantity,
    unitPrice: prepared.unitPrice,
    grossAmount: prepared.grossAmount,
    commission: prepared.commission,
    taxes: prepared.taxes,
    withholdingTax: prepared.withholdingTax,
    cashEffect: prepared.cashEffect,
    currency: prepared.currency,
    fxRateToBase: prepared.fxRateToBase,
    fxRateDate: prepared.fxRateDate,
    fxTargetCurrency: prepared.fxTargetCurrency,
    fxTargetAmount: prepared.fxTargetAmount,
    fxRate: prepared.fxRate,
    baseCurrency: portfolio.baseCurrency,
    note: prepared.note,
    externalRef: prepared.externalRef,
    correctionOf: prepared.correctionOf,
    createdAt: nowIso,
  };

  if (transaction.externalRef) {
    const existing = await getTransactionByExternalRef(db, portfolioId, transaction.externalRef);
    if (existing) {
      return toTransaction(reuseExistingTransaction(existing, transaction));
    }
  }

  const audit: NewAuditLogRow = {
    id: newId(),
    userId,
    action: 'transaction.create',
    entityType: 'transaction',
    entityId: transaction.id,
    metadata: JSON.stringify({
      type: prepared.type,
      correctionOf: prepared.correctionOf,
    }),
    createdAt: nowIso,
  };
  const row = await appendValidatedTransaction(db, portfolioId, transaction, audit, nowIso);

  return toTransaction(row);
}

function parseCorrectionQuantity(input: CorrectionInput): Decimal | null {
  const text = input.quantity?.trim();
  if (!text) {
    return null;
  }
  const quantity = parseScaledDecimal(text, SCALES.quantity, 'quantity');
  return quantity.isZero() ? null : quantity;
}

/**
 * The single correction validation path. Quantity corrections are deliberately
 * narrow: only a negative delta against a BUY and a positive delta against a
 * SELL have defined FIFO semantics. Cash-only corrections remain available for
 * any transaction type, but they never touch lots.
 */
function assertCorrectionAllowed(original: TransactionRow, quantity: Decimal | null): void {
  if (original.type === 'ADJUSTMENT') {
    throw new DomainError('INVALID_CORRECTION', 'An adjustment cannot itself be corrected.');
  }
  if (!quantity) {
    return;
  }
  if (quantity.isNegative()) {
    if (original.type !== 'BUY') {
      throw new DomainError(
        'INVALID_CORRECTION',
        'A negative quantity correction is only supported for a BUY transaction.',
      );
    }
    return;
  }
  if (quantity.isPositive()) {
    if (original.type !== 'SELL') {
      throw new DomainError(
        'INVALID_CORRECTION',
        'A positive quantity correction is only supported for reversing a sale.',
      );
    }
    return;
  }
}

/**
 * Records a correction as an append-only ADJUSTMENT delta. The original row is
 * never updated. Quantities are deltas: a negative quantity removes units from
 * the original acquisition, and cashEffect is the signed cash delta.
 */
export async function correctTransaction(
  db: Database,
  userId: string,
  portfolioId: string,
  transactionId: string,
  input: CorrectionInput,
  nowIso: string,
) {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  if (portfolio.isArchived) {
    throw new DomainError('CONFLICT', 'Cannot correct transactions in an archived portfolio.');
  }

  const original = await getTransaction(db, portfolioId, transactionId);
  if (!original) {
    throw new DomainError('NOT_FOUND', 'Transaction to correct was not found.');
  }
  const account = await requirePortfolioAccount(db, portfolioId, original.accountId);
  if (account.isArchived) {
    throw new DomainError(
      'CONFLICT',
      'Cannot correct transactions in an archived financial account.',
    );
  }

  const tradeDate = assertIsoDate(input.tradeDate ?? original.tradeDate, 'trade date');
  if (tradeDate < original.tradeDate) {
    throw new DomainError(
      'INVALID_CORRECTION',
      'A correction cannot predate the original transaction.',
    );
  }

  const correctedQuantity = parseCorrectionQuantity(input);
  assertCorrectionAllowed(original, correctedQuantity);

  const prepared = prepareTransaction(
    {
      type: 'ADJUSTMENT',
      quantity: input.quantity,
      unitPrice: input.unitPrice,
      grossAmount: input.grossAmount,
      commission: input.commission,
      taxes: input.taxes,
      withholdingTax: input.withholdingTax,
      cashEffect: input.cashEffect,
      currency: original.currency,
      fxRateToBase: original.fxRateToBase,
      fxRateDate: original.fxRateDate,
      correctionOf: original.id,
      note: input.note ?? `Correction of ${original.id}`,
    },
    { tradeDate, baseCurrency: portfolio.baseCurrency },
  );

  const transaction: LedgerTransaction = {
    id: newId(),
    portfolioId,
    accountId: original.accountId,
    assetId: original.assetId,
    type: prepared.type,
    tradeDate,
    settlementDate: null,
    quantity: prepared.quantity,
    unitPrice: prepared.unitPrice,
    grossAmount: prepared.grossAmount,
    commission: prepared.commission,
    taxes: prepared.taxes,
    withholdingTax: prepared.withholdingTax,
    cashEffect: prepared.cashEffect,
    currency: prepared.currency,
    fxRateToBase: prepared.fxRateToBase,
    fxRateDate: prepared.fxRateDate,
    fxTargetCurrency: null,
    fxTargetAmount: null,
    fxRate: null,
    baseCurrency: portfolio.baseCurrency,
    note: prepared.note,
    externalRef: null,
    correctionOf: original.id,
    createdAt: nowIso,
  };

  const audit: NewAuditLogRow = {
    id: newId(),
    userId,
    action: 'transaction.correct',
    entityType: 'transaction',
    entityId: transaction.id,
    metadata: JSON.stringify({ correctionOf: original.id }),
    createdAt: nowIso,
  };
  const row = await appendValidatedTransaction(db, portfolioId, transaction, audit, nowIso);

  return toTransaction(row);
}

export async function getTransactions(
  db: Database,
  userId: string,
  portfolioId: string,
  filters: TransactionFilters,
) {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const rows = await listTransactions(db, portfolioId, filters);
  const corrections = await listCorrectionsForTransactions(
    db,
    portfolioId,
    rows.map((row) => row.id),
  );
  const correctedBy = new Map(corrections.map((entry) => [entry.correctionOf, entry.id]));
  return rows.map((row) => toTransaction(row, correctedBy.get(row.id) ?? null));
}

export async function getLedgerSnapshot(
  db: Database,
  userId: string,
  portfolioId: string,
  asOf?: string,
): Promise<LedgerSnapshot> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  if (asOf) {
    assertIsoDate(asOf, 'as-of date');
  }

  const rows = await listTransactionsForReplay(db, portfolioId, asOf);
  const assets = await listAssets(db);
  const accounts = await listAccounts(db, portfolioId);
  const valuations = latestValuationsByAsset(await listValuations(db, portfolioId, asOf));

  const result = replayLedger(rows.map(rowToDomain), { valuations });
  return mapLedgerSnapshot(result, assets, accounts);
}

const MAX_EVOLUTION_POINTS = 24;

/**
 * Evolution is computed at valuation dates, never at arbitrary sample points:
 * those dates are the moments where a user asserted a value. Positions without
 * a valuation remain unpriced and are not assigned an invented market value.
 * This is a read-only projection; nothing is persisted.
 */
export async function getPortfolioEvolution(
  db: Database,
  userId: string,
  portfolioId: string,
): Promise<PortfolioEvolutionPoint[]> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const allValuations = await listValuations(db, portfolioId);
  const dates = [...new Set(allValuations.map((row) => row.valuationDate))]
    .sort()
    .slice(-MAX_EVOLUTION_POINTS);
  const points: PortfolioEvolutionPoint[] = [];

  for (const date of dates) {
    const rows = await listTransactionsForReplay(db, portfolioId, date);
    const valuations = latestValuationsByAsset(await listValuations(db, portfolioId, date));
    const result = replayLedger(rows.map(rowToDomain), { valuations });
    let positionsBaseValue = parseDecimal('0');
    let pricedPositions = 0;
    let unpricedPositions = 0;
    for (const position of result.positions) {
      if (position.quantity === '0') continue;
      if (position.valuation && position.baseUnrealizedResult !== null) {
        positionsBaseValue = positionsBaseValue.plus(
          parseDecimal(position.baseRemainingFifoCost).plus(position.baseUnrealizedResult),
        );
        pricedPositions += 1;
      } else {
        unpricedPositions += 1;
      }
    }
    const cashBaseValue = result.cash.reduce(
      (total, bucket) => total.plus(bucket.baseCostBasis),
      parseDecimal('0'),
    );
    points.push({
      date,
      pricedPositions,
      unpricedPositions,
      positionsBaseValue: normaliseDecimal(positionsBaseValue, SCALES.money),
      cashBaseValue: normaliseDecimal(cashBaseValue, SCALES.money),
      totalBaseValue: normaliseDecimal(positionsBaseValue.plus(cashBaseValue), SCALES.money),
    });
  }

  return points;
}
