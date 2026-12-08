export const TRANSACTION_TYPES = [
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

export type TransactionType = (typeof TRANSACTION_TYPES)[number];

export interface LedgerTransaction {
  readonly id: string;
  readonly portfolioId: string;
  readonly accountId: string;
  readonly assetId: string | null;
  readonly type: TransactionType;
  readonly tradeDate: string;
  readonly settlementDate: string | null;
  readonly quantity: string | null;
  readonly unitPrice: string | null;
  readonly grossAmount: string;
  readonly commission: string;
  readonly taxes: string;
  readonly withholdingTax: string;
  /** Signed, authoritative cash movement in `currency`. */
  readonly cashEffect: string;
  readonly currency: string;
  /** Base-currency units per one unit of `currency`. Historical value. */
  readonly fxRateToBase: string;
  readonly fxRateDate: string;
  readonly fxTargetCurrency: string | null;
  readonly fxTargetAmount: string | null;
  /** Target units per one source unit; only for FX_CONVERSION. */
  readonly fxRate: string | null;
  readonly baseCurrency: string;
  readonly note: string | null;
  readonly externalRef: string | null;
  readonly correctionOf: string | null;
  readonly createdAt: string;
}

export interface Lot {
  readonly id: string;
  readonly portfolioId: string;
  readonly accountId: string;
  readonly assetId: string;
  readonly openTransactionId: string;
  readonly acquiredDate: string;
  readonly currency: string;
  readonly quantityOriginal: string;
  readonly quantityRemaining: string;
  readonly unitCost: string;
  readonly totalCost: string;
  readonly remainingCost: string;
  readonly fxRateToBase: string;
  readonly baseUnitCost: string;
  readonly baseTotalCost: string;
  readonly baseRemainingCost: string;
  readonly sourceType: 'BUY' | 'ADJUSTMENT';
}

export interface LotConsumption {
  readonly id: string;
  readonly transactionId: string;
  readonly lotId: string;
  readonly portfolioId: string;
  readonly accountId: string;
  readonly assetId: string;
  readonly currency: string;
  readonly acquiredDate: string;
  readonly disposedDate: string;
  readonly quantity: string;
  readonly costBasis: string;
  readonly proceeds: string;
  readonly realizedGain: string;
  readonly baseCostBasis: string;
  readonly baseProceeds: string;
  readonly baseRealizedGain: string;
  readonly reason: 'sale' | 'adjustment';
}

export interface CashBucket {
  readonly portfolioId: string;
  readonly accountId: string;
  readonly currency: string;
  readonly balance: string;
  /**
   * Sum of historical base-currency cash contributions at their stored FX
   * rates. This is a cost-basis view, not a market value or a current FX quote.
   */
  readonly baseCostBasis: string;
  readonly negative: boolean;
}

export interface PositionValuation {
  readonly kind: 'unit' | 'total';
  readonly unitPrice: string | null;
  readonly totalValue: string | null;
  readonly currency: string;
  readonly fxRateToBase: string;
  readonly asOf: string;
  readonly source: string;
}

export interface Position {
  readonly portfolioId: string;
  readonly assetId: string;
  readonly accountId: string | null;
  readonly scope: 'portfolio' | 'account';
  readonly currency: string;
  readonly quantity: string;
  readonly totalAcquisitionCost: string;
  readonly remainingFifoCost: string;
  readonly averageUnitCost: string;
  readonly realizedResult: string;
  readonly baseTotalAcquisitionCost: string;
  readonly baseRemainingFifoCost: string;
  readonly baseRealizedResult: string;
  readonly unrealizedResult: string | null;
  readonly baseUnrealizedResult: string | null;
  readonly valuation: PositionValuation | null;
}

export interface LedgerReplayResult {
  readonly transactions: LedgerTransaction[];
  readonly lots: Lot[];
  readonly consumptions: LotConsumption[];
  readonly cash: CashBucket[];
  readonly positions: Position[];
  readonly accountPositions: Position[];
  readonly warnings: string[];
}

export interface CashMovement {
  readonly accountId: string;
  readonly currency: string;
  readonly amount: string;
}
