import { describe, expect, it } from 'vitest';
import {
  generateBackupCodes,
  hashBackupCode,
  normalizeBackupCode,
} from '../../src/infrastructure/auth/backup-codes';

describe('Backup codes', () => {
  it('generates ten unique, grouped codes', () => {
    const codes = generateBackupCodes();

    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const code of codes) {
      expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}(?:-[2-9A-HJ-NP-Z]{4}){3}$/u);
    }
  });

  it('normalizes case and separators before hashing', async () => {
    const first = await hashBackupCode('abcd-efgh-jklm-npqr');
    const second = await hashBackupCode('ABCD EFGH JKLM NPQR');

    expect(first).toBe(second);
    expect(normalizeBackupCode(' abcd-efgh ')).toBe('ABCDEFGH');
  });
});
