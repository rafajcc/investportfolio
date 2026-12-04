import type { LedgerTransaction, TransactionType } from '../../src/domain/ledger/types';
import { prepareTransaction, type TransactionInput } from '../../src/domain/ledger/transaction';

export const TEST_PORTFOLIO_ID = '01PORTFOLIO000000000000000';
export const TEST_ACCOUNT_ID = '01ACCOUNT0000000000000000';
export const TEST_ASSET_ID = '01ASSET00000000000000000';

let sequence = 0;

export interface MakeTransactionOptions extends TransactionInput {
  id?: string;
  portfolioId?: string;
  accountId?: string;
  assetId?: string | null;
  tradeDate?: string;
  createdAt?: string;
  baseCurrency?: string;
}

export function makeTransaction(options: MakeTransactionOptions): LedgerTransaction {
  sequence += 1;
  const {
    id = `01TX${String(sequence).padStart(22, '0')}`,
    portfolioId = TEST_PORTFOLIO_ID,
    accountId = TEST_ACCOUNT_ID,
    assetId = null,
    tradeDate = '2026-01-01',
    createdAt = `2026-01-01T00:00:${String(sequence % 60).padStart(2, '0')}.000Z`,
    baseCurrency = 'EUR',
    ...input
  } = options;

  const prepared = prepareTransaction(input, { tradeDate, baseCurrency });

  return {
    id,
    portfolioId,
    accountId,
    assetId,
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
    baseCurrency,
    note: prepared.note,
    externalRef: prepared.externalRef,
    correctionOf: prepared.correctionOf,
    createdAt,
  };
}

export function assetTransaction(
  type: Extract<TransactionType, 'BUY' | 'SELL'>,
  quantity: string,
  unitPrice: string,
  extra: Partial<MakeTransactionOptions> = {},
): LedgerTransaction {
  return makeTransaction({
    type,
    quantity,
    unitPrice,
    currency: 'EUR',
    assetId: TEST_ASSET_ID,
    ...extra,
  });
}
