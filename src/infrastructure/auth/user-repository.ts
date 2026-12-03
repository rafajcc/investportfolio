import { eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client';
import { users, type UserRow } from '../db/schema';

export async function findUserByEmail(db: Database, email: string): Promise<UserRow | undefined> {
  return db.select().from(users).where(eq(users.email, email)).limit(1).get();
}

export async function findUserById(db: Database, userId: string): Promise<UserRow | undefined> {
  return db.select().from(users).where(eq(users.id, userId)).limit(1).get();
}

export async function findFirstUser(db: Database): Promise<UserRow | undefined> {
  return db.select().from(users).limit(1).get();
}

export async function createOwnerUser(
  db: Database,
  email: string,
  displayName: string | undefined,
  nowIso: string,
): Promise<UserRow> {
  await db
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      email,
      displayName: displayName?.trim() || null,
      baseCurrency: 'EUR',
      locale: 'en-IE',
      timezone: 'Europe/Dublin',
      sessionVersion: 1,
      lastLoginAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    })
    .onConflictDoNothing({ target: users.email });

  const user = await findUserByEmail(db, email);
  if (!user) {
    throw new Error('Failed to create or load the owner user');
  }
  return user;
}

export async function recordLastLogin(db: Database, userId: string, nowIso: string): Promise<void> {
  await db
    .update(users)
    .set({ lastLoginAt: nowIso, updatedAt: nowIso })
    .where(eq(users.id, userId));
}

export async function bumpSessionVersion(
  db: Database,
  userId: string,
  nowIso: string,
): Promise<number> {
  const updated = await db
    .update(users)
    .set({
      sessionVersion: sql`${users.sessionVersion} + 1`,
      updatedAt: nowIso,
    })
    .where(eq(users.id, userId))
    .returning({ sessionVersion: users.sessionVersion });

  const row = updated[0];
  if (!row) {
    throw new Error('Owner user not found while revoking sessions');
  }
  return row.sessionVersion;
}
