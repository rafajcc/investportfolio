import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  lte,
  max,
  notExists,
  type SQL,
} from 'drizzle-orm';
import { MAX_TRANSACTIONS_INLINE } from '../../../domain/ledger/limits';
import type { Database } from '../client';
import {
  assetValuations,
  assets,
  auditLog,
  financialAccounts,
  fxRates,
  ledgerWriteGuards,
  portfolios,
  transactions,
  type AssetRow,
  type AssetValuationRow,
  type FinancialAccountRow,
  type FxRateRow,
  type NewAssetRow,
  type NewAssetValuationRow,
  type NewAuditLogRow,
  type NewFinancialAccountRow,
  type NewFxRateRow,
  type NewPortfolioRow,
  type NewTransactionRow,
  type PortfolioRow,
  type TransactionRow,
} from '../schema';

export async function listPortfolios(db: Database, ownerUserId: string): Promise<PortfolioRow[]> {
  return db
    .select()
    .from(portfolios)
    .where(eq(portfolios.ownerUserId, ownerUserId))
    .orderBy(asc(portfolios.name));
}

export async function getPortfolio(db: Database, id: string): Promise<PortfolioRow | undefined> {
  return db.select().from(portfolios).where(eq(portfolios.id, id)).limit(1).get();
}

export async function insertPortfolio(db: Database, value: NewPortfolioRow): Promise<PortfolioRow> {
  const rows = await db.insert(portfolios).values(value).returning();
  const row = rows[0];
  if (!row) {
    throw new Error('Failed to insert portfolio');
  }
  return row;
}

export async function updatePortfolio(
  db: Database,
  id: string,
  value: Partial<NewPortfolioRow>,
): Promise<PortfolioRow | undefined> {
  const rows = await db.update(portfolios).set(value).where(eq(portfolios.id, id)).returning();
  return rows[0];
}

/**
 * Changes the base currency in one conditional UPDATE. The `NOT EXISTS` guards
 * make the emptiness check and the write a single atomic statement, so a
 * transaction or valuation inserted concurrently cannot slip between a read and
 * the update. Returns `undefined` when the portfolio is missing or not empty.
 */
export async function updatePortfolioBaseCurrencyIfEmpty(
  db: Database,
  id: string,
  baseCurrency: string,
  nowIso: string,
): Promise<PortfolioRow | undefined> {
  const rows = await db
    .update(portfolios)
    .set({ baseCurrency, updatedAt: nowIso })
    .where(
      and(
        eq(portfolios.id, id),
        notExists(
          db.select({ one: count() }).from(transactions).where(eq(transactions.portfolioId, id)),
        ),
        notExists(
          db
            .select({ one: count() })
            .from(assetValuations)
            .where(eq(assetValuations.portfolioId, id)),
        ),
      ),
    )
    .returning();
  return rows[0];
}

export async function listAccounts(
  db: Database,
  portfolioId: string,
): Promise<FinancialAccountRow[]> {
  return db
    .select()
    .from(financialAccounts)
    .where(eq(financialAccounts.portfolioId, portfolioId))
    .orderBy(asc(financialAccounts.name));
}

export async function getAccount(
  db: Database,
  id: string,
): Promise<FinancialAccountRow | undefined> {
  return db.select().from(financialAccounts).where(eq(financialAccounts.id, id)).limit(1).get();
}

export async function insertAccount(
  db: Database,
  value: NewFinancialAccountRow,
): Promise<FinancialAccountRow> {
  const rows = await db.insert(financialAccounts).values(value).returning();
  const row = rows[0];
  if (!row) {
    throw new Error('Failed to insert financial account');
  }
  return row;
}

export async function updateAccount(
  db: Database,
  id: string,
  value: Partial<NewFinancialAccountRow>,
): Promise<FinancialAccountRow | undefined> {
  const rows = await db
    .update(financialAccounts)
    .set(value)
    .where(eq(financialAccounts.id, id))
    .returning();
  return rows[0];
}

/**
 * Updates account fields only while the account has no ledger rows. Used for the
 * currency, which is part of the historical cash identity: the emptiness check
 * and the write are one conditional UPDATE, so a concurrent transaction cannot
 * slip between them.
 */
export async function updateAccountIfNoTransactions(
  db: Database,
  id: string,
  value: Partial<NewFinancialAccountRow>,
): Promise<FinancialAccountRow | undefined> {
  const rows = await db
    .update(financialAccounts)
    .set(value)
    .where(
      and(
        eq(financialAccounts.id, id),
        notExists(
          db.select({ one: count() }).from(transactions).where(eq(transactions.accountId, id)),
        ),
      ),
    )
    .returning();
  return rows[0];
}

export async function countAccountTransactions(db: Database, accountId: string): Promise<number> {
  const row = await db
    .select({ value: count() })
    .from(transactions)
    .where(eq(transactions.accountId, accountId))
    .get();
  return row?.value ?? 0;
}

export async function listAssets(db: Database): Promise<AssetRow[]> {
  return db.select().from(assets).orderBy(asc(assets.name));
}

export async function getAsset(db: Database, id: string): Promise<AssetRow | undefined> {
  return db.select().from(assets).where(eq(assets.id, id)).limit(1).get();
}

export async function findAssetByIsin(db: Database, isin: string): Promise<AssetRow | undefined> {
  return db.select().from(assets).where(eq(assets.isin, isin)).limit(1).get();
}

export async function insertAsset(db: Database, value: NewAssetRow): Promise<AssetRow> {
  const rows = await db.insert(assets).values(value).returning();
  const row = rows[0];
  if (!row) {
    throw new Error('Failed to insert asset');
  }
  return row;
}

export async function updateAsset(
  db: Database,
  id: string,
  value: Partial<NewAssetRow>,
): Promise<AssetRow | undefined> {
  const rows = await db.update(assets).set(value).where(eq(assets.id, id)).returning();
  return rows[0];
}

export interface TransactionFilters {
  readonly assetId?: string;
  readonly accountId?: string;
  readonly type?: string;
  readonly from?: string;
  readonly to?: string;
  readonly limit?: number;
  readonly offset?: number;
}

function transactionConditions(portfolioId: string, filters: TransactionFilters): SQL[] {
  const conditions: SQL[] = [eq(transactions.portfolioId, portfolioId)];
  if (filters.assetId) {
    conditions.push(eq(transactions.assetId, filters.assetId));
  }
  if (filters.accountId) {
    conditions.push(eq(transactions.accountId, filters.accountId));
  }
  if (filters.type) {
    conditions.push(eq(transactions.type, filters.type));
  }
  if (filters.from) {
    conditions.push(gte(transactions.tradeDate, filters.from));
  }
  if (filters.to) {
    conditions.push(lte(transactions.tradeDate, filters.to));
  }
  return conditions;
}

export async function listTransactions(
  db: Database,
  portfolioId: string,
  filters: TransactionFilters = {},
): Promise<TransactionRow[]> {
  return db
    .select()
    .from(transactions)
    .where(and(...transactionConditions(portfolioId, filters)))
    .orderBy(desc(transactions.tradeDate), desc(transactions.createdAt), desc(transactions.id))
    .limit(filters.limit ?? 500)
    .offset(filters.offset ?? 0);
}

export interface TransactionCorrectionLink {
  readonly id: string;
  readonly correctionOf: string;
}

/**
 * Resolves the adjustment rows that correct a page of transactions. This keeps
 * the correction relationship visible in the API without loading the full
 * ledger into the browser.
 */
export async function listCorrectionsForTransactions(
  db: Database,
  portfolioId: string,
  transactionIds: readonly string[],
): Promise<TransactionCorrectionLink[]> {
  if (transactionIds.length === 0) {
    return [];
  }
  const rows = await db
    .select({ id: transactions.id, correctionOf: transactions.correctionOf })
    .from(transactions)
    .where(
      and(
        eq(transactions.portfolioId, portfolioId),
        inArray(transactions.correctionOf, [...transactionIds]),
      ),
    )
    .orderBy(asc(transactions.createdAt), asc(transactions.id));

  return rows.flatMap((row) =>
    row.correctionOf ? [{ id: row.id, correctionOf: row.correctionOf }] : [],
  );
}

/**
 * Dividend reporting reads the ledger directly; it is a projection, not a
 * second dividend ledger. The extra row lets the caller detect an unbounded
 * summary instead of silently truncating it.
 */
export async function listDividendTransactions(
  db: Database,
  portfolioId: string,
): Promise<TransactionRow[]> {
  return db
    .select()
    .from(transactions)
    .where(and(eq(transactions.portfolioId, portfolioId), eq(transactions.type, 'DIVIDEND')))
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt), asc(transactions.id))
    .limit(MAX_TRANSACTIONS_INLINE + 1);
}

/** Append-only ADJUSTMENT rows that correct the supplied dividends. */
export async function listDividendCorrections(
  db: Database,
  portfolioId: string,
  dividendIds: readonly string[],
): Promise<TransactionRow[]> {
  if (dividendIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.portfolioId, portfolioId),
        eq(transactions.type, 'ADJUSTMENT'),
        inArray(transactions.correctionOf, [...dividendIds]),
      ),
    )
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt), asc(transactions.id))
    .limit(MAX_TRANSACTIONS_INLINE + 1);
}

export async function listTransactionsForReplay(
  db: Database,
  portfolioId: string,
  asOf?: string,
): Promise<TransactionRow[]> {
  const conditions: SQL[] = [eq(transactions.portfolioId, portfolioId)];
  if (asOf) {
    conditions.push(lte(transactions.tradeDate, asOf));
  }

  // Fetch one extra row so the domain can distinguish "at the limit" from
  // "over the limit" without ever loading an unbounded ledger.
  return db
    .select()
    .from(transactions)
    .where(and(...conditions))
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt), asc(transactions.id))
    .limit(MAX_TRANSACTIONS_INLINE + 1);
}

export async function countPortfolioLedgerRows(
  db: Database,
  portfolioId: string,
): Promise<{ transactions: number; valuations: number }> {
  const transactionRow = await db
    .select({ value: count() })
    .from(transactions)
    .where(eq(transactions.portfolioId, portfolioId))
    .get();
  const valuationRow = await db
    .select({ value: count() })
    .from(assetValuations)
    .where(eq(assetValuations.portfolioId, portfolioId))
    .get();

  return {
    transactions: transactionRow?.value ?? 0,
    valuations: valuationRow?.value ?? 0,
  };
}

export async function getLedgerVersion(db: Database, portfolioId: string): Promise<number> {
  const row = await db
    .select({ version: max(ledgerWriteGuards.version) })
    .from(ledgerWriteGuards)
    .where(eq(ledgerWriteGuards.portfolioId, portfolioId))
    .get();
  return row?.version ?? 0;
}

export async function getTransaction(
  db: Database,
  portfolioId: string,
  id: string,
): Promise<TransactionRow | undefined> {
  return db
    .select()
    .from(transactions)
    .where(and(eq(transactions.portfolioId, portfolioId), eq(transactions.id, id)))
    .limit(1)
    .get();
}

export async function getTransactionByExternalRef(
  db: Database,
  portfolioId: string,
  externalRef: string,
): Promise<TransactionRow | undefined> {
  return db
    .select()
    .from(transactions)
    .where(
      and(eq(transactions.portfolioId, portfolioId), eq(transactions.externalRef, externalRef)),
    )
    .limit(1)
    .get();
}

export async function insertTransaction(
  db: Database,
  value: NewTransactionRow,
): Promise<TransactionRow> {
  const rows = await db.insert(transactions).values(value).returning();
  const row = rows[0];
  if (!row) {
    throw new Error('Failed to insert transaction');
  }
  return row;
}

/**
 * Appends the transaction, claims the next ledger version and records the audit
 * event in one D1 batch. D1 executes a batch as one implicit transaction: if the
 * guard loses the race or the audit insert fails, the transaction insert is
 * rolled back too. The caller validates again against the new version before
 * retrying, so concurrent oversells surface as INSUFFICIENT_LOTS rather than a
 * double insert, and a failed audit never leaves a financial row behind.
 */
export async function insertTransactionGuarded(
  db: Database,
  portfolioId: string,
  expectedVersion: number,
  value: NewTransactionRow,
  audit: NewAuditLogRow,
  nowIso: string,
): Promise<TransactionRow> {
  const [, inserted] = await db.batch([
    db.insert(ledgerWriteGuards).values({
      portfolioId,
      version: expectedVersion + 1,
      createdAt: nowIso,
    }),
    db.insert(transactions).values(value).returning(),
    db.insert(auditLog).values(audit),
  ] as const);

  const row = inserted[0];
  if (!row) {
    throw new Error('Failed to insert guarded transaction');
  }
  return row;
}

export async function listValuations(
  db: Database,
  portfolioId: string,
  asOf?: string,
): Promise<AssetValuationRow[]> {
  const conditions: SQL[] = [eq(assetValuations.portfolioId, portfolioId)];
  if (asOf) {
    conditions.push(lte(assetValuations.valuationDate, asOf));
  }

  return db
    .select()
    .from(assetValuations)
    .where(and(...conditions))
    .orderBy(
      asc(assetValuations.assetId),
      desc(assetValuations.valuationDate),
      desc(assetValuations.createdAt),
    );
}

export async function getValuation(
  db: Database,
  portfolioId: string,
  assetId: string,
  valuationDate: string,
): Promise<AssetValuationRow | undefined> {
  return db
    .select()
    .from(assetValuations)
    .where(
      and(
        eq(assetValuations.portfolioId, portfolioId),
        eq(assetValuations.assetId, assetId),
        eq(assetValuations.valuationDate, valuationDate),
      ),
    )
    .limit(1)
    .get();
}

export async function insertValuation(
  db: Database,
  value: NewAssetValuationRow,
  audit: NewAuditLogRow,
): Promise<AssetValuationRow> {
  const [rows] = await db.batch([
    db.insert(assetValuations).values(value).returning(),
    db.insert(auditLog).values(audit),
  ] as const);
  const row = rows[0];
  if (!row) {
    throw new Error('Failed to insert valuation');
  }
  return row;
}

export async function updateValuation(
  db: Database,
  id: string,
  value: Partial<NewAssetValuationRow>,
  audit: NewAuditLogRow,
): Promise<AssetValuationRow | undefined> {
  const [rows] = await db.batch([
    db.update(assetValuations).set(value).where(eq(assetValuations.id, id)).returning(),
    db.insert(auditLog).values(audit),
  ] as const);
  return rows[0];
}

export async function listFxRates(
  db: Database,
  portfolioId: string,
  filters: { fromCurrency?: string; toCurrency?: string } = {},
): Promise<FxRateRow[]> {
  const conditions: SQL[] = [eq(fxRates.portfolioId, portfolioId)];
  if (filters.fromCurrency) conditions.push(eq(fxRates.fromCurrency, filters.fromCurrency));
  if (filters.toCurrency) conditions.push(eq(fxRates.toCurrency, filters.toCurrency));
  return db
    .select()
    .from(fxRates)
    .where(and(...conditions))
    .orderBy(desc(fxRates.rateDate), desc(fxRates.createdAt));
}

export async function getFxRate(
  db: Database,
  portfolioId: string,
  fromCurrency: string,
  toCurrency: string,
  rateDate: string,
): Promise<FxRateRow | undefined> {
  return db
    .select()
    .from(fxRates)
    .where(
      and(
        eq(fxRates.portfolioId, portfolioId),
        eq(fxRates.fromCurrency, fromCurrency),
        eq(fxRates.toCurrency, toCurrency),
        eq(fxRates.rateDate, rateDate),
      ),
    )
    .limit(1)
    .get();
}

export async function insertFxRate(
  db: Database,
  value: NewFxRateRow,
  audit: NewAuditLogRow,
): Promise<FxRateRow> {
  const [rows] = await db.batch([
    db.insert(fxRates).values(value).returning(),
    db.insert(auditLog).values(audit),
  ] as const);
  const row = rows[0];
  if (!row) throw new Error('Failed to insert FX rate');
  return row;
}

export async function updateFxRate(
  db: Database,
  id: string,
  value: Partial<NewFxRateRow>,
  audit: NewAuditLogRow,
): Promise<FxRateRow | undefined> {
  const [rows] = await db.batch([
    db.update(fxRates).set(value).where(eq(fxRates.id, id)).returning(),
    db.insert(auditLog).values(audit),
  ] as const);
  return rows[0];
}

export async function insertAudit(
  db: Database,
  value: typeof auditLog.$inferInsert,
): Promise<void> {
  await db.insert(auditLog).values(value);
}
