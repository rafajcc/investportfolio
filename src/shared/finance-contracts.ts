export const ASSET_TYPES = [
  'stock',
  'etf',
  'mutual_fund',
  'bond',
  'cash',
  'pension',
  'deposit',
  'physical_gold',
  'real_estate',
  'other',
] as const;

export type AssetType = (typeof ASSET_TYPES)[number];

export const ACCOUNT_TYPES = ['broker', 'bank', 'cash', 'pension', 'other'] as const;

export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const LEDGER_TRANSACTION_TYPES = [
  'BUY',
  'SELL',
  'DIVIDEND',
  'DEPOSIT',
  'WITHDRAWAL',
  'FEE',
  'TAX',
  'FX_CONVERSION',
  'ADJUSTMENT',
] as const;

export type LedgerTransactionType = (typeof LEDGER_TRANSACTION_TYPES)[number];

export interface Portfolio {
  id: string;
  name: string;
  baseCurrency: string;
  fiscalYearStart: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FinancialAccount {
  id: string;
  portfolioId: string;
  name: string;
  institution: string | null;
  accountType: AccountType;
  currency: string;
  externalRef: string | null;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Asset {
  id: string;
  name: string;
  assetType: AssetType;
  ticker: string | null;
  isin: string | null;
  market: string | null;
  country: string | null;
  quoteCurrency: string;
  sector: string | null;
  industry: string | null;
  isManualValuation: boolean;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ValuationKind = 'unit' | 'total';

/** Where a valuation came from. Manual assertions are never overwritten silently. */
export type ValuationSource = 'manual' | 'market';

export interface AssetValuation {
  id: string;
  portfolioId: string;
  assetId: string;
  assetName: string | null;
  valuationDate: string;
  valuationKind: ValuationKind;
  unitPrice: string | null;
  totalValue: string | null;
  currency: string;
  fxRateToBase: string;
  source: ValuationSource;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortfolioEvolutionPoint {
  date: string;
  pricedPositions: number;
  unpricedPositions: number;
  positionsBaseValue: string;
  cashBaseValue: string;
  totalBaseValue: string;
}

/**
 * The three top-level wealth buckets the dashboard must keep distinct. Detailed
 * asset types remain available on each component and in the byAssetType groups.
 */
export type WealthCategory = 'listed_investment' | 'cash_and_bank' | 'manual_asset';

export interface NetWorthComponent {
  id: string;
  source: 'position' | 'cash' | 'valuation';
  category: WealthCategory;
  assetId: string | null;
  assetName: string | null;
  assetType: AssetType | null;
  accountId: string | null;
  accountName: string | null;
  institution: string | null;
  currency: string;
  quantity: string | null;
  unitPrice: string | null;
  valuationKind: ValuationKind | null;
  valuationDate: string | null;
  /** Value in the component currency; null when no valuation exists. */
  value: string | null;
  /** Value converted with the stored historical rate; null when unpriced. */
  baseValue: string | null;
  priced: boolean;
  stale: boolean;
  note: string | null;
}

export interface NetWorthGroup {
  key: string;
  label: string;
  baseValue: string;
  pricedCount: number;
  unpricedCount: number;
}

export interface NetWorthSummary {
  baseCurrency: string;
  asOf: string;
  totalBaseValue: string;
  pricedCount: number;
  unpricedCount: number;
  byCategory: NetWorthGroup[];
  byAssetType: NetWorthGroup[];
  byAccount: NetWorthGroup[];
  byCurrency: NetWorthGroup[];
  components: NetWorthComponent[];
  warnings: string[];
}

/** Fields a CSV column can be mapped to when importing transactions. */
export const CSV_IMPORT_FIELDS = [
  'tradeDate',
  'settlementDate',
  'type',
  'asset',
  'account',
  'quantity',
  'unitPrice',
  'grossAmount',
  'commission',
  'taxes',
  'withholdingTax',
  'currency',
  'fxRateToBase',
  'fxRateDate',
  'fxTargetCurrency',
  'fxTargetAmount',
  'fxRate',
  'note',
  'externalRef',
] as const;

export type CsvImportField = (typeof CSV_IMPORT_FIELDS)[number];

export type CsvColumnMapping = Partial<Record<CsvImportField, string>>;

export interface CsvTransactionDraft {
  type: LedgerTransactionType;
  tradeDate: string;
  settlementDate: string | null;
  accountId: string;
  assetId: string | null;
  quantity: string | null;
  unitPrice: string | null;
  grossAmount: string | null;
  commission: string | null;
  taxes: string | null;
  withholdingTax: string | null;
  currency: string;
  fxRateToBase: string | null;
  fxRateDate: string | null;
  fxTargetCurrency: string | null;
  fxTargetAmount: string | null;
  fxRate: string | null;
  note: string | null;
  externalRef: string | null;
}

export interface CsvPreviewRow {
  rowNumber: number;
  values: Partial<Record<CsvImportField, string>>;
  draft: CsvTransactionDraft | null;
  valid: boolean;
  duplicate: boolean;
  errors: string[];
}

export interface CsvImportPreview {
  delimiter: ',' | ';' | '\t' | '|';
  hasHeader: boolean;
  headers: string[];
  sampleRows: string[][];
  suggestedMapping: CsvColumnMapping;
  mapping: CsvColumnMapping;
  rowCount: number;
  validCount: number;
  invalidCount: number;
  duplicateCount: number;
  rows: CsvPreviewRow[];
  warnings: string[];
}

export type CsvImportRowStatus = 'imported' | 'duplicate' | 'rejected' | 'excluded';

export interface CsvImportRowResult {
  rowNumber: number;
  status: CsvImportRowStatus;
  message: string | null;
  transactionId: string | null;
}

export interface CsvImportResult {
  imported: number;
  skippedDuplicates: number;
  rejected: number;
  excluded: number;
  rows: CsvImportRowResult[];
}

/**
 * Derived, base-currency dividend totals. Gross, withholding, taxes and
 * commission come from the recorded dividend components; net is the actual cash
 * received including append-only corrections. A cash-only correction adjusts net
 * without pretending to split itself into gross or withholding.
 */
export interface DividendTotals {
  grossAmount: string;
  withholdingTax: string;
  taxes: string;
  commission: string;
  deductions: string;
  correctionAmount: string;
  netAmount: string;
  count: number;
  correctedCount: number;
}

export interface DividendBreakdownGroup {
  key: string;
  label: string;
  totals: DividendTotals;
}

export interface DividendEntry {
  id: string;
  tradeDate: string;
  settlementDate: string | null;
  assetId: string | null;
  assetName: string | null;
  accountId: string;
  accountName: string | null;
  currency: string;
  grossAmount: string;
  withholdingTax: string;
  taxes: string;
  commission: string;
  netAmount: string;
  fxRateToBase: string;
  baseGrossAmount: string;
  baseWithholdingTax: string;
  baseTaxes: string;
  baseCommission: string;
  baseNetAmount: string;
  correctionCount: number;
  correctionAmount: string;
  baseCorrectionAmount: string;
  correctedNetAmount: string;
  baseCorrectedNetAmount: string;
  note: string | null;
}

export interface DividendSummary {
  baseCurrency: string;
  totals: DividendTotals;
  byYear: DividendBreakdownGroup[];
  byAsset: DividendBreakdownGroup[];
  byAccount: DividendBreakdownGroup[];
  entries: DividendEntry[];
}

export interface FxRate {
  id: string;
  portfolioId: string;
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  rateDate: string;
  source: string;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LedgerTransaction {
  id: string;
  portfolioId: string;
  accountId: string;
  assetId: string | null;
  type: LedgerTransactionType;
  tradeDate: string;
  settlementDate: string | null;
  quantity: string | null;
  unitPrice: string | null;
  grossAmount: string;
  commission: string;
  taxes: string;
  withholdingTax: string;
  /** Signed total cash movement; for a dividend this is the net amount. */
  cashEffect: string;
  /** Alias exposed by the API for dividend/UI clarity. */
  netAmount: string;
  currency: string;
  fxRateToBase: string;
  fxRateDate: string;
  fxTargetCurrency: string | null;
  fxTargetAmount: string | null;
  fxRate: string | null;
  baseCurrency: string;
  note: string | null;
  externalRef: string | null;
  correctionOf: string | null;
  /** Id of the append-only adjustment that corrects this row, when one exists. */
  correctedBy: string | null;
  createdAt: string;
}

export interface Lot {
  id: string;
  portfolioId: string;
  accountId: string;
  assetId: string;
  openTransactionId: string;
  acquiredDate: string;
  currency: string;
  quantityOriginal: string;
  quantityRemaining: string;
  unitCost: string;
  totalCost: string;
  remainingCost: string;
  fxRateToBase: string;
  baseUnitCost: string;
  baseTotalCost: string;
  baseRemainingCost: string;
  sourceType: 'BUY' | 'ADJUSTMENT';
}

export interface LotConsumption {
  id: string;
  transactionId: string;
  lotId: string;
  portfolioId: string;
  accountId: string;
  assetId: string;
  currency: string;
  acquiredDate: string;
  disposedDate: string;
  quantity: string;
  costBasis: string;
  proceeds: string;
  realizedGain: string;
  baseCostBasis: string;
  baseProceeds: string;
  baseRealizedGain: string;
  reason: 'sale' | 'adjustment';
}

export interface PositionValuation {
  kind: ValuationKind;
  unitPrice: string | null;
  totalValue: string | null;
  currency: string;
  fxRateToBase: string;
  asOf: string;
  source: string;
}

export interface Position {
  portfolioId: string;
  assetId: string;
  assetName: string | null;
  assetTicker: string | null;
  accountId: string | null;
  accountName: string | null;
  scope: 'portfolio' | 'account';
  currency: string;
  quantity: string;
  totalAcquisitionCost: string;
  remainingFifoCost: string;
  averageUnitCost: string;
  realizedResult: string;
  baseTotalAcquisitionCost: string;
  baseRemainingFifoCost: string;
  baseRealizedResult: string;
  unrealizedResult: string | null;
  baseUnrealizedResult: string | null;
  valuation: PositionValuation | null;
}

export interface CashBucket {
  portfolioId: string;
  accountId: string;
  accountName: string | null;
  currency: string;
  balance: string;
  /** Historical base-currency cost basis, not a current FX market value. */
  baseCostBasis: string;
  negative: boolean;
}

export interface LedgerSnapshot {
  positions: Position[];
  accountPositions: Position[];
  cash: CashBucket[];
  lots: Lot[];
  consumptions: LotConsumption[];
  warnings: string[];
}

export interface PortfolioDetail {
  portfolio: Portfolio;
  accounts: FinancialAccount[];
}

/** How fresh or trustworthy a market-data point is. */
export type MarketDataQuality = 'live' | 'delayed' | 'last_available' | 'stale' | 'unavailable';

export interface MarketQuote {
  id: string;
  assetId: string;
  source: string;
  price: string;
  currency: string;
  asOf: string;
  fetchedAt: string;
  quality: MarketDataQuality;
  previousClose: string | null;
  change: string | null;
  changePercent: string | null;
  week52Low: string | null;
  week52High: string | null;
  marketState: string | null;
  note: string | null;
}

export interface MarketPriceBar {
  assetId: string;
  source: string;
  priceDate: string;
  open: string | null;
  high: string | null;
  low: string | null;
  close: string;
  adjustedClose: string | null;
  volume: string | null;
  currency: string;
  fetchedAt: string;
}

export interface MarketFundamental {
  assetId: string;
  source: string;
  asOf: string;
  fetchedAt: string;
  currency: string;
  peRatio: string | null;
  week52Low: string | null;
  week52High: string | null;
  previousClose: string | null;
  change: string | null;
  changePercent: string | null;
  marketCap: string | null;
  eps: string | null;
  note: string | null;
}

/**
 * A dividend announced by a market provider. This is never a received dividend
 * and never becomes a ledger transaction; received dividends remain projections
 * over DIVIDEND ledger rows.
 */
export interface MarketDividend {
  id: string;
  assetId: string;
  source: string;
  exDate: string | null;
  payDate: string | null;
  amount: string;
  currency: string;
  frequency: string | null;
  status: 'announced' | 'expected';
  fetchedAt: string;
  note: string | null;
}

export interface MarketFxRate {
  id: string;
  portfolioId: string;
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  rateDate: string;
  source: string;
  quality: MarketDataQuality;
  fetchedAt: string;
  note: string | null;
}

export interface MarketProviderStatus {
  id: string;
  configured: boolean;
  requiresKey: boolean;
  quotes: boolean;
  history: boolean;
  fundamentals: boolean;
  fx: boolean;
  dividends: boolean;
  attribution: string | null;
  licence: string;
  note: string;
}

export interface MarketAssetView {
  assetId: string;
  assetName: string;
  assetType: AssetType;
  ticker: string | null;
  isin: string | null;
  quoteCurrency: string;
  quote: MarketQuote | null;
  fundamentals: MarketFundamental | null;
  dividends: MarketDividend[];
  missingReason: string | null;
}

export interface MarketDataOverview {
  asOf: string;
  providers: MarketProviderStatus[];
  assets: MarketAssetView[];
  fxRates: MarketFxRate[];
  warnings: string[];
}

export interface MarketRefreshItem {
  assetId: string | null;
  status: 'ok' | 'skipped' | 'error';
  message: string | null;
}

export interface MarketRefreshResult {
  provider: string | null;
  fetched: number;
  skipped: number;
  failed: number;
  items: MarketRefreshItem[];
  warnings: string[];
}

export interface MarketHistoryResult {
  assetId: string;
  source: string | null;
  cached: boolean;
  bars: MarketPriceBar[];
  warnings: string[];
}

export interface MarketFxRefreshResult {
  provider: string | null;
  fetched: number;
  failed: number;
  rates: MarketFxRate[];
  warnings: string[];
}

export interface MarketDividendRefreshResult {
  provider: string | null;
  fetched: number;
  failed: number;
  dividends: MarketDividend[];
  warnings: string[];
}

export interface ApplyMarketQuoteResult {
  quote: MarketQuote;
  valuation: AssetValuation;
  fxRateToBase: string;
  warnings: string[];
}

/** A user-curated list of assets to follow. Watchlists never trigger alerts or trades. */
export interface WatchlistItem {
  id: string;
  watchlistId: string;
  assetId: string;
  assetName: string;
  assetType: AssetType;
  ticker: string | null;
  isin: string | null;
  market: string | null;
  quoteCurrency: string;
  addedAt: string;
  /** Latest cached quote, with display-age quality. Null when nothing is cached. */
  quote: MarketQuote | null;
}

export interface Watchlist {
  id: string;
  portfolioId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  items: WatchlistItem[];
}

export interface ScreenerCriteria {
  assetType: AssetType | null;
  market: string | null;
  currency: string | null;
  query: string | null;
  peMin: string | null;
  peMax: string | null;
  changePercentMin: string | null;
  changePercentMax: string | null;
  week52PositionMin: string | null;
  week52PositionMax: string | null;
}

/**
 * One screener row. Every market-derived field is nullable: a missing provider
 * value is shown as unavailable and is never treated as zero.
 */
export interface ScreenerAsset {
  assetId: string;
  name: string;
  assetType: AssetType;
  ticker: string | null;
  isin: string | null;
  market: string | null;
  country: string | null;
  quoteCurrency: string;
  sector: string | null;
  industry: string | null;
  quote: MarketQuote | null;
  fundamentals: MarketFundamental | null;
  peRatio: string | null;
  priceChangePercent: string | null;
  week52Low: string | null;
  week52High: string | null;
  /** Position of the latest price inside the 52-week range, 0–100. Null when unknown. */
  week52Position: string | null;
  missingReason: string | null;
}

export interface ScreenerResult {
  asOf: string;
  criteria: ScreenerCriteria;
  total: number;
  assets: ScreenerAsset[];
  warnings: string[];
}

export interface AssetDetailAccountPosition {
  accountId: string;
  accountName: string | null;
  institution: string | null;
  currency: string;
  quantity: string;
  averageUnitCost: string;
  totalAcquisitionCost: string;
  remainingFifoCost: string;
  baseRemainingFifoCost: string;
  unrealizedResult: string | null;
  baseUnrealizedResult: string | null;
  valuation: PositionValuation | null;
}

export interface AssetDetail {
  portfolioId: string;
  baseCurrency: string;
  asOf: string;
  asset: Asset;
  quote: MarketQuote | null;
  fundamentals: MarketFundamental | null;
  dividends: MarketDividend[];
  /** Portfolio-level position for this asset, if any. */
  position: Position | null;
  accountPositions: AssetDetailAccountPosition[];
  /** Latest valuation that backs the position, if any. */
  valuation: PositionValuation | null;
  /** Cached price history only; fetching is a separate explicit action. */
  history: MarketHistoryResult;
  warnings: string[];
}

export interface DashboardMovement {
  assetId: string;
  assetName: string;
  ticker: string | null;
  currency: string;
  price: string | null;
  change: string | null;
  changePercent: string | null;
  quality: MarketDataQuality;
  asOf: string;
}

export interface DashboardPerformance {
  overall: {
    /** Unrealised result of held positions that have a valuation, in base currency. */
    unrealizedBase: string;
    /** Realised result recorded by the ledger, in base currency. */
    realizedBase: string;
    totalBase: string;
    pricedPositions: number;
    unpricedPositions: number;
    note: string;
  };
  daily: {
    /** Market movement of priced holdings versus the previous close, in base currency. */
    changeBase: string;
    /** Change relative to the covered market value. Null when nothing is covered. */
    changePercent: string | null;
    coveredPositions: number;
    missingPositions: number;
    note: string;
  };
}

export interface DashboardSummary {
  portfolioId: string;
  baseCurrency: string;
  asOf: string;
  totalBaseValue: string;
  pricedCount: number;
  unpricedCount: number;
  performance: DashboardPerformance;
  dividends: DividendTotals;
  movements: DashboardMovement[];
  warnings: string[];
}
