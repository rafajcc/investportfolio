import { sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/**
 * Single owner user. The TOTP secret and session signing key are Worker secrets,
 * not database columns. `sessionVersion` is the only server-side revocation state.
 */
export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  baseCurrency: text('base_currency').notNull().default('EUR'),
  locale: text('locale').notNull().default('en-IE'),
  timezone: text('timezone').notNull().default('Europe/Dublin'),
  sessionVersion: integer('session_version').notNull().default(1),
  lastLoginAt: text('last_login_at'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

/**
 * Single-use recovery codes. Only SHA-256 hashes are stored; the plaintext is
 * returned exactly once at generation time.
 */
export const authBackupCodes = sqliteTable(
  'auth_backup_codes',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull().unique(),
    createdAt: text('created_at').notNull(),
    usedAt: text('used_at'),
  },
  (table) => [index('idx_backup_codes_user').on(table.userId, table.usedAt)],
);

/**
 * Login attempt history used for per-IP and global throttling. IP addresses are
 * stored only as an HMAC-SHA256 digest.
 */
export const authAttempts = sqliteTable(
  'auth_attempts',
  {
    id: text('id').primaryKey(),
    ipHash: text('ip_hash').notNull(),
    attemptedAt: text('attempted_at').notNull(),
    success: integer('success', { mode: 'boolean' }).notNull(),
  },
  (table) => [
    index('idx_auth_attempts_ip').on(table.ipHash, table.attemptedAt),
    check('auth_attempts_success_check', sql`${table.success} in (0, 1)`),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
export type AuthBackupCodeRow = typeof authBackupCodes.$inferSelect;
export type AuthAttemptRow = typeof authAttempts.$inferSelect;
