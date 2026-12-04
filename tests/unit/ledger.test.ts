import { describe, expect, it } from 'vitest';
import { replayLedger } from '../../src/domain/ledger';
import { makeTransaction, TEST_ACCOUNT_ID, TEST_ASSET_ID } from '../helpers/ledger';

describe('cash, dividends and multi-currency ledger replay', () => {
  it('derives cash per account and currency from transactions', () => {
    const result = replayLedger([
      makeTransaction({ type: 'DEPOSIT', grossAmount: '1000', currency: 'EUR' }),
      makeTransaction({ type: 'WITHDRAWAL', grossAmount: '100', currency: 'EUR' }),
    ]);

    expect(result.cash).toEqual([
      expect.objectContaining({
        accountId: TEST_ACCOUNT_ID,
        currency: 'EUR',
        balance: '900',
        negative: false,
      }),
    ]);
  });

  it('captures gross dividend, withholding and net cash effect', () => {
    const dividend = makeTransaction({
      type: 'DIVIDEND',
      grossAmount: '100',
      withholdingTax: '15',
      taxes: '5',
      currency: 'EUR',
      assetId: TEST_ASSET_ID,
    });

    expect(dividend.withholdingTax).toBe('15');
    expect(dividend.cashEffect).toBe('80');

    const result = replayLedger([dividend]);
    expect(result.cash[0]!.balance).toBe('80');
  });

  it('keeps separate USD and EUR cash buckets and preserves historical FX', () => {
    const result = replayLedger([
      makeTransaction({
        type: 'DEPOSIT',
        grossAmount: '1000',
        currency: 'EUR',
        id: '01TXDEPOSIT00000000000000',
        createdAt: '2026-01-01T00:00:01.000Z',
      }),
      makeTransaction({
        type: 'BUY',
        assetId: TEST_ASSET_ID,
        quantity: '10',
        unitPrice: '100',
        currency: 'USD',
        fxRateToBase: '0.92',
        id: '01TXBUYUSD000000000000000',
        createdAt: '2026-01-02T00:00:00.000Z',
      }),
    ]);

    const usd = result.cash.find((bucket) => bucket.currency === 'USD');
    const eur = result.cash.find((bucket) => bucket.currency === 'EUR');
    expect(usd).toMatchObject({ balance: '-1000', baseCostBasis: '-920', negative: true });
    expect(eur).toMatchObject({ balance: '1000', baseCostBasis: '1000' });

    const position = result.positions[0]!;
    expect(position.baseRemainingFifoCost).toBe('920');
    expect(result.lots[0]!.fxRateToBase).toBe('0.92');
  });

  it('moves value between currency buckets on an FX conversion with zero net base change', () => {
    const result = replayLedger([
      makeTransaction({ type: 'DEPOSIT', grossAmount: '1000', currency: 'EUR' }),
      makeTransaction({
        type: 'FX_CONVERSION',
        grossAmount: '100',
        currency: 'EUR',
        fxTargetCurrency: 'USD',
        fxRate: '1.1',
        fxTargetAmount: '110',
      }),
    ]);

    const eur = result.cash.find((bucket) => bucket.currency === 'EUR')!;
    const usd = result.cash.find((bucket) => bucket.currency === 'USD')!;
    expect(eur.balance).toBe('900');
    expect(usd.balance).toBe('110');
    expect(Number(eur.baseCostBasis) + Number(usd.baseCostBasis)).toBe(1000);
  });

  it('flags negative cash without inventing a balance', () => {
    const result = replayLedger([
      makeTransaction({ type: 'WITHDRAWAL', grossAmount: '50', currency: 'EUR' }),
    ]);

    expect(result.cash[0]!.balance).toBe('-50');
    expect(result.cash[0]!.negative).toBe(true);
    expect(result.warnings[0]).toMatch(/Negative cash/u);
  });

  it('reconstructs a full scenario with trades, dividends, fees and partial sales', () => {
    const transactions = [
      makeTransaction({ type: 'DEPOSIT', grossAmount: '5000', currency: 'EUR' }),
      makeTransaction({
        type: 'BUY',
        assetId: TEST_ASSET_ID,
        quantity: '10',
        unitPrice: '100.10',
        commission: '1',
        currency: 'EUR',
      }),
      makeTransaction({
        type: 'BUY',
        assetId: TEST_ASSET_ID,
        quantity: '5',
        unitPrice: '120.20',
        commission: '1',
        currency: 'EUR',
      }),
      makeTransaction({
        type: 'DIVIDEND',
        assetId: TEST_ASSET_ID,
        grossAmount: '20.00',
        withholdingTax: '3.00',
        currency: 'EUR',
      }),
      makeTransaction({
        type: 'SELL',
        assetId: TEST_ASSET_ID,
        quantity: '12',
        unitPrice: '130.30',
        commission: '2',
        currency: 'EUR',
      }),
      makeTransaction({ type: 'FEE', grossAmount: '4.50', currency: 'EUR' }),
    ];

    const result = replayLedger(transactions);
    const position = result.positions[0]!;

    expect(position.quantity).toBe('3');
    expect(position.realizedResult).toBe('318.8');
    expect(result.cash[0]!.balance).toBe('4970.1');
    expect(result.lots.filter((lot) => Number(lot.quantityRemaining) > 0)).toHaveLength(1);
  });

  it('keeps decimal precision for awkward fractional quantities', () => {
    const result = replayLedger([
      makeTransaction({
        type: 'BUY',
        assetId: TEST_ASSET_ID,
        quantity: '3',
        unitPrice: '10',
        currency: 'EUR',
      }),
      makeTransaction({
        type: 'SELL',
        assetId: TEST_ASSET_ID,
        quantity: '0.333333333333',
        unitPrice: '20',
        currency: 'EUR',
      }),
    ]);

    expect(result.positions[0]!.quantity).toBe('2.666666666667');
    expect(result.consumptions[0]!.quantity).toBe('0.333333333333');
    expect(result.consumptions[0]!.proceeds).toBe('6.66666667');
  });
});
