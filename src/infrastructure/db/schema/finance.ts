import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { users } from './auth';

/**
 * Portfolio scope. Every financial row is reachable from a portfolio owned by
 * the single application user. Portfolios are archived, never deleted.
 */
export const portfolios = sqliteTable(
  'portfolios',
  {
    id: text('id').primaryKey(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    baseCurrency: text('base_currency').notNull().default('EUR'),
    fiscalYearStart: text('fiscal_year_start').notNull().default('01-01'),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_portfolios_owner').on(table.ownerUserId),
    check('portfolios_archived_check', sql`${table.isArchived} in (0, 1)`),
  ],
);

/**
 * Serialises ledger writes with a database-enforced version per portfolio.
 * A writer inserts the next version and its transaction in one D1 batch; a
 * concurrent writer using the same expected version hits the composite primary
 * key, so the whole batch is rolled back atomically.
 */
export const ledgerWriteGuards = sqliteTable(
  'ledger_write_guards',
  {
    portfolioId: text('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.portfolioId, table.version] })],
);

/**
 * A broker, bank, pension provider or cash account. Cash balances are derived
 * per (account, currency); this table only records the account identity.
 */
export const financialAccounts = sqliteTable(
  'financial_accounts',
  {
    id: text('id').primaryKey(),
    portfolioId: text('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    institution: text('institution'),
    accountType: text('account_type').notNull().default('broker'),
    currency: text('currency').notNull().default('EUR'),
    externalRef: text('external_ref'),
    isArchived: integer('is_archived', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_accounts_portfolio').on(table.portfolioId),
    check(
      'financial_accounts_type_check',
      sql`${table.accountType} in ('broker', 'bank', 'cash', 'pension', 'other')`,
    ),
    check('financial_accounts_archived_check', sql`${table.isArchived} in (0, 1)`),
  ],
);

/**
 * Extensible global asset catalog. Stocks, ETFs and mutual funds are the first
 * supported kinds; the list deliberately leaves room for pensions, deposits,
 * physical gold and other wealth assets without a schema migration.
 */
export const assets = sqliteTable(
  'assets',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    assetType: text('asset_type').notNull(),
    ticker: text('ticker'),
    isin: text('isin'),
    market: text('market'),
    country: text('country'),
    quoteCurrency: text('quote_currency').notNull().default('EUR'),
    sector: text('sector'),
    industry: text('industry'),
    isManualValuation: integer('is_manual_valuation', { mode: 'boolean' }).notNull().default(false),
    isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
    notes: text('notes'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    // SQLite treats NULL values as distinct, so multiple assets without an ISIN
    // are allowed while a present ISIN is globally unique.
    uniqueIndex('assets_isin_unique').on(table.isin),
    index('idx_assets_type').on(table.assetType),
    index('idx_assets_ticker').on(table.ticker),
    check(
      'assets_type_check',
      sql`${table.assetType} in ('stock', 'etf', 'mutual_fund', 'bond', 'cash', 'pension', 'deposit', 'physical_gold', 'real_estate', 'other')`,
    ),
    check('assets_manual_valuation_check', sql`${table.isManualValuation} in (0, 1)`),
    check('assets_active_check', sql`${table.isActive} in (0, 1)`),
  ],
);

/**
 * Append-only ledger. No application code updates or deletes these rows.
 * Corrections are ADJUSTMENT rows with a correction_of reference to the
 * original transaction. cash_effect is the signed, authoritative movement in
 * `currency`; FX conversions additionally credit fx_target_amount in
 * fx_target_currency.
 */
export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    portfolioId: text('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    accountId: text('account_id')
      .notNull()
      .references(() => financialAccounts.id, { onDelete: 'restrict' }),
    assetId: text('asset_id').references(() => assets.id, { onDelete: 'restrict' }),
    type: text('type').notNull(),
    tradeDate: text('trade_date').notNull(),
    settlementDate: text('settlement_date'),

    quantity: text('quantity'),
    unitPrice: text('unit_price'),
    grossAmount: text('gross_amount').notNull().default('0'),
    commission: text('commission').notNull().default('0'),
    taxes: text('taxes').notNull().default('0'),
    withholdingTax: text('withholding_tax').notNull().default('0'),
    cashEffect: text('cash_effect').notNull(),

    currency: text('currency').notNull(),
    fxRateToBase: text('fx_rate_to_base').notNull().default('1'),
    fxRateDate: text('fx_rate_date').notNull(),
    fxTargetCurrency: text('fx_target_currency'),
    fxTargetAmount: text('fx_target_amount'),
    fxRate: text('fx_rate'),

    baseCurrency: text('base_currency').notNull(),
    note: text('note'),
    externalRef: text('external_ref'),
    correctionOf: text('correction_of'),
    createdAt: text('created_at').notNull(),
    createdBy: text('created_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('idx_tx_portfolio_date').on(table.portfolioId, table.tradeDate, table.id),
    index('idx_tx_account_date').on(table.accountId, table.tradeDate, table.id),
    index('idx_tx_asset_date').on(table.assetId, table.tradeDate, table.id),
    index('idx_tx_correction').on(table.correctionOf),
    uniqueIndex('transactions_external_ref_unique').on(table.portfolioId, table.externalRef),
    check(
      'transactions_type_check',
      sql`${table.type} in ('BUY', 'SELL', 'DIVIDEND', 'DEPOSIT', 'WITHDRAWAL', 'FEE', 'TAX', 'FX_CONVERSION', 'ADJUSTMENT')`,
    ),
  ],
);

/**
 * User-asserted manual valuations. There is no market-data provider in Phase 1;
 * a unit price entered here is the only source of an unrealized result. The
 * historical FX rate used for the base-currency value is preserved on the row.
 */
export const assetValuations = sqliteTable(
  'asset_valuations',
  {
    id: text('id').primaryKey(),
    portfolioId: text('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    assetId: text('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    valuationDate: text('valuation_date').notNull(),
    /**
     * `unit` means quantity × unit price; `total` means the user asserted the
     * value of the whole position. Total values are asset-level assertions and
     * are never allocated across accounts.
     */
    valuationKind: text('valuation_kind', { enum: ['unit', 'total'] })
      .notNull()
      .default('unit'),
    unitPrice: text('unit_price'),
    totalValue: text('total_value'),
    currency: text('currency').notNull(),
    fxRateToBase: text('fx_rate_to_base').notNull().default('1'),
    note: text('note'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('asset_valuations_unique').on(
      table.portfolioId,
      table.assetId,
      table.valuationDate,
    ),
    index('idx_valuations_portfolio_date').on(table.portfolioId, table.valuationDate),
    check('asset_valuations_kind_check', sql`${table.valuationKind} in ('unit', 'total')`),
    check(
      'asset_valuations_value_check',
      sql`(
        (${table.valuationKind} = 'unit' AND ${table.unitPrice} IS NOT NULL AND ${table.totalValue} IS NULL)
        OR (${table.valuationKind} = 'total' AND ${table.totalValue} IS NOT NULL AND ${table.unitPrice} IS NULL)
      )`,
    ),
  ],
);

/**
 * User-asserted manual FX rates. They are portfolio-scoped and never fetched
 * from a paid provider. Historical valuations keep the rate they were recorded
 * with; editing a rate here only affects future entries that reuse it.
 */
export const fxRates = sqliteTable(
  'fx_rates',
  {
    id: text('id').primaryKey(),
    portfolioId: text('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    fromCurrency: text('from_currency').notNull(),
    toCurrency: text('to_currency').notNull(),
    rate: text('rate').notNull(),
    rateDate: text('rate_date').notNull(),
    source: text('source').notNull().default('manual'),
    note: text('note'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('fx_rates_unique').on(
      table.portfolioId,
      table.fromCurrency,
      table.toCurrency,
      table.rateDate,
    ),
    index('idx_fx_rates_portfolio_pair').on(
      table.portfolioId,
      table.fromCurrency,
      table.toCurrency,
      table.rateDate,
    ),
    check('fx_rates_currency_check', sql`${table.fromCurrency} <> ${table.toCurrency}`),
    check('fx_rates_source_check', sql`${table.source} = 'manual'`),
  ],
);

/**
 * Append-only audit trail for financial writes. It stores identifiers and a
 * non-sensitive metadata payload, never amounts or secrets.
 */
export const auditLog = sqliteTable(
  'audit_log',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    metadata: text('metadata'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_audit_entity').on(table.entityType, table.entityId, table.createdAt)],
);

export type PortfolioRow = typeof portfolios.$inferSelect;
export type NewPortfolioRow = typeof portfolios.$inferInsert;
export type FinancialAccountRow = typeof financialAccounts.$inferSelect;
export type NewFinancialAccountRow = typeof financialAccounts.$inferInsert;
export type AssetRow = typeof assets.$inferSelect;
export type NewAssetRow = typeof assets.$inferInsert;
export type TransactionRow = typeof transactions.$inferSelect;
export type NewTransactionRow = typeof transactions.$inferInsert;
export type AssetValuationRow = typeof assetValuations.$inferSelect;
export type NewAssetValuationRow = typeof assetValuations.$inferInsert;
export type FxRateRow = typeof fxRates.$inferSelect;
export type NewFxRateRow = typeof fxRates.$inferInsert;
export type AuditLogRow = typeof auditLog.$inferSelect;
export type NewAuditLogRow = typeof auditLog.$inferInsert;
