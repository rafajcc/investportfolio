import { describe, expect, it } from 'vitest';
import { DomainError } from '../../src/domain/errors';
import {
  allocateDecimals,
  createMoney,
  addMoney,
  convertMoney,
  formatDecimal,
  normaliseDecimal,
  normaliseInputDecimal,
  parseDecimal,
} from '../../src/domain/money';

describe('decimal money primitives', () => {
  it('adds decimals exactly without binary floating point drift', () => {
    const result = addMoney(createMoney('0.1', 'EUR'), createMoney('0.2', 'EUR'));
    expect(result.amount.toFixed()).toBe('0.3');
  });

  it('stores canonical decimals and normalises negative zero', () => {
    expect(normaliseDecimal('-0', 8)).toBe('0');
    expect(normaliseInputDecimal('000.5000', 8)).toBe('0.5');
    expect(normaliseInputDecimal('1.230000000', 8)).toBe('1.23');
  });

  it('rounds half-even at persistence and half-up for display', () => {
    expect(normaliseDecimal('1.005', 2)).toBe('1');
    expect(normaliseDecimal('1.015', 2)).toBe('1.02');
    expect(formatDecimal('1.005', 2)).toBe('1.01');
    expect(formatDecimal('2.5', 2)).toBe('2.50');
  });

  it('rejects exponent notation and non-canonical input at the strict parser', () => {
    for (const value of ['1e10', '+1', '.5', '1.', '01.2', '', ' 1', 'NaN', 'Infinity']) {
      expect(() => parseDecimal(value)).toThrow(DomainError);
    }
  });

  it('converts with an explicit rate and rejects currency arithmetic mismatches', () => {
    const converted = convertMoney(createMoney('100', 'USD'), '0.92', 'EUR');
    expect(converted.currency).toBe('EUR');
    expect(converted.amount.toFixed()).toBe('92');

    expect(() => addMoney(createMoney('1', 'EUR'), createMoney('1', 'USD'))).toThrow(
      /share a currency/u,
    );
  });

  it('allocates by largest remainder so the parts sum exactly', () => {
    const parts = allocateDecimals('100', ['1', '1', '1'], 2).map((part) => part.toFixed(2));
    expect(parts).toEqual(['33.34', '33.33', '33.33']);
    expect(parts.reduce((sum, part) => sum.plus(part), parseDecimal('0')).toFixed(2)).toBe(
      '100.00',
    );
  });

  it('allocates negative and zero amounts deterministically', () => {
    expect(allocateDecimals('-0.03', ['1', '1'], 2).map((part) => part.toFixed(2))).toEqual([
      '-0.02',
      '-0.01',
    ]);
    expect(allocateDecimals('0', ['1', '1'], 2).map((part) => part.toFixed(2))).toEqual([
      '0.00',
      '0.00',
    ]);
  });
});
