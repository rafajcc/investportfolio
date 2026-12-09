import type {
  Asset,
  AssetValuation,
  CashBucket,
  FinancialAccount,
  FxRate,
  LedgerSnapshot,
  LedgerTransaction,
  Position,
  Portfolio,
} from '../shared/finance-contracts';
import type {
  AssetRow,
  AssetValuationRow,
  FinancialAccountRow,
  FxRateRow,
  PortfolioRow,
  TransactionRow,
} from '../infrastructure/db/schema';
import type {
  LedgerReplayResult,
  LedgerTransaction as DomainLedgerTransaction,
  Position as DomainPosition,
  PositionValuation,
} from '../domain/ledger/types';

export function toPortfolio(row: PortfolioRow): Portfolio {
  return {
    id: row.id,
    name: row.name,
    baseCurrency: row.baseCurrency,
    fiscalYearStart: row.fiscalYearStart,
    isArchived: row.isArchived,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toAccount(row: FinancialAccountRow): FinancialAccount {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    name: row.name,
    institution: row.institution,
    accountType: row.accountType as FinancialAccount['accountType'],
    currency: row.currency,
    externalRef: row.externalRef,
    isArchived: row.isArchived,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toAsset(row: AssetRow): Asset {
  return {
    id: row.id,
    name: row.name,
    assetType: row.assetType as Asset['assetType'],
    ticker: row.ticker,
    isin: row.isin,
    market: row.market,
    country: row.country,
    quoteCurrency: row.quoteCurrency,
    sector: row.sector,
    industry: row.industry,
    isManualValuation: row.isManualValuation,
    isActive: row.isActive,
    notes: row.notes,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toValuation(row: AssetValuationRow, assetName: string | null): AssetValuation {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    assetId: row.assetId,
    assetName,
    valuationDate: row.valuationDate,
    valuationKind: row.valuationKind,
    unitPrice: row.unitPrice,
    totalValue: row.totalValue,
    currency: row.currency,
    fxRateToBase: row.fxRateToBase,
    source: row.source,
    note: row.note,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toFxRate(row: FxRateRow): FxRate {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    fromCurrency: row.fromCurrency,
    toCurrency: row.toCurrency,
    rate: row.rate,
    rateDate: row.rateDate,
    source: row.source,
    note: row.note,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/**
 * Latest valuation per asset wins. Rows arrive ordered by asset and date, so the
 * first row seen for an asset is the most recent one not after the as-of date.
 */
export function latestValuationsByAsset(
  rows: AssetValuationRow[],
): Record<string, PositionValuation> {
  const valuations: Record<string, PositionValuation> = {};
  for (const row of rows) {
    if (valuations[row.assetId]) {
      continue;
    }
    valuations[row.assetId] = {
      kind: row.valuationKind,
      unitPrice: row.unitPrice,
      totalValue: row.totalValue,
      currency: row.currency,
      fxRateToBase: row.fxRateToBase,
      asOf: row.valuationDate,
      source: row.source,
    };
  }
  return valuations;
}

export function toTransaction(
  row: TransactionRow,
  correctedBy: string | null = null,
): LedgerTransaction {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    accountId: row.accountId,
    assetId: row.assetId,
    type: row.type as LedgerTransaction['type'],
    tradeDate: row.tradeDate,
    settlementDate: row.settlementDate,
    quantity: row.quantity,
    unitPrice: row.unitPrice,
    grossAmount: row.grossAmount,
    commission: row.commission,
    taxes: row.taxes,
    withholdingTax: row.withholdingTax,
    cashEffect: row.cashEffect,
    netAmount: row.cashEffect,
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
    correctedBy,
    createdAt: row.createdAt,
  };
}

export function toDomainTransaction(row: TransactionRow): DomainLedgerTransaction {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    accountId: row.accountId,
    assetId: row.assetId,
    type: row.type as DomainLedgerTransaction['type'],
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

function mapPosition(
  position: DomainPosition,
  assetById: Map<string, AssetRow>,
  accountById: Map<string, FinancialAccountRow>,
): Position {
  const asset = assetById.get(position.assetId);
  return {
    portfolioId: position.portfolioId,
    assetId: position.assetId,
    assetName: asset?.name ?? null,
    assetTicker: asset?.ticker ?? null,
    accountId: position.accountId,
    accountName: position.accountId ? (accountById.get(position.accountId)?.name ?? null) : null,
    scope: position.scope,
    currency: position.currency,
    quantity: position.quantity,
    totalAcquisitionCost: position.totalAcquisitionCost,
    remainingFifoCost: position.remainingFifoCost,
    averageUnitCost: position.averageUnitCost,
    realizedResult: position.realizedResult,
    baseTotalAcquisitionCost: position.baseTotalAcquisitionCost,
    baseRemainingFifoCost: position.baseRemainingFifoCost,
    baseRealizedResult: position.baseRealizedResult,
    unrealizedResult: position.unrealizedResult,
    baseUnrealizedResult: position.baseUnrealizedResult,
    valuation: position.valuation,
  };
}

function mapCash(
  bucket: LedgerReplayResult['cash'][number],
  accountById: Map<string, FinancialAccountRow>,
): CashBucket {
  return {
    portfolioId: bucket.portfolioId,
    accountId: bucket.accountId,
    accountName: accountById.get(bucket.accountId)?.name ?? null,
    currency: bucket.currency,
    balance: bucket.balance,
    baseCostBasis: bucket.baseCostBasis,
    negative: bucket.negative,
  };
}

export function mapLedgerSnapshot(
  result: LedgerReplayResult,
  assets: AssetRow[],
  accounts: FinancialAccountRow[],
): LedgerSnapshot {
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));

  return {
    positions: result.positions.map((position) => mapPosition(position, assetById, accountById)),
    accountPositions: result.accountPositions.map((position) =>
      mapPosition(position, assetById, accountById),
    ),
    cash: result.cash.map((bucket) => mapCash(bucket, accountById)),
    lots: result.lots.map((lot) => ({ ...lot })),
    consumptions: result.consumptions.map((consumption) => ({ ...consumption })),
    warnings: result.warnings,
  };
}
