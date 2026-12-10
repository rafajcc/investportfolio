import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database } from '../client';
import {
  watchlistItems,
  watchlists,
  type NewWatchlistItemRow,
  type NewWatchlistRow,
  type WatchlistItemRow,
  type WatchlistRow,
} from '../schema';

export async function listWatchlists(db: Database, portfolioId: string): Promise<WatchlistRow[]> {
  return db
    .select()
    .from(watchlists)
    .where(eq(watchlists.portfolioId, portfolioId))
    .orderBy(asc(watchlists.createdAt), asc(watchlists.name));
}

export async function getWatchlist(
  db: Database,
  portfolioId: string,
  watchlistId: string,
): Promise<WatchlistRow | undefined> {
  const rows = await db.select().from(watchlists).where(eq(watchlists.id, watchlistId)).limit(1);
  const row = rows[0];
  if (!row || row.portfolioId !== portfolioId) {
    return undefined;
  }
  return row;
}

export async function insertWatchlist(db: Database, value: NewWatchlistRow): Promise<WatchlistRow> {
  const rows = await db.insert(watchlists).values(value).returning();
  const row = rows[0];
  if (!row) {
    throw new Error('Failed to insert watchlist');
  }
  return row;
}

export async function updateWatchlist(
  db: Database,
  watchlistId: string,
  value: Partial<NewWatchlistRow>,
): Promise<WatchlistRow | undefined> {
  const rows = await db
    .update(watchlists)
    .set(value)
    .where(eq(watchlists.id, watchlistId))
    .returning();
  return rows[0];
}

export async function deleteWatchlist(db: Database, watchlistId: string): Promise<void> {
  await db.delete(watchlists).where(eq(watchlists.id, watchlistId));
}

export async function listWatchlistItems(
  db: Database,
  watchlistIds: readonly string[],
): Promise<WatchlistItemRow[]> {
  if (watchlistIds.length === 0) {
    return [];
  }
  return db
    .select()
    .from(watchlistItems)
    .where(inArray(watchlistItems.watchlistId, [...watchlistIds]))
    .orderBy(asc(watchlistItems.createdAt), asc(watchlistItems.id));
}

export async function listItemsForWatchlist(
  db: Database,
  watchlistId: string,
): Promise<WatchlistItemRow[]> {
  return db
    .select()
    .from(watchlistItems)
    .where(eq(watchlistItems.watchlistId, watchlistId))
    .orderBy(asc(watchlistItems.createdAt), asc(watchlistItems.id));
}

export async function getWatchlistItem(
  db: Database,
  watchlistId: string,
  assetId: string,
): Promise<WatchlistItemRow | undefined> {
  const rows = await db
    .select()
    .from(watchlistItems)
    .where(and(eq(watchlistItems.watchlistId, watchlistId), eq(watchlistItems.assetId, assetId)))
    .limit(1);
  return rows[0];
}

export async function insertWatchlistItem(
  db: Database,
  value: NewWatchlistItemRow,
): Promise<WatchlistItemRow> {
  const rows = await db.insert(watchlistItems).values(value).returning();
  const row = rows[0];
  if (!row) {
    throw new Error('Failed to insert watchlist item');
  }
  return row;
}

export async function deleteWatchlistItem(db: Database, id: string): Promise<void> {
  await db.delete(watchlistItems).where(eq(watchlistItems.id, id));
}
