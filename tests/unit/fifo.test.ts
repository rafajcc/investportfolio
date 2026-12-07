import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/domain/errors';
import { replayLedger } from '../../src/domain/ledger';
import { assetTransaction, makeTransaction, TEST_ASSET_ID } from '../helpers/ledger';

describe('FIFO lot engine', () => {
  it('passes the mandatory 10 + 10 / sell 12 scenario exactly', () => {
    const transactions = [
      assetTransaction('BUY', '10', '100'),
      assetTransaction('BUY', '10', '120'),
      assetTransaction('SELL', '12', '130'),
    ];

    const result = replayLedger(transactions);
    const position = result.positions.find((entry) => entry.assetId === TEST_ASSET_ID);

    expect(result.consumptions).toHaveLength(2);
    expect(result.consumptions.map((entry) => entry.quantity)).toEqual(['10', '2']);
    expect(result.consumptions.reduce((sum, entry) => sum + Number(entry.realizedGain), 0)).toBe(
      320,
    );

    expect(position).toMatchObject({
      quantity: '8',
      remainingFifoCost: '960',
      realizedResult: '320',
    });
    expect(result.lots.filter((lot) => Number(lot.quantityRemaining) > 0)).toHaveLength(1);
  });

  it('includes buy fees in basis and deducts sell fees from proceeds', () => {
    const transactions = [
      assetTransaction('BUY', '10', '100', { commission: '5' }),
      assetTransaction('BUY', '5', '120', { commission: '5' }),
      assetTransaction('SELL', '12', '130', { commission: '6' }),
    ];

    const position = replayLedger(transactions).positions[0]!;
    expect(position.quantity).toBe('3');
    expect(position.remainingFifoCost).toBe('363');
    expect(position.realizedResult).toBe('307');
  });

  it('handles partial and full sales, leaving no open lots', () => {
    const result = replayLedger([
      assetTransaction('BUY', '10', '100'),
      assetTransaction('SELL', '4', '110'),
      assetTransaction('SELL', '6', '120'),
    ]);

    expect(result.lots[0]!.quantityRemaining).toBe('0');
    expect(result.positions[0]!.quantity).toBe('0');
    expect(result.positions[0]!.remainingFifoCost).toBe('0');
    expect(result.positions[0]!.realizedResult).toBe('160');
  });

  it('rejects an oversell with INSUFFICIENT_LOTS', () => {
    const transactions = [
      assetTransaction('BUY', '10', '100'),
      assetTransaction('SELL', '11', '120'),
    ];

    try {
      replayLedger(transactions);
      throw new Error('Expected the replay to reject the oversell');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainError);
      expect((error as DomainError).code).toBe('INSUFFICIENT_LOTS');
    }
  });

  it('keeps same-day acquisitions in ledger order and consumes the oldest first', () => {
    const result = replayLedger([
      assetTransaction('BUY', '5', '10'),
      assetTransaction('BUY', '5', '20'),
      assetTransaction('SELL', '5', '30'),
    ]);

    expect(result.consumptions[0]!.acquiredDate).toBe('2026-01-01');
    expect(result.consumptions[0]!.costBasis).toBe('50');
    expect(result.positions[0]!.remainingFifoCost).toBe('100');
  });

  it('reconstructs deterministically from an independent replay', () => {
    const transactions = [
      assetTransaction('BUY', '10', '100'),
      assetTransaction('BUY', '10', '120'),
      assetTransaction('SELL', '12', '130'),
    ];

    expect(replayLedger(transactions)).toEqual(replayLedger(transactions));
  });

  it('applies an adjustment as an append-only correction delta', () => {
    const original = assetTransaction('BUY', '10', '100', { id: '01TXORIGINAL0000000000000' });
    const adjustment = makeTransaction({
      id: '01TXADJUSTMENT00000000000',
      type: 'ADJUSTMENT',
      assetId: TEST_ASSET_ID,
      quantity: '-2',
      unitPrice: '100',
      currency: 'EUR',
      correctionOf: original.id,
      createdAt: '2026-01-02T00:00:00.000Z',
    });

    const result = replayLedger([original, adjustment]);
    expect(result.transactions[0]).toBe(original);
    expect(original.quantity).toBe('10');
    expect(result.positions[0]!.quantity).toBe('8');
    expect(result.positions[0]!.remainingFifoCost).toBe('800');
    // A technical correction reduces the lot; it does not recognize a disposal.
    expect(result.positions[0]!.realizedResult).toBe('0');
    expect(result.consumptions[0]!.reason).toBe('adjustment');
  });
});
