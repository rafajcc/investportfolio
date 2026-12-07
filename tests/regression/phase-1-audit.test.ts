import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/domain/errors';
import { replayLedger } from '../../src/domain/ledger';
import { prepareTransaction } from '../../src/domain/ledger/transaction';
import type { LedgerTransaction } from '../../src/domain/ledger/types';
import { allocateDecimals, parseDecimal } from '../../src/domain/money';
import {
  assetTransaction,
  makeTransaction,
  TEST_ASSET_ID,
  type MakeTransactionOptions,
} from '../helpers/ledger';

/**
 * Phase 1 audit fixtures. These tests specify the expected behaviour; they do
 * not change production code. Tests that fail document confirmed defects.
 */

const DOCUMENTED_MAX_TRANSACTIONS = 5000;

function deposits(count: number): LedgerTransaction[] {
  return Array.from({ length: count }, (_, index) =>
    makeTransaction({
      id: `01TXAUDIT${String(index).padStart(17, '0')}`,
      type: 'DEPOSIT',
      tradeDate: '2026-01-01',
      createdAt: `2026-01-01T00:00:${String(index % 60).padStart(2, '0')}.000Z`,
      currency: 'EUR',
      grossAmount: '0.01',
    }),
  );
}

describe('Phase 1 audit — replay bounds', () => {
  it('accepts the documented maximum of 5000 transactions', () => {
    expect(() => replayLedger(deposits(DOCUMENTED_MAX_TRANSACTIONS))).not.toThrow();
  });

  it('rejects transaction 5001 with LIMIT_EXCEEDED', () => {
    let error: unknown;
    try {
      replayLedger(deposits(DOCUMENTED_MAX_TRANSACTIONS + 1));
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError | undefined)?.code).toBe('LIMIT_EXCEEDED');
  });
});

describe('Phase 1 audit — correction accounting', () => {
  it('does not recognise a realized loss when an erroneous buy is reduced', () => {
    const original = assetTransaction('BUY', '10', '100', {
      id: '01TXAUDITBUY0000000000000',
    });
    const adjustment = makeTransaction({
      id: '01TXAUDITADJ0000000000000',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '-2',
      unitPrice: '100',
      currency: 'EUR',
      cashEffect: '200',
      correctionOf: original.id,
    });

    const position = replayLedger([original, adjustment]).positions[0]!;
    expect(position.quantity).toBe('8');
    expect(position.remainingFifoCost).toBe('800');
    expect(position.realizedResult).toBe('0');
  });

  it('does not retain an artificial gain when an erroneous sale is reversed', () => {
    const buy = assetTransaction('BUY', '10', '100', {
      id: '01TXAUDITBUY0000000000001',
    });
    const wrongSale = assetTransaction('SELL', '4', '130', {
      id: '01TXAUDITSELL000000000000',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    const reversal = makeTransaction({
      id: '01TXAUDITREV0000000000000',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '4',
      unitPrice: '130',
      currency: 'EUR',
      cashEffect: '-520',
      correctionOf: wrongSale.id,
    });

    const position = replayLedger([buy, wrongSale, reversal]).positions[0]!;
    expect(position.quantity).toBe('10');
    expect(position.remainingFifoCost).toBe('1000');
    expect(position.realizedResult).toBe('0');
  });

  it('reduces the corrected acquisition instead of an older FIFO lot', () => {
    const olderBuy = assetTransaction('BUY', '5', '50', {
      id: '01TXAUDITBUY0000000000002',
      tradeDate: '2026-01-01',
    });
    const correctedBuy = assetTransaction('BUY', '10', '100', {
      id: '01TXAUDITBUY0000000000003',
      tradeDate: '2026-01-02',
    });
    const adjustment = makeTransaction({
      id: '01TXAUDITADJ0000000000001',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '-2',
      unitPrice: '100',
      currency: 'EUR',
      cashEffect: '200',
      correctionOf: correctedBuy.id,
    });

    const position = replayLedger([olderBuy, correctedBuy, adjustment]).positions[0]!;
    expect(position.quantity).toBe('13');
    // 5 × 50 + 8 × 100; the older 5-unit lot is untouched.
    expect(position.remainingFifoCost).toBe('1050');
    expect(position.realizedResult).toBe('0');
  });

  it('does not reverse the same sale twice', () => {
    const buy = assetTransaction('BUY', '10', '100', {
      id: '01TXAUDITBUY0000000000004',
    });
    const sale = assetTransaction('SELL', '4', '130', {
      id: '01TXAUDITSELL000000000001',
      tradeDate: '2026-01-02',
    });
    const firstReversal = makeTransaction({
      id: '01TXAUDITREV0000000000001',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '2',
      unitPrice: '130',
      currency: 'EUR',
      cashEffect: '-260',
      correctionOf: sale.id,
    });
    const secondReversal = makeTransaction({
      id: '01TXAUDITREV0000000000002',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-04',
      createdAt: '2026-01-04T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '2',
      unitPrice: '130',
      currency: 'EUR',
      cashEffect: '-260',
      correctionOf: sale.id,
    });
    const excessReversal = makeTransaction({
      id: '01TXAUDITREV0000000000003',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-05',
      createdAt: '2026-01-05T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '3',
      unitPrice: '130',
      currency: 'EUR',
      cashEffect: '-390',
      correctionOf: sale.id,
    });

    const partial = replayLedger([buy, sale, firstReversal, secondReversal]);
    expect(partial.positions[0]!.quantity).toBe('10');
    expect(partial.positions[0]!.realizedResult).toBe('0');

    let error: unknown;
    try {
      replayLedger([buy, sale, firstReversal, secondReversal, excessReversal]);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError | undefined)?.code).toBe('INVALID_CORRECTION');
  });

  it('rejects a negative correction that would extend a sale', () => {
    const buy = assetTransaction('BUY', '10', '100', {
      id: '01TXAUDITBUY0000000000005',
    });
    const sale = assetTransaction('SELL', '4', '130', {
      id: '01TXAUDITSELL000000000002',
      tradeDate: '2026-01-02',
    });
    const extension = makeTransaction({
      id: '01TXAUDITADJ0000000000002',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '-1',
      unitPrice: '130',
      currency: 'EUR',
      cashEffect: '130',
      correctionOf: sale.id,
    });

    let error: unknown;
    try {
      replayLedger([buy, sale, extension]);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError | undefined)?.code).toBe('INVALID_CORRECTION');
  });
});

describe('Phase 1 second audit — multi-lot sale reversals', () => {
  function lotsFor(result: ReturnType<typeof replayLedger>, originalId: string) {
    return result.lots.filter((lot) => lot.openTransactionId === originalId);
  }

  function multiLotFixture() {
    const firstBuy = assetTransaction('BUY', '3', '100', {
      id: '01SECONDBUY0000000000001',
      tradeDate: '2026-01-01',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const secondBuy = assetTransaction('BUY', '1', '200', {
      id: '01SECONDBUY0000000000002',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    const sale = assetTransaction('SELL', '4', '150', {
      id: '01SECONDSELL000000000001',
      tradeDate: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
    });
    return { firstBuy, secondBuy, sale };
  }

  function reversal(
    saleId: string,
    quantity: string,
    tradeDate: string,
    id: string,
  ): LedgerTransaction {
    return makeTransaction({
      id,
      type: 'ADJUSTMENT',
      tradeDate,
      createdAt: `${tradeDate}T00:00:00.000Z`,
      assetId: TEST_ASSET_ID,
      quantity,
      unitPrice: '150',
      currency: 'EUR',
      cashEffect: normalisedCash(quantity, '150'),
      correctionOf: saleId,
    });
  }

  function normalisedCash(quantity: string, price: string): string {
    return parseDecimal(quantity).times(price).negated().toFixed();
  }

  it('restores each lot once across two partial reversals of a multi-lot sale', () => {
    const { firstBuy, secondBuy, sale } = multiLotFixture();
    const result = replayLedger([
      firstBuy,
      secondBuy,
      sale,
      reversal(sale.id, '2', '2026-01-04', '01SECONDREV0000000000001'),
      reversal(sale.id, '2', '2026-01-05', '01SECONDREV0000000000002'),
    ]);

    const [firstLot] = lotsFor(result, firstBuy.id);
    const [secondLot] = lotsFor(result, secondBuy.id);
    expect(firstLot?.quantityRemaining).toBe('3');
    expect(firstLot?.remainingCost).toBe('300');
    expect(secondLot?.quantityRemaining).toBe('1');
    expect(secondLot?.remainingCost).toBe('200');

    const position = result.positions[0]!;
    expect(position.quantity).toBe('4');
    expect(position.remainingFifoCost).toBe('500');
    expect(position.realizedResult).toBe('0');
  });

  it('restores each lot once when a 3-unit reversal is followed by a 1-unit reversal', () => {
    const { firstBuy, secondBuy, sale } = multiLotFixture();
    const partial = replayLedger([
      firstBuy,
      secondBuy,
      sale,
      reversal(sale.id, '3', '2026-01-04', '01SECONDREV0000000000011'),
    ]);

    expect(lotsFor(partial, firstBuy.id)[0]?.quantityRemaining).toBe('3');
    expect(lotsFor(partial, secondBuy.id)[0]?.quantityRemaining).toBe('0');
    expect(partial.positions[0]!.quantity).toBe('3');
    expect(partial.positions[0]!.remainingFifoCost).toBe('300');
    // The second lot's -50 result is still realized until its own unit is reversed.
    expect(partial.positions[0]!.realizedResult).toBe('-50');

    const complete = replayLedger([
      firstBuy,
      secondBuy,
      sale,
      reversal(sale.id, '3', '2026-01-04', '01SECONDREV0000000000011'),
      reversal(sale.id, '1', '2026-01-05', '01SECONDREV0000000000012'),
    ]);

    expect(lotsFor(complete, firstBuy.id)[0]?.quantityRemaining).toBe('3');
    expect(lotsFor(complete, firstBuy.id)[0]?.remainingCost).toBe('300');
    expect(lotsFor(complete, secondBuy.id)[0]?.quantityRemaining).toBe('1');
    expect(lotsFor(complete, secondBuy.id)[0]?.remainingCost).toBe('200');
    expect(complete.positions[0]!.quantity).toBe('4');
    expect(complete.positions[0]!.remainingFifoCost).toBe('500');
    expect(complete.positions[0]!.realizedResult).toBe('0');
  });
});

describe('Phase 1 second audit — invalid quantity corrections', () => {
  function expectInvalidCorrection(transactions: LedgerTransaction[]): void {
    let error: unknown;
    try {
      replayLedger(transactions);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError | undefined)?.code).toBe('INVALID_CORRECTION');
  }

  it('rejects a negative quantity correction of a BUY-lotless transaction type', () => {
    const originals: Array<[string, MakeTransactionOptions]> = [
      ['DIVIDEND', { type: 'DIVIDEND', grossAmount: '100', currency: 'EUR' }],
      ['DEPOSIT', { type: 'DEPOSIT', grossAmount: '100', currency: 'EUR' }],
      ['WITHDRAWAL', { type: 'WITHDRAWAL', grossAmount: '100', currency: 'EUR' }],
      ['FEE', { type: 'FEE', grossAmount: '10', currency: 'EUR' }],
      ['TAX', { type: 'TAX', grossAmount: '10', currency: 'EUR' }],
      [
        'FX_CONVERSION',
        {
          type: 'FX_CONVERSION',
          grossAmount: '100',
          currency: 'EUR',
          fxTargetCurrency: 'USD',
          fxRate: '1.1',
        },
      ],
    ];

    for (const [label, input] of originals) {
      const original = makeTransaction({
        ...input,
        id: `01SECONDORIG${label.padEnd(13, '0')}`,
      });
      const correction = makeTransaction({
        id: `01SECONDCORR${label.padEnd(13, '0')}`,
        type: 'ADJUSTMENT',
        tradeDate: '2026-01-02',
        createdAt: '2026-01-02T00:00:00.000Z',
        quantity: '-1',
        unitPrice: '1',
        currency: 'EUR',
        cashEffect: '1',
        correctionOf: original.id,
      });
      expectInvalidCorrection([original, correction]);
    }
  });

  it('rejects a positive quantity correction of a BUY', () => {
    const original = assetTransaction('BUY', '10', '100', {
      id: '01SECONDPOSBUY00000000001',
    });
    const correction = makeTransaction({
      id: '01SECONDPOSBUY00000000002',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '1',
      unitPrice: '100',
      currency: 'EUR',
      cashEffect: '-100',
      correctionOf: original.id,
    });

    expectInvalidCorrection([original, correction]);
  });

  it('rejects a negative quantity correction of a SELL', () => {
    const buy = assetTransaction('BUY', '10', '100', {
      id: '01SECONDNEGBUY00000000001',
    });
    const sale = assetTransaction('SELL', '4', '130', {
      id: '01SECONDNEGSELL0000000001',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    const correction = makeTransaction({
      id: '01SECONDNEGSELL0000000002',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '-1',
      unitPrice: '130',
      currency: 'EUR',
      cashEffect: '130',
      correctionOf: sale.id,
    });

    expectInvalidCorrection([buy, sale, correction]);
  });
});

describe('Phase 1 second audit — late sale reversals', () => {
  it('rejects reversing a sale after a later disposal changed FIFO history', () => {
    const firstBuy = assetTransaction('BUY', '3', '100', {
      id: '01LATEBUY000000000000001',
      tradeDate: '2026-01-01',
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    const secondBuy = assetTransaction('BUY', '1', '200', {
      id: '01LATEBUY000000000000002',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    const sale = assetTransaction('SELL', '4', '150', {
      id: '01LATESELL00000000000001',
      tradeDate: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
    });
    const laterBuy = assetTransaction('BUY', '5', '100', {
      id: '01LATEBUY000000000000003',
      tradeDate: '2026-01-04',
      createdAt: '2026-01-04T00:00:00.000Z',
    });
    const laterSale = assetTransaction('SELL', '5', '180', {
      id: '01LATESELL00000000000002',
      tradeDate: '2026-01-05',
      createdAt: '2026-01-05T00:00:00.000Z',
    });
    const lateReversal = makeTransaction({
      id: '01LATEREV000000000000001',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-06',
      createdAt: '2026-01-06T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '4',
      unitPrice: '150',
      currency: 'EUR',
      cashEffect: '-600',
      correctionOf: sale.id,
    });

    let error: unknown;
    try {
      replayLedger([firstBuy, secondBuy, sale, laterBuy, laterSale, lateReversal]);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError | undefined)?.code).toBe('INVALID_CORRECTION');
  });
});

describe('Phase 1 second audit — persisted cash identity', () => {
  it('derives cash from the rounded components that are persisted', () => {
    const prepared = prepareTransaction(
      {
        type: 'BUY',
        quantity: '1.000000005',
        unitPrice: '1',
        commission: '0.00000001',
        currency: 'EUR',
      },
      { tradeDate: '2026-01-01', baseCurrency: 'EUR' },
    );

    expect(prepared.grossAmount).toBe('1');
    expect(prepared.commission).toBe('0.00000001');
    expect(prepared.cashEffect).toBe('-1.00000001');

    const identity = parseDecimal(prepared.grossAmount)
      .plus(parseDecimal(prepared.commission))
      .plus(parseDecimal(prepared.taxes))
      .plus(parseDecimal(prepared.withholdingTax))
      .plus(parseDecimal(prepared.cashEffect));
    expect(identity.isZero()).toBe(true);
  });

  it('keeps the sale cash identity at the persisted money scale', () => {
    const prepared = prepareTransaction(
      {
        type: 'SELL',
        quantity: '1.000000005',
        unitPrice: '1',
        commission: '0.00000001',
        taxes: '0.00000001',
        currency: 'EUR',
      },
      { tradeDate: '2026-01-01', baseCurrency: 'EUR' },
    );

    expect(prepared.grossAmount).toBe('1');
    const identity = parseDecimal(prepared.grossAmount)
      .minus(parseDecimal(prepared.commission))
      .minus(parseDecimal(prepared.taxes))
      .minus(parseDecimal(prepared.withholdingTax))
      .minus(parseDecimal(prepared.cashEffect));
    expect(identity.isZero()).toBe(true);
  });
});

describe('Phase 1 second audit — correction cash coherence', () => {
  it('rejects a quantity correction whose cash effect contradicts the quantity and gross', () => {
    const original = assetTransaction('BUY', '2', '100', {
      id: '01CASHBUY000000000000001',
    });

    let error: unknown;
    try {
      makeTransaction({
        id: '01CASHCORR00000000000001',
        type: 'ADJUSTMENT',
        tradeDate: '2026-01-02',
        createdAt: '2026-01-02T00:00:00.000Z',
        assetId: TEST_ASSET_ID,
        quantity: '-1',
        unitPrice: '100',
        grossAmount: '100',
        currency: 'EUR',
        cashEffect: '-100',
        correctionOf: original.id,
      });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError | undefined)?.code).toBe('INVALID_CORRECTION');
  });

  it('derives the cash effect of a quantity correction when it is omitted', () => {
    const buy = assetTransaction('BUY', '10', '100', { id: '01CASHBUY000000000000002' });
    const buyReduction = makeTransaction({
      id: '01CASHCORR00000000000002',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '-1',
      unitPrice: '100',
      currency: 'EUR',
      correctionOf: buy.id,
    });
    expect(buyReduction.cashEffect).toBe('100');

    const sale = assetTransaction('SELL', '4', '130', {
      id: '01CASHSELL00000000000001',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
    });
    const saleReversal = makeTransaction({
      id: '01CASHCORR00000000000003',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-03',
      createdAt: '2026-01-03T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      quantity: '2',
      unitPrice: '130',
      currency: 'EUR',
      correctionOf: sale.id,
    });
    expect(saleReversal.cashEffect).toBe('-260');
  });

  it('keeps manual cash-only corrections without a quantity', () => {
    const original = assetTransaction('BUY', '2', '100', {
      id: '01CASHBUY000000000000003',
    });
    const correction = makeTransaction({
      id: '01CASHCORR00000000000004',
      type: 'ADJUSTMENT',
      tradeDate: '2026-01-02',
      createdAt: '2026-01-02T00:00:00.000Z',
      assetId: TEST_ASSET_ID,
      currency: 'EUR',
      cashEffect: '-50',
      correctionOf: original.id,
    });

    expect(correction.quantity).toBeNull();
    expect(correction.cashEffect).toBe('-50');
  });
});

describe('Phase 1 audit — decimal precision', () => {
  it('allocates amounts above the JavaScript safe-integer range exactly', () => {
    const parts = allocateDecimals('9007199254740993.01', ['1', '1'], 2).map((part) =>
      part.toFixed(2),
    );

    expect(parts).toEqual(['4503599627370496.51', '4503599627370496.50']);
    expect(parts.reduce((sum, part) => sum.plus(part), parseDecimal('0')).toFixed(2)).toBe(
      '9007199254740993.01',
    );
  });

  it('does not silently round a decimal that is within the HTTP length limit', () => {
    const quantity = '1'.repeat(64);
    let prepared: ReturnType<typeof prepareTransaction> | undefined;

    try {
      prepared = prepareTransaction(
        { type: 'BUY', quantity, unitPrice: '1', currency: 'EUR' },
        { tradeDate: '2026-01-01', baseCurrency: 'EUR' },
      );
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      return;
    }

    // Accepting the value but rounding it to 28 significant digits would be a
    // silent financial-data change. A safe implementation must reject it or
    // preserve every digit.
    expect(prepared.grossAmount).toBe(quantity);
  });

  it('keeps gross and cash exact for an extreme but valid buy', () => {
    const prepared = prepareTransaction(
      {
        type: 'BUY',
        quantity: '10000000000000001',
        unitPrice: '1.25',
        currency: 'EUR',
      },
      { tradeDate: '2026-01-01', baseCurrency: 'EUR' },
    );

    expect(prepared.grossAmount).toBe('12500000000000001.25');
    expect(prepared.cashEffect).toBe('-12500000000000001.25');
  });

  it('accepts the maximum supported scale and significant digits without rounding', () => {
    const prepared = prepareTransaction(
      {
        type: 'BUY',
        quantity: '1.123456789012',
        unitPrice: '1234567890.1234567890',
        currency: 'EUR',
      },
      { tradeDate: '2026-01-01', baseCurrency: 'EUR' },
    );

    expect(prepared.quantity).toBe('1.123456789012');
    expect(prepared.unitPrice).toBe('1234567890.123456789');

    const maximumDigits = '1'.repeat(28);
    const boundary = prepareTransaction(
      { type: 'BUY', quantity: maximumDigits, unitPrice: '1', currency: 'EUR' },
      { tradeDate: '2026-01-01', baseCurrency: 'EUR' },
    );
    expect(boundary.quantity).toBe(maximumDigits);
  });

  it('rejects quantities, prices, money and FX above their declared scale', () => {
    const cases: Array<{ field: string; overrides: Record<string, string> }> = [
      { field: 'quantity', overrides: { quantity: '1.1234567890123', unitPrice: '1' } },
      { field: 'unit price', overrides: { quantity: '1', unitPrice: '1.12345678901' } },
      {
        field: 'commission',
        overrides: { quantity: '1', unitPrice: '1', commission: '1.123456789' },
      },
      {
        field: 'FX rate',
        overrides: { quantity: '1', unitPrice: '1', fxRateToBase: '1.1234567890123' },
      },
    ];

    for (const entry of cases) {
      let error: unknown;
      try {
        prepareTransaction(
          {
            type: 'BUY',
            currency: 'EUR',
            ...entry.overrides,
          },
          { tradeDate: '2026-01-01', baseCurrency: 'EUR' },
        );
      } catch (caught) {
        error = caught;
      }

      expect(error, entry.field).toBeInstanceOf(DomainError);
      expect((error as DomainError | undefined)?.code, entry.field).toBe('INVALID_DECIMAL');
    }
  });

  it('keeps realized results exact across an extreme FIFO replay', () => {
    const result = replayLedger([
      assetTransaction('BUY', '10000000000000001', '1.25', {
        id: '01TXAUDITLOT10000000000000',
      }),
      assetTransaction('BUY', '1', '2.5', {
        id: '01TXAUDITLOT20000000000000',
        tradeDate: '2026-01-02',
        createdAt: '2026-01-02T00:00:00.000Z',
      }),
      assetTransaction('SELL', '10000000000000002', '1.5', {
        id: '01TXAUDITSALE000000000000',
        tradeDate: '2026-01-03',
        createdAt: '2026-01-03T00:00:00.000Z',
      }),
    ]);

    expect(result.positions[0]!.quantity).toBe('0');
    expect(result.positions[0]!.realizedResult).toBe('2499999999999999.25');
    expect(
      result.consumptions
        .reduce((sum, entry) => sum.plus(entry.proceeds), parseDecimal('0'))
        .toFixed(),
    ).toBe('15000000000000003');
  });
});
