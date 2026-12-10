import { DomainError } from '../domain/errors';
import { newId } from '../domain/ids';
import type { Database } from '../infrastructure/db/client';
import { getAsset, listAssets } from '../infrastructure/db/repositories/finance-repository';
import { listMarketQuotes } from '../infrastructure/db/repositories/market-repository';
import {
  deleteWatchlist,
  deleteWatchlistItem,
  getWatchlist,
  getWatchlistItem,
  insertWatchlist,
  insertWatchlistItem,
  listWatchlistItems,
  listWatchlists,
  updateWatchlist,
} from '../infrastructure/db/repositories/watchlist-repository';
import type {
  AssetRow,
  MarketQuoteRow,
  WatchlistItemRow,
  WatchlistRow,
} from '../infrastructure/db/schema';
import type { Watchlist, WatchlistItem } from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { displayedQuoteQuality, toMarketQuote } from './market-data-service';

function latestQuotesByAsset(rows: MarketQuoteRow[]): Map<string, MarketQuoteRow> {
  const map = new Map<string, MarketQuoteRow>();
  for (const row of rows) {
    if (!map.has(row.assetId)) {
      map.set(row.assetId, row);
    }
  }
  return map;
}

function toWatchlistItem(
  row: WatchlistItemRow,
  asset: AssetRow | undefined,
  quote: MarketQuoteRow | undefined,
): WatchlistItem {
  const mapped = quote ? toMarketQuote(quote) : null;
  return {
    id: row.id,
    watchlistId: row.watchlistId,
    assetId: row.assetId,
    assetName: asset?.name ?? 'Unknown asset',
    assetType: (asset?.assetType as WatchlistItem['assetType']) ?? 'other',
    ticker: asset?.ticker ?? null,
    isin: asset?.isin ?? null,
    market: asset?.market ?? null,
    quoteCurrency: asset?.quoteCurrency ?? 'EUR',
    addedAt: row.createdAt,
    quote: mapped ? { ...mapped, quality: displayedQuoteQuality(mapped) } : null,
  };
}

async function requireEditablePortfolio(db: Database, userId: string, portfolioId: string) {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  if (portfolio.isArchived) {
    throw new DomainError('CONFLICT', 'Cannot change watchlists in an archived portfolio.');
  }
  return portfolio;
}

async function buildWatchlists(db: Database, rows: WatchlistRow[]): Promise<Watchlist[]> {
  if (rows.length === 0) {
    return [];
  }
  const assets = await listAssets(db);
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const items = await listWatchlistItems(
    db,
    rows.map((row) => row.id),
  );
  const quoteRows = await listMarketQuotes(
    db,
    items.map((item) => item.assetId),
  );
  const quotes = latestQuotesByAsset(quoteRows);
  const itemsByWatchlist = new Map<string, WatchlistItem[]>();
  for (const item of items) {
    const list = itemsByWatchlist.get(item.watchlistId) ?? [];
    list.push(toWatchlistItem(item, assetById.get(item.assetId), quotes.get(item.assetId)));
    itemsByWatchlist.set(item.watchlistId, list);
  }

  return rows.map((row) => ({
    id: row.id,
    portfolioId: row.portfolioId,
    name: row.name,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    items: itemsByWatchlist.get(row.id) ?? [],
  }));
}

export async function getWatchlists(
  db: Database,
  userId: string,
  portfolioId: string,
): Promise<Watchlist[]> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  return buildWatchlists(db, await listWatchlists(db, portfolioId));
}

export async function getWatchlistById(
  db: Database,
  userId: string,
  portfolioId: string,
  watchlistId: string,
): Promise<Watchlist> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const row = await getWatchlist(db, portfolioId, watchlistId);
  if (!row) {
    throw new DomainError('NOT_FOUND', 'Watchlist not found.');
  }
  const [watchlist] = await buildWatchlists(db, [row]);
  if (!watchlist) {
    throw new DomainError('NOT_FOUND', 'Watchlist not found.');
  }
  return watchlist;
}

export async function createWatchlist(
  db: Database,
  userId: string,
  portfolioId: string,
  input: { name: string },
  nowIso: string,
): Promise<Watchlist> {
  await requireEditablePortfolio(db, userId, portfolioId);
  const row = await insertWatchlist(db, {
    id: newId(),
    portfolioId,
    name: input.name.trim(),
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  return getWatchlistById(db, userId, portfolioId, row.id);
}

export async function renameWatchlist(
  db: Database,
  userId: string,
  portfolioId: string,
  watchlistId: string,
  input: { name: string },
  nowIso: string,
): Promise<Watchlist> {
  await requireEditablePortfolio(db, userId, portfolioId);
  const existing = await getWatchlist(db, portfolioId, watchlistId);
  if (!existing) {
    throw new DomainError('NOT_FOUND', 'Watchlist not found.');
  }
  await updateWatchlist(db, watchlistId, {
    name: input.name.trim(),
    updatedAt: nowIso,
  });
  return getWatchlistById(db, userId, portfolioId, watchlistId);
}

export async function removeWatchlist(
  db: Database,
  userId: string,
  portfolioId: string,
  watchlistId: string,
): Promise<void> {
  await requireEditablePortfolio(db, userId, portfolioId);
  const existing = await getWatchlist(db, portfolioId, watchlistId);
  if (!existing) {
    throw new DomainError('NOT_FOUND', 'Watchlist not found.');
  }
  await deleteWatchlist(db, watchlistId);
}

export async function addWatchlistItem(
  db: Database,
  userId: string,
  portfolioId: string,
  watchlistId: string,
  assetId: string,
  nowIso: string,
): Promise<Watchlist> {
  await requireEditablePortfolio(db, userId, portfolioId);
  const watchlist = await getWatchlist(db, portfolioId, watchlistId);
  if (!watchlist) {
    throw new DomainError('NOT_FOUND', 'Watchlist not found.');
  }
  const asset = await getAsset(db, assetId);
  if (!asset) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }
  if (!asset.isActive) {
    throw new DomainError('CONFLICT', 'Archived assets cannot be added to a watchlist.');
  }
  const existing = await getWatchlistItem(db, watchlistId, assetId);
  if (existing) {
    throw new DomainError('CONFLICT', 'This asset is already in the watchlist.');
  }
  await insertWatchlistItem(db, {
    id: newId(),
    watchlistId,
    assetId,
    createdAt: nowIso,
  });
  await updateWatchlist(db, watchlistId, { updatedAt: nowIso });
  return getWatchlistById(db, userId, portfolioId, watchlistId);
}

export async function removeWatchlistItem(
  db: Database,
  userId: string,
  portfolioId: string,
  watchlistId: string,
  assetId: string,
  nowIso: string,
): Promise<Watchlist> {
  await requireEditablePortfolio(db, userId, portfolioId);
  const watchlist = await getWatchlist(db, portfolioId, watchlistId);
  if (!watchlist) {
    throw new DomainError('NOT_FOUND', 'Watchlist not found.');
  }
  const item = await getWatchlistItem(db, watchlistId, assetId);
  if (!item) {
    throw new DomainError('NOT_FOUND', 'Watchlist item not found.');
  }
  await deleteWatchlistItem(db, item.id);
  await updateWatchlist(db, watchlistId, { updatedAt: nowIso });
  return getWatchlistById(db, userId, portfolioId, watchlistId);
}
