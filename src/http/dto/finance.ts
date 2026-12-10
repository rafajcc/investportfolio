import { z } from 'zod';
import {
  ACCOUNT_TYPES,
  ASSET_TYPES,
  LEDGER_TRANSACTION_TYPES,
} from '../../shared/finance-contracts';

const decimalString = z
  .string()
  .trim()
  .min(1, 'A decimal value is required.')
  .max(64, 'Decimal value is too long.')
  .regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u, 'Enter a valid decimal value.');

const optionalDecimal = decimalString.nullish();
const dateString = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/u, 'Use the YYYY-MM-DD date format.');
const optionalDate = dateString.nullish();
const currency = z
  .string()
  .trim()
  .regex(/^[A-Za-z]{3}$/u, 'Use a three-letter ISO 4217 currency code.');
const optionalCurrency = currency.nullish();
const optionalText = (max: number) => z.string().trim().max(max).nullish();

export const portfolioIdSchema = z.string().min(1).max(64);

export const createPortfolioSchema = z.object({
  name: z.string().trim().min(1, 'Portfolio name is required.').max(120),
  baseCurrency: currency.optional(),
  fiscalYearStart: z
    .string()
    .trim()
    .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/u, 'Use MM-DD.')
    .optional(),
});

export const updatePortfolioSchema = z
  .object({
    name: z.string().trim().min(1, 'Portfolio name is required.').max(120).optional(),
    baseCurrency: currency.optional(),
    fiscalYearStart: z
      .string()
      .trim()
      .regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/u, 'Use MM-DD.')
      .optional(),
    isArchived: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const createAccountSchema = z.object({
  name: z.string().trim().min(1, 'Account name is required.').max(120),
  institution: optionalText(160),
  accountType: z.enum(ACCOUNT_TYPES).optional(),
  currency: currency.optional(),
  externalRef: optionalText(160),
});

export const updateAccountSchema = z
  .object({
    name: z.string().trim().min(1, 'Account name is required.').max(120).optional(),
    institution: optionalText(160),
    accountType: z.enum(ACCOUNT_TYPES).optional(),
    currency: currency.optional(),
    externalRef: optionalText(160),
    isArchived: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const createAssetSchema = z.object({
  name: z.string().trim().min(1, 'Asset name is required.').max(160),
  assetType: z.enum(ASSET_TYPES),
  ticker: optionalText(32),
  isin: optionalText(16),
  market: optionalText(32),
  country: optionalText(8),
  quoteCurrency: currency.optional(),
  sector: optionalText(120),
  industry: optionalText(120),
  isManualValuation: z.boolean().optional(),
  notes: optionalText(2000),
});

export const updateAssetSchema = z
  .object({
    name: z.string().trim().min(1, 'Asset name is required.').max(160).optional(),
    assetType: z.enum(ASSET_TYPES).optional(),
    ticker: optionalText(32),
    isin: optionalText(16),
    market: optionalText(32),
    country: optionalText(8),
    quoteCurrency: currency.optional(),
    sector: optionalText(120),
    industry: optionalText(120),
    isManualValuation: z.boolean().optional(),
    isActive: z.boolean().optional(),
    notes: optionalText(2000),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update.',
  });

export const createTransactionSchema = z.object({
  type: z.enum(LEDGER_TRANSACTION_TYPES),
  tradeDate: dateString,
  settlementDate: optionalDate,
  accountId: z.string().min(1).max(64),
  assetId: z.string().min(1).max(64).nullish(),
  quantity: optionalDecimal,
  unitPrice: optionalDecimal,
  grossAmount: optionalDecimal,
  commission: optionalDecimal,
  taxes: optionalDecimal,
  withholdingTax: optionalDecimal,
  cashEffect: optionalDecimal,
  currency,
  fxRateToBase: optionalDecimal,
  fxRateDate: optionalDate,
  fxTargetCurrency: optionalCurrency,
  fxTargetAmount: optionalDecimal,
  fxRate: optionalDecimal,
  note: optionalText(2000),
  externalRef: optionalText(200),
  correctionOf: z.string().min(1).max(64).nullish(),
});

export const correctionSchema = z
  .object({
    tradeDate: dateString.optional(),
    quantity: optionalDecimal,
    unitPrice: optionalDecimal,
    grossAmount: optionalDecimal,
    commission: optionalDecimal,
    taxes: optionalDecimal,
    withholdingTax: optionalDecimal,
    cashEffect: optionalDecimal,
    note: optionalText(2000),
  })
  .refine(
    (value) =>
      [value.quantity, value.grossAmount, value.cashEffect].some(
        (entry) => entry !== undefined && entry !== null && entry !== '',
      ),
    { message: 'Provide at least one adjustment quantity, gross amount or cash effect.' },
  );

export const transactionQuerySchema = z.object({
  assetId: z.string().min(1).max(64).optional(),
  accountId: z.string().min(1).max(64).optional(),
  type: z.enum(LEDGER_TRANSACTION_TYPES).optional(),
  from: dateString.optional(),
  to: dateString.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).max(100000).optional(),
});

export const ledgerQuerySchema = z.object({
  asOf: dateString.optional(),
  groupBy: z.enum(['portfolio', 'account']).optional(),
});

export const asOfQuerySchema = z.object({
  asOf: dateString.optional(),
});

export const upsertFxRateSchema = z.object({
  fromCurrency: currency,
  toCurrency: currency,
  rate: decimalString,
  rateDate: dateString,
  note: optionalText(2000),
});

export const fxRateQuerySchema = z.object({
  fromCurrency: currency.optional(),
  toCurrency: currency.optional(),
});

export const upsertValuationSchema = z
  .object({
    assetId: z.string().min(1).max(64),
    valuationDate: dateString,
    valuationKind: z.enum(['unit', 'total']).optional(),
    unitPrice: optionalDecimal,
    totalValue: optionalDecimal,
    currency: currency.optional(),
    fxRateToBase: optionalDecimal,
    note: optionalText(2000),
  })
  .superRefine((value, ctx) => {
    const kind = value.valuationKind ?? (value.totalValue ? 'total' : 'unit');
    if (kind === 'unit') {
      if (!value.unitPrice) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Unit price is required for a unit valuation.',
          path: ['unitPrice'],
        });
      }
      if (value.totalValue) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Total value is not allowed for a unit valuation.',
          path: ['totalValue'],
        });
      }
    } else {
      if (!value.totalValue) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Total value is required for a total valuation.',
          path: ['totalValue'],
        });
      }
      if (value.unitPrice) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Unit price is not allowed for a total valuation.',
          path: ['unitPrice'],
        });
      }
    }
  });

const csvDelimiter = z.enum([',', ';', '\t', '|']);
const csvMapping = z.record(z.string().max(64), z.string().trim().min(1).max(200));

const booleanQuery = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => value === true || value === 'true')
  .optional();

export const marketHistoryQuerySchema = z.object({
  from: dateString.optional(),
  to: dateString.optional(),
  refresh: booleanQuery,
});

export const marketDividendQuerySchema = z.object({
  from: dateString.optional(),
  to: dateString.optional(),
});

export const applyMarketQuoteSchema = z.object({
  assetId: z.string().min(1).max(64),
  source: z.string().trim().min(1).max(64).optional(),
  allowManualOverwrite: z.boolean().optional(),
});

const watchlistName = z
  .string()
  .trim()
  .min(1, 'Watchlist name is required.')
  .max(120, 'Watchlist name is too long.');

export const createWatchlistSchema = z.object({
  name: watchlistName,
});

export const updateWatchlistSchema = z.object({
  name: watchlistName,
});

export const watchlistItemSchema = z.object({
  assetId: z.string().min(1).max(64),
});

const optionalDecimalQuery = z
  .string()
  .trim()
  .regex(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u, 'Enter a valid decimal value.')
  .optional();

export const screenerQuerySchema = z.object({
  assetType: z.enum(ASSET_TYPES).optional(),
  market: optionalText(32),
  currency: optionalCurrency,
  query: optionalText(120),
  peMin: optionalDecimalQuery,
  peMax: optionalDecimalQuery,
  changePercentMin: optionalDecimalQuery,
  changePercentMax: optionalDecimalQuery,
  week52PositionMin: optionalDecimalQuery,
  week52PositionMax: optionalDecimalQuery,
});

export const csvPreviewSchema = z.object({
  csvText: z
    .string()
    .min(1, 'CSV content is required.')
    .max(2_000_000, 'CSV file is too large for a single import.'),
  delimiter: csvDelimiter.optional(),
  hasHeader: z.boolean().optional(),
  mapping: csvMapping.optional(),
  defaultAccountId: z.string().min(1).max(64).optional(),
});

export const csvImportSchema = csvPreviewSchema.extend({
  excludeRows: z.array(z.number().int().min(1).max(1_000_000)).max(2_000).optional(),
});

export type CreatePortfolioDto = z.infer<typeof createPortfolioSchema>;
export type UpdatePortfolioDto = z.infer<typeof updatePortfolioSchema>;
export type CreateAccountDto = z.infer<typeof createAccountSchema>;
export type UpdateAccountDto = z.infer<typeof updateAccountSchema>;
export type CreateAssetDto = z.infer<typeof createAssetSchema>;
export type UpdateAssetDto = z.infer<typeof updateAssetSchema>;
export type CreateTransactionDto = z.infer<typeof createTransactionSchema>;
export type CorrectionDto = z.infer<typeof correctionSchema>;
export type TransactionQueryDto = z.infer<typeof transactionQuerySchema>;
export type LedgerQueryDto = z.infer<typeof ledgerQuerySchema>;
export type UpsertValuationDto = z.infer<typeof upsertValuationSchema>;
export type UpsertFxRateDto = z.infer<typeof upsertFxRateSchema>;
export type FxRateQueryDto = z.infer<typeof fxRateQuerySchema>;
export type CsvPreviewDto = z.infer<typeof csvPreviewSchema>;
export type CsvImportDto = z.infer<typeof csvImportSchema>;
export type MarketHistoryQueryDto = z.infer<typeof marketHistoryQuerySchema>;
export type MarketDividendQueryDto = z.infer<typeof marketDividendQuerySchema>;
export type ApplyMarketQuoteDto = z.infer<typeof applyMarketQuoteSchema>;
export type CreateWatchlistDto = z.infer<typeof createWatchlistSchema>;
export type UpdateWatchlistDto = z.infer<typeof updateWatchlistSchema>;
export type WatchlistItemDto = z.infer<typeof watchlistItemSchema>;
export type ScreenerQueryDto = z.infer<typeof screenerQuerySchema>;
