import { describe, expect, it } from 'vitest';
import { displayMoney } from '../../src/web/format';

describe('Phase 1 second audit — dashboard money rounding', () => {
  it('rounds half-up instead of truncating', () => {
    expect(displayMoney('1.004', 'EUR')).toBe('1.00 EUR');
    expect(displayMoney('1.005', 'EUR')).toBe('1.01 EUR');
    expect(displayMoney('1.006', 'EUR')).toBe('1.01 EUR');
  });

  it('preserves grouping, sign and currency', () => {
    expect(displayMoney('1234567.8', 'EUR')).toBe('1,234,567.80 EUR');
    expect(displayMoney('-1.005', 'USD')).toBe('−1.01 USD');
    expect(displayMoney(null, 'EUR')).toBe('—');
  });
});
