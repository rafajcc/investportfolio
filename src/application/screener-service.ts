import { normaliseDecimal, parseDecimal, SCALES } from '../domain/money/decimal';
import type { Database } from '../infrastructure/db/client';
import { listAssets } from '../infrastructure/db/repositories/finance-repository';
import {
  listFundamentals,
  listMarketQuotes,
} from '../infrastructure/db/repositories/market-repository';
import type { AssetRow, MarketQuoteRow } from '../infrastructure/db/schema';
import type {
  AssetType,
  MarketQuote,
  ScreenerAsset,
  ScreenerCriteria,
  ScreenerResult,
} from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { displayedQuoteQuality, toMarketFundamental, toMarketQuote } from './market-data-service';

function latestByAsset<T extends { assetId: string }>(rows: T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    if (!map.has(row.assetId)) {
      map.set(row.assetId, row);
    }
  }
  return map;
}

function quoteFor(row: MarketQuoteRow | undefined): MarketQuote | null {
  if (!row) {
    return null;
  }
  const quote = toMarketQuote(row);
  return { ...quote, quality: displayedQuoteQuality(quote) };
}

/**
 * Position of a price inside its 52-week range, as a percentage. Returns null
 * when any input is missing or the range is degenerate; it is never zero-filled.
 */
function week52Position(
  price: string | null,
  low: string | null,
  high: string | null,
): string | null {
  if (price === null || low === null || high === null) {
    return null;
  }
  const priceValue = parseDecimal(price);
  const lowValue = parseDecimal(low);
  const highValue = parseDecimal(high);
  if (highValue.lte(lowValue)) {
    return null;
  }
  return normaliseDecimal(
    priceValue.minus(lowValue).div(highValue.minus(lowValue)).times(100),
    SCALES.ratio,
  );
}

function matchesText(asset: AssetRow, query: string | null): boolean {
  if (!query) {
    return true;
  }
  const needle = query.trim().toLowerCase();
  if (needle === '') {
    return true;
  }
  return [asset.name, asset.ticker, asset.isin, asset.sector, asset.industry]
    .filter((value): value is string => Boolean(value))
    .some((value) => value.toLowerCase().includes(needle));
}

function matchesDecimal(value: string | null, min: string | null, max: string | null): boolean {
  if (min === null && max === null) {
    return true;
  }
  // A fundamental filter never treats missing data as zero.
  if (value === null) {
    return false;
  }
  const decimal = parseDecimal(value);
  if (min !== null && decimal.lt(parseDecimal(min))) {
    return false;
  }
  if (max !== null && decimal.gt(parseDecimal(max))) {
    return false;
  }
  return true;
}

function equalsIgnoreCase(value: string | null, expected: string | null): boolean {
  if (!expected) {
    return true;
  }
  return value !== null && value.toLowerCase() === expected.trim().toLowerCase();
}

/**
 * Read-only screener over the cached market data and the asset catalogue. It
 * never calls a provider; refreshing market data remains an explicit action.
 */
export async function runScreener(
  db: Database,
  userId: string,
  portfolioId: string,
  criteria: ScreenerCriteria,
): Promise<ScreenerResult> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const assets = (await listAssets(db)).filter((asset) => asset.isActive);
  const assetIds = assets.map((asset) => asset.id);
  const [quoteRows, fundamentalRows] = await Promise.all([
    listMarketQuotes(db, assetIds),
    listFundamentals(db, assetIds),
  ]);
  const quotes = latestByAsset(quoteRows);
  const fundamentals = latestByAsset(fundamentalRows);
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));

  const missingReasonFor = (asset: AssetRow, quote: MarketQuote | null): string | null => {
    if (asset.isManualValuation) {
      return 'Manual valuation; no market quote expected.';
    }
    if (!asset.ticker) {
      return 'No ticker configured.';
    }
    if (!quote) {
      return 'No cached quote. Refresh market data.';
    }
    return null;
  };

  const rows: ScreenerAsset[] = assets.map((asset) => {
    const quoteRow = quotes.get(asset.id);
    const fundamentalRow = fundamentals.get(asset.id);
    const quote = quoteFor(quoteRow);
    const fundamentalsValue = fundamentalRow ? toMarketFundamental(fundamentalRow) : null;
    const peRatio = fundamentalsValue?.peRatio ?? null;
    const priceChangePercent = quote?.changePercent ?? fundamentalsValue?.changePercent ?? null;
    const week52Low = quote?.week52Low ?? fundamentalsValue?.week52Low ?? null;
    const week52High = quote?.week52High ?? fundamentalsValue?.week52High ?? null;
    return {
      assetId: asset.id,
      name: asset.name,
      assetType: asset.assetType as AssetType,
      ticker: asset.ticker,
      isin: asset.isin,
      market: asset.market,
      country: asset.country,
      quoteCurrency: asset.quoteCurrency,
      sector: asset.sector,
      industry: asset.industry,
      quote,
      fundamentals: fundamentalsValue,
      peRatio,
      priceChangePercent,
      week52Low,
      week52High,
      week52Position: week52Position(quote?.price ?? null, week52Low, week52High),
      missingReason: missingReasonFor(asset, quote),
    };
  });

  const filtered = rows.filter((row) => {
    if (criteria.assetType !== null && row.assetType !== criteria.assetType) {
      return false;
    }
    if (!equalsIgnoreCase(row.market, criteria.market)) {
      return false;
    }
    if (!equalsIgnoreCase(row.quoteCurrency, criteria.currency)) {
      return false;
    }
    const asset = assetById.get(row.assetId);
    if (asset && !matchesText(asset, criteria.query)) {
      return false;
    }
    return (
      matchesDecimal(row.peRatio, criteria.peMin, criteria.peMax) &&
      matchesDecimal(
        row.priceChangePercent,
        criteria.changePercentMin,
        criteria.changePercentMax,
      ) &&
      matchesDecimal(row.week52Position, criteria.week52PositionMin, criteria.week52PositionMax)
    );
  });

  filtered.sort(
    (left, right) =>
      left.name.localeCompare(right.name) || left.assetId.localeCompare(right.assetId),
  );

  const warnings: string[] = [];
  const fundamentalFilter =
    criteria.peMin !== null ||
    criteria.peMax !== null ||
    criteria.changePercentMin !== null ||
    criteria.changePercentMax !== null ||
    criteria.week52PositionMin !== null ||
    criteria.week52PositionMax !== null;
  if (fundamentalFilter && filtered.length === 0) {
    warnings.push(
      'No asset matched. Missing market data is excluded rather than treated as zero; refresh market data to widen results.',
    );
  }
  if (rows.every((row) => row.quote === null)) {
    warnings.push(
      'No cached market quotes yet. The screener can still filter the asset catalogue, but price and fundamental columns will be empty.',
    );
  }

  return {
    asOf: new Date().toISOString(),
    criteria,
    total: filtered.length,
    assets: filtered,
    warnings,
  };
}

export function emptyScreenerCriteria(): ScreenerCriteria {
  return {
    assetType: null,
    market: null,
    currency: null,
    query: null,
    peMin: null,
    peMax: null,
    changePercentMin: null,
    changePercentMax: null,
    week52PositionMin: null,
    week52PositionMax: null,
  };
}
