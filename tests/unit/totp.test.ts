import { describe, expect, it } from 'vitest';
import { generateTotp, verifyTotp } from '../../src/infrastructure/auth/totp';

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const FIXED_NOW_MS = 1_767_225_600_000;
const PERIOD_MS = 30_000;

describe('TOTP verification', () => {
  it('accepts the current code', () => {
    const code = generateTotp(SECRET, FIXED_NOW_MS);
    expect(verifyTotp(SECRET, code, FIXED_NOW_MS)).toBe(true);
  });

  it('accepts adjacent time steps inside the configured window', () => {
    const previousCode = generateTotp(SECRET, FIXED_NOW_MS - PERIOD_MS);
    const nextCode = generateTotp(SECRET, FIXED_NOW_MS + PERIOD_MS);

    expect(verifyTotp(SECRET, previousCode, FIXED_NOW_MS)).toBe(true);
    expect(verifyTotp(SECRET, nextCode, FIXED_NOW_MS)).toBe(true);
  });

  it('rejects codes outside the configured window', () => {
    const tooOld = generateTotp(SECRET, FIXED_NOW_MS - 2 * PERIOD_MS);
    const tooNew = generateTotp(SECRET, FIXED_NOW_MS + 2 * PERIOD_MS);

    expect(verifyTotp(SECRET, tooOld, FIXED_NOW_MS)).toBe(false);
    expect(verifyTotp(SECRET, tooNew, FIXED_NOW_MS)).toBe(false);
  });

  it('rejects malformed or non-numeric tokens', () => {
    expect(verifyTotp(SECRET, '', FIXED_NOW_MS)).toBe(false);
    expect(verifyTotp(SECRET, '12345', FIXED_NOW_MS)).toBe(false);
    expect(verifyTotp(SECRET, 'abcdef', FIXED_NOW_MS)).toBe(false);
  });
});
