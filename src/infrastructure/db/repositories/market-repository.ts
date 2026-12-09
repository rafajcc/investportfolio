import { and, asc, desc, eq, gte, inArray, lte, type SQL } from 'drizzle-orm';
import type { Database } from '../client';
import {
  assetFundamentals,
  assetPrices,
  marketDividends,
  marketFxRates,
  marketQuotes,
  type AssetFundamentalRow,
  type AssetPriceRow,
  type MarketDividendRow,
  type MarketFxRateRow,
  type MarketQuoteRow,
  type NewAssetFundamentalRow,
  type NewAssetPriceRow,
  type NewMarketDividendRow,
  type NewMarketFxRateRow,
  type NewMarketQuoteRow,
} from '../schema';

export async function listMarketQuotes(
  db: Database,
  assetIds?: readonly string[],
): Promise<MarketQuoteRow[]> {
  const query = db.select().from(marketQuotes);
  if (assetIds && assetIds.length > 0) {
    return query
      .where(inArray(marketQuotes.assetId, [...assetIds]))
      .orderBy(asc(marketQuotes.assetId), desc(marketQuotes.fetchedAt));
  }
  return query.orderBy(asc(marketQuotes.assetId), desc(marketQuotes.fetchedAt));
}

export async function getLatestMarketQuote(
  db: Database,
  assetId: string,
): Promise<MarketQuoteRow | undefined> {
  return db
    .select()
    .from(marketQuotes)
    .where(eq(marketQuotes.assetId, assetId))
    .orderBy(desc(marketQuotes.fetchedAt))
    .limit(1)
    .get();
}

export async function upsertMarketQuote(
  db: Database,
  value: NewMarketQuoteRow,
): Promise<MarketQuoteRow> {
  const rows = await db
    .insert(marketQuotes)
    .values(value)
    .onConflictDoUpdate({
      target: [marketQuotes.assetId, marketQuotes.source],
      set: {
        price: value.price,
        currency: value.currency,
        asOf: value.asOf,
        fetchedAt: value.fetchedAt,
        quality: value.quality,
        previousClose: value.previousClose ?? null,
        change: value.change ?? null,
        changePercent: value.changePercent ?? null,
        week52Low: value.week52Low ?? null,
        week52High: value.week52High ?? null,
        marketState: value.marketState ?? null,
        note: value.note ?? null,
      },
    })
    .returning();
  const row = rows[0];
  if (!row) throw new Error('Failed to upsert market quote');
  return row;
}

export async function listAssetPrices(
  db: Database,
  assetId: string,
  from?: string,
  to?: string,
): Promise<AssetPriceRow[]> {
  const conditions: SQL[] = [eq(assetPrices.assetId, assetId)];
  if (from) conditions.push(gte(assetPrices.priceDate, from));
  if (to) conditions.push(lte(assetPrices.priceDate, to));
  return db
    .select()
    .from(assetPrices)
    .where(and(...conditions))
    .orderBy(asc(assetPrices.priceDate));
}

export async function upsertAssetPrice(
  db: Database,
  value: NewAssetPriceRow,
): Promise<AssetPriceRow> {
  const rows = await db
    .insert(assetPrices)
    .values(value)
    .onConflictDoUpdate({
      target: [assetPrices.assetId, assetPrices.source, assetPrices.priceDate],
      set: {
        open: value.open ?? null,
        high: value.high ?? null,
        low: value.low ?? null,
        close: value.close,
        adjustedClose: value.adjustedClose ?? null,
        volume: value.volume ?? null,
        currency: value.currency,
        fetchedAt: value.fetchedAt,
      },
    })
    .returning();
  const row = rows[0];
  if (!row) throw new Error('Failed to upsert asset price');
  return row;
}

export async function listFundamentals(
  db: Database,
  assetIds?: readonly string[],
): Promise<AssetFundamentalRow[]> {
  const query = db.select().from(assetFundamentals);
  if (assetIds && assetIds.length > 0) {
    return query
      .where(inArray(assetFundamentals.assetId, [...assetIds]))
      .orderBy(asc(assetFundamentals.assetId));
  }
  return query.orderBy(asc(assetFundamentals.assetId));
}

export async function upsertFundamental(
  db: Database,
  value: NewAssetFundamentalRow,
): Promise<AssetFundamentalRow> {
  const rows = await db
    .insert(assetFundamentals)
    .values(value)
    .onConflictDoUpdate({
      target: [assetFundamentals.assetId, assetFundamentals.source],
      set: {
        asOf: value.asOf,
        fetchedAt: value.fetchedAt,
        currency: value.currency,
        peRatio: value.peRatio ?? null,
        week52Low: value.week52Low ?? null,
        week52High: value.week52High ?? null,
        previousClose: value.previousClose ?? null,
        change: value.change ?? null,
        changePercent: value.changePercent ?? null,
        marketCap: value.marketCap ?? null,
        eps: value.eps ?? null,
        note: value.note ?? null,
      },
    })
    .returning();
  const row = rows[0];
  if (!row) throw new Error('Failed to upsert fundamental');
  return row;
}

export async function listMarketDividends(
  db: Database,
  assetIds?: readonly string[],
): Promise<MarketDividendRow[]> {
  const query = db.select().from(marketDividends);
  if (assetIds && assetIds.length > 0) {
    return query
      .where(inArray(marketDividends.assetId, [...assetIds]))
      .orderBy(asc(marketDividends.assetId), desc(marketDividends.exDate));
  }
  return query.orderBy(asc(marketDividends.assetId), desc(marketDividends.exDate));
}

export async function upsertMarketDividend(
  db: Database,
  value: NewMarketDividendRow,
): Promise<MarketDividendRow> {
  const rows = await db
    .insert(marketDividends)
    .values(value)
    .onConflictDoUpdate({
      target: [marketDividends.assetId, marketDividends.source, marketDividends.exDate],
      set: {
        payDate: value.payDate ?? null,
        amount: value.amount,
        currency: value.currency,
        frequency: value.frequency ?? null,
        status: value.status ?? 'announced',
        fetchedAt: value.fetchedAt,
        note: value.note ?? null,
      },
    })
    .returning();
  const row = rows[0];
  if (!row) throw new Error('Failed to upsert market dividend');
  return row;
}

export async function listMarketFxRates(
  db: Database,
  portfolioId: string,
  filters: { fromCurrency?: string; toCurrency?: string } = {},
): Promise<MarketFxRateRow[]> {
  const conditions: SQL[] = [eq(marketFxRates.portfolioId, portfolioId)];
  if (filters.fromCurrency) {
    conditions.push(eq(marketFxRates.fromCurrency, filters.fromCurrency));
  }
  if (filters.toCurrency) {
    conditions.push(eq(marketFxRates.toCurrency, filters.toCurrency));
  }
  return db
    .select()
    .from(marketFxRates)
    .where(and(...conditions))
    .orderBy(desc(marketFxRates.rateDate), asc(marketFxRates.source));
}

export async function getLatestMarketFxRate(
  db: Database,
  portfolioId: string,
  fromCurrency: string,
  toCurrency: string,
  asOf?: string,
): Promise<MarketFxRateRow | undefined> {
  const conditions: SQL[] = [
    eq(marketFxRates.portfolioId, portfolioId),
    eq(marketFxRates.fromCurrency, fromCurrency),
    eq(marketFxRates.toCurrency, toCurrency),
  ];
  if (asOf) {
    conditions.push(lte(marketFxRates.rateDate, asOf));
  }
  return db
    .select()
    .from(marketFxRates)
    .where(and(...conditions))
    .orderBy(desc(marketFxRates.rateDate), desc(marketFxRates.fetchedAt))
    .limit(1)
    .get();
}

export async function upsertMarketFxRate(
  db: Database,
  value: NewMarketFxRateRow,
): Promise<MarketFxRateRow> {
  const rows = await db
    .insert(marketFxRates)
    .values(value)
    .onConflictDoUpdate({
      target: [
        marketFxRates.portfolioId,
        marketFxRates.fromCurrency,
        marketFxRates.toCurrency,
        marketFxRates.rateDate,
        marketFxRates.source,
      ],
      set: {
        rate: value.rate,
        quality: value.quality,
        fetchedAt: value.fetchedAt,
        note: value.note ?? null,
      },
    })
    .returning();
  const row = rows[0];
  if (!row) throw new Error('Failed to upsert market FX rate');
  return row;
}
