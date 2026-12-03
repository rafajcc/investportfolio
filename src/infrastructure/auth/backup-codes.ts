import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '../db/client';
import { authBackupCodes } from '../db/schema';
import { sha256Hex } from './crypto';

const BACKUP_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const BACKUP_CODE_LENGTH = 16;
const BACKUP_CODE_GROUP_SIZE = 4;
const DEFAULT_BACKUP_CODE_COUNT = 10;

/**
 * Returns a human-readable code such as `ABCD-EFGH-JKLM-NPQR`.
 * 16 characters from a 32-symbol alphabet carry 80 bits of entropy.
 */
export function generateBackupCodes(
  count = DEFAULT_BACKUP_CODE_COUNT,
  length = BACKUP_CODE_LENGTH,
): string[] {
  const codes = new Set<string>();

  while (codes.size < count) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);

    let raw = '';
    for (const byte of bytes) {
      // The alphabet has exactly 32 symbols, so `byte & 31` is unbiased.
      raw += BACKUP_CODE_ALPHABET[byte & 31];
    }

    const groups: string[] = [];
    for (let index = 0; index < raw.length; index += BACKUP_CODE_GROUP_SIZE) {
      groups.push(raw.slice(index, index + BACKUP_CODE_GROUP_SIZE));
    }
    codes.add(groups.join('-'));
  }

  return [...codes];
}

export function normalizeBackupCode(code: string): string {
  return code.replaceAll(/[\s-]+/gu, '').toUpperCase();
}

export async function hashBackupCode(code: string): Promise<string> {
  return sha256Hex(normalizeBackupCode(code));
}

/**
 * Atomically marks an unused backup code as consumed. A conditional UPDATE is
 * the atomic primitive because D1 has no interactive transactions.
 */
export async function consumeBackupCode(
  db: Database,
  userId: string,
  code: string,
  usedAt: string,
): Promise<boolean> {
  const codeHash = await hashBackupCode(code);
  const result = await db
    .update(authBackupCodes)
    .set({ usedAt })
    .where(
      and(
        eq(authBackupCodes.userId, userId),
        eq(authBackupCodes.codeHash, codeHash),
        isNull(authBackupCodes.usedAt),
      ),
    )
    .run();

  return result.meta.changes === 1;
}
