import { and, asc, desc, eq, gte, lte, type SQL } from 'drizzle-orm';
import type { Database } from '../client';
import {
  assetValuations,
  assets,
  auditLog,
  financialAccounts,
  portfolios,
  transactions,
  type AssetRow,
  type AssetValuationRow,
  type FinancialAccountRow,
  type NewAssetRow,
  type NewAssetValuationRow,
  type NewFinancialAccountRow,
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
    .limit(filters.limit ?? 500);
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

  return db
    .select()
    .from(transactions)
    .where(and(...conditions))
    .orderBy(asc(transactions.tradeDate), asc(transactions.createdAt), asc(transactions.id));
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
): Promise<AssetValuationRow> {
  const rows = await db.insert(assetValuations).values(value).returning();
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
): Promise<AssetValuationRow | undefined> {
  const rows = await db
    .update(assetValuations)
    .set(value)
    .where(eq(assetValuations.id, id))
    .returning();
  return rows[0];
}

export async function insertAudit(
  db: Database,
  value: typeof auditLog.$inferInsert,
): Promise<void> {
  await db.insert(auditLog).values(value);
}
