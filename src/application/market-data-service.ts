import { assertIsoDate, todayIso } from '../domain/dates';
import { DomainError } from '../domain/errors';
import { newId } from '../domain/ids';
import {
  MarketDataError,
  type DataPoint,
  type InstrumentKind,
  type InstrumentRef,
  type MarketDataProvider,
} from '../domain/market/types';

import { normaliseInputDecimal, SCALES } from '../domain/money/decimal';
import type { Database } from '../infrastructure/db/client';
import {
  getAsset,
  listAssets,
  listFxRates,
} from '../infrastructure/db/repositories/finance-repository';
import {
  getLatestMarketFxRate,
  getLatestMarketQuote,
  listAssetPrices,
  listFundamentals,
  listMarketDividends,
  listMarketFxRates,
  listMarketQuotes,
  upsertAssetPrice,
  upsertFundamental,
  upsertMarketDividend,
  upsertMarketFxRate,
  upsertMarketQuote,
} from '../infrastructure/db/repositories/market-repository';
import type {
  AssetFundamentalRow,
  AssetPriceRow,
  AssetRow,
  MarketDividendRow,
  MarketFxRateRow,
  MarketQuoteRow,
  PortfolioRow,
} from '../infrastructure/db/schema';
import type {
  ApplyMarketQuoteResult,
  MarketAssetView,
  MarketDataOverview,
  MarketDividend,
  MarketDividendRefreshResult,
  MarketFxRate,
  MarketFxRefreshResult,
  MarketFundamental,
  MarketHistoryResult,
  MarketPriceBar,
  MarketQuote,
  MarketRefreshItem,
  MarketRefreshResult,
} from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { upsertValuation } from './valuation-service';
import { describeMarketProviders, type MarketDataEnv } from '../infrastructure/market/providers';

const HISTORY_DEFAULT_DAYS = 365;

function instrumentKind(assetType: string): InstrumentKind {
  switch (assetType) {
    case 'stock':
      return 'stock';
    case 'etf':
      return 'etf';
    case 'mutual_fund':
      return 'mutual_fund';
    default:
      return 'other';
  }
}

function instrumentFor(asset: AssetRow): InstrumentRef | null {
  if (asset.isManualValuation) {
    return null;
  }
  const kind = instrumentKind(asset.assetType);
  if (kind === 'other' || !asset.ticker) {
    return null;
  }
  return {
    id: asset.id,
    ticker: asset.ticker,
    isin: asset.isin,
    exchange: asset.market,
    currency: asset.quoteCurrency,
    kind,
  };
}

function canonical(value: string, scale: number, field: string): string {
  return normaliseInputDecimal(value, scale, field);
}

function optionalCanonical(value: string | null, scale: number, field: string): string | null {
  if (value === null || value.trim() === '') {
    return null;
  }
  return canonical(value, scale, field);
}

function toDate(value: string): string {
  const date = value.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/u.test(date) ? date : todayIso();
}

function errorMessage(error: unknown): string {
  if (error instanceof MarketDataError) {
    return error.message;
  }
  return error instanceof Error ? error.message : String(error);
}

function providerFor(
  providers: readonly MarketDataProvider[],
  capability: 'quotes' | 'eodHistory' | 'fundamentals' | 'fx' | 'dividends',
): MarketDataProvider | undefined {
  return providers.find((provider) => {
    if (!provider.capabilities[capability]) {
      return false;
    }
    switch (capability) {
      case 'quotes':
        return typeof provider.getQuote === 'function';
      case 'eodHistory':
        return typeof provider.getHistory === 'function';
      case 'fundamentals':
        return typeof provider.getFundamentals === 'function';
      case 'fx':
        return typeof provider.getFxRate === 'function';
      case 'dividends':
        return typeof provider.getDividends === 'function';
    }
  });
}

export function toMarketQuote(row: MarketQuoteRow): MarketQuote {
  return {
    id: row.id,
    assetId: row.assetId,
    source: row.source,
    price: row.price,
    currency: row.currency,
    asOf: row.asOf,
    fetchedAt: row.fetchedAt,
    quality: row.quality as MarketQuote['quality'],
    previousClose: row.previousClose,
    change: row.change,
    changePercent: row.changePercent,
    week52Low: row.week52Low,
    week52High: row.week52High,
    marketState: row.marketState,
    note: row.note,
  };
}

export function toMarketPriceBar(row: AssetPriceRow): MarketPriceBar {
  return {
    assetId: row.assetId,
    source: row.source,
    priceDate: row.priceDate,
    open: row.open,
    high: row.high,
    low: row.low,
    close: row.close,
    adjustedClose: row.adjustedClose,
    volume: row.volume,
    currency: row.currency,
    fetchedAt: row.fetchedAt,
  };
}

export function toMarketFundamental(row: AssetFundamentalRow): MarketFundamental {
  return {
    assetId: row.assetId,
    source: row.source,
    asOf: row.asOf,
    fetchedAt: row.fetchedAt,
    currency: row.currency,
    peRatio: row.peRatio,
    week52Low: row.week52Low,
    week52High: row.week52High,
    previousClose: row.previousClose,
    change: row.change,
    changePercent: row.changePercent,
    marketCap: row.marketCap,
    eps: row.eps,
    note: row.note,
  };
}

export function toMarketDividend(row: MarketDividendRow): MarketDividend {
  return {
    id: row.id,
    assetId: row.assetId,
    source: row.source,
    exDate: row.exDate,
    payDate: row.payDate,
    amount: row.amount,
    currency: row.currency,
    frequency: row.frequency,
    status: row.status,
    fetchedAt: row.fetchedAt,
    note: row.note,
  };
}

export function toMarketFxRate(row: MarketFxRateRow): MarketFxRate {
  return {
    id: row.id,
    portfolioId: row.portfolioId,
    fromCurrency: row.fromCurrency,
    toCurrency: row.toCurrency,
    rate: row.rate,
    rateDate: row.rateDate,
    source: row.source,
    quality: row.quality as MarketFxRate['quality'],
    fetchedAt: row.fetchedAt,
    note: row.note,
  };
}

function latestByAsset<T extends { assetId: string }>(rows: T[]): Map<string, T> {
  const map = new Map<string, T>();
  for (const row of rows) {
    if (!map.has(row.assetId)) {
      map.set(row.assetId, row);
    }
  }
  return map;
}

/**
 * Read-only view of cached market data plus provider configuration. Nothing in
 * this function fetches a provider or writes a valuation.
 */
export async function getMarketDataOverview(
  db: Database,
  userId: string,
  portfolioId: string,
  env: MarketDataEnv,
): Promise<MarketDataOverview> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const assets = (await listAssets(db)).filter((asset) => asset.isActive);
  const assetIds = assets.map((asset) => asset.id);
  const [quoteRows, fundamentalRows, dividendRows, fxRows] = await Promise.all([
    listMarketQuotes(db, assetIds),
    listFundamentals(db, assetIds),
    listMarketDividends(db, assetIds),
    listMarketFxRates(db, portfolioId),
  ]);

  const quotes = latestByAsset(quoteRows);
  const fundamentals = latestByAsset(fundamentalRows);
  const dividendsByAsset = new Map<string, MarketDividend[]>();
  for (const row of dividendRows) {
    const list = dividendsByAsset.get(row.assetId) ?? [];
    list.push(toMarketDividend(row));
    dividendsByAsset.set(row.assetId, list);
  }

  const providers = describeMarketProviders(env);
  const warnings: string[] = [];
  if (!providers.some((provider) => provider.quotes && provider.configured)) {
    warnings.push(
      'No equity quote provider is configured. Set FINNHUB_API_KEY or TWELVE_DATA_API_KEY to fetch prices.',
    );
  }
  if (!providers.some((provider) => provider.history && provider.configured)) {
    warnings.push(
      'No historical price provider is configured. Set TWELVE_DATA_API_KEY to load price history.',
    );
  }

  const views: MarketAssetView[] = assets.map((asset) => {
    const quoteRow = quotes.get(asset.id);
    const fundamentalRow = fundamentals.get(asset.id);
    const quote = quoteRow ? toMarketQuote(quoteRow) : null;
    return {
      assetId: asset.id,
      assetName: asset.name,
      assetType: asset.assetType as MarketAssetView['assetType'],
      ticker: asset.ticker,
      isin: asset.isin,
      quoteCurrency: asset.quoteCurrency,
      quote: quote ? { ...quote, quality: displayedQuoteQuality(quote) } : null,
      fundamentals: fundamentalRow ? toMarketFundamental(fundamentalRow) : null,
      dividends: dividendsByAsset.get(asset.id) ?? [],
      missingReason: missingReason(asset, quoteRow),
    };
  });

  return {
    asOf: new Date().toISOString(),
    providers,
    assets: views,
    fxRates: fxRows.map(toMarketFxRate),
    warnings,
  };
}

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
const ONE_HOUR_MS = 60 * 60 * 1000;

/** Age is evaluated when displayed, so a cache that was not refreshed becomes visibly stale. */
export function displayedQuoteQuality(quote: MarketQuote): MarketQuote['quality'] {
  if (quote.quality === 'unavailable') {
    return 'unavailable';
  }
  const observed = new Date(quote.asOf).getTime();
  if (!Number.isFinite(observed)) {
    return 'last_available';
  }
  const age = Date.now() - observed;
  if (age > THREE_DAYS_MS) {
    return 'stale';
  }
  if (age > ONE_HOUR_MS && (quote.quality === 'live' || quote.quality === 'delayed')) {
    return 'last_available';
  }
  return quote.quality;
}

function missingReason(asset: AssetRow, quote: MarketQuoteRow | undefined): string | null {
  if (asset.isManualValuation) {
    return 'This asset is marked for manual valuation; market prices are not fetched.';
  }
  if (instrumentKind(asset.assetType) === 'other') {
    return `No free market-data provider covers ${asset.assetType} assets. Use a manual valuation.`;
  }
  if (!asset.ticker) {
    return 'Add a ticker to this asset to enable market data.';
  }
  if (!quote) {
    return 'No cached quote yet. Refresh market data.';
  }
  return null;
}

/**
 * Fetch quotes and fundamentals for every eligible asset and store them in the
 * cache. It never writes a valuation or a ledger row. Individual provider
 * failures are reported per asset and do not abort the rest of the refresh.
 */
export async function refreshMarketData(
  db: Database,
  userId: string,
  portfolioId: string,
  providers: readonly MarketDataProvider[],
  nowIso: string,
): Promise<MarketRefreshResult> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const assets = (await listAssets(db)).filter((asset) => asset.isActive);
  const quoteProvider = providerFor(providers, 'quotes');
  const fundamentalProvider = providerFor(providers, 'fundamentals');
  const warnings: string[] = [];
  const items: MarketRefreshItem[] = [];

  if (!quoteProvider) {
    warnings.push(
      'No quote provider is configured. Set FINNHUB_API_KEY or TWELVE_DATA_API_KEY to refresh prices.',
    );
  }

  let fetched = 0;
  let skipped = 0;
  let failed = 0;

  for (const asset of assets) {
    const instrument = instrumentFor(asset);
    if (!instrument) {
      skipped += 1;
      items.push({
        assetId: asset.id,
        status: 'skipped',
        message: missingReason(asset, undefined) ?? 'Not eligible for market data.',
      });
      continue;
    }

    if (quoteProvider?.getQuote) {
      try {
        const point = await quoteProvider.getQuote(instrument);
        await upsertMarketQuote(db, quoteFields(asset, point, nowIso));
        fetched += 1;
        items.push({ assetId: asset.id, status: 'ok', message: null });
      } catch (error) {
        failed += 1;
        items.push({ assetId: asset.id, status: 'error', message: errorMessage(error) });
      }
    }

    if (fundamentalProvider?.getFundamentals) {
      try {
        const point = await fundamentalProvider.getFundamentals(instrument);
        await upsertFundamental(db, fundamentalFields(asset, point, nowIso));
      } catch (error) {
        const message = `Fundamentals: ${errorMessage(error)}`;
        const existing = items.find((item) => item.assetId === asset.id && item.status === 'ok');
        if (existing) {
          existing.message = message;
        } else {
          failed += 1;
          items.push({ assetId: asset.id, status: 'error', message });
        }
      }
    }
  }

  return {
    provider: quoteProvider?.id ?? fundamentalProvider?.id ?? null,
    fetched,
    skipped,
    failed,
    items,
    warnings,
  };
}

function quoteFields(
  asset: AssetRow,
  point: DataPoint<{
    price: string;
    currency: string;
    previousClose: string | null;
    change: string | null;
    changePercent: string | null;
    week52Low: string | null;
    week52High: string | null;
    marketState: string | null;
  }>,
  nowIso: string,
) {
  return {
    id: newId(),
    assetId: asset.id,
    source: point.source,
    price: canonical(point.value.price, SCALES.unitPrice, 'market price'),
    currency: point.value.currency,
    asOf: point.asOf,
    fetchedAt: nowIso,
    quality: point.quality,
    previousClose: optionalCanonical(point.value.previousClose, SCALES.unitPrice, 'previous close'),
    change: optionalCanonical(point.value.change, SCALES.unitPrice, 'price change'),
    changePercent: optionalCanonical(point.value.changePercent, SCALES.ratio, 'percentage change'),
    week52Low: optionalCanonical(point.value.week52Low, SCALES.unitPrice, '52-week low'),
    week52High: optionalCanonical(point.value.week52High, SCALES.unitPrice, '52-week high'),
    marketState: point.value.marketState,
    note: point.note ?? null,
  };
}

function fundamentalFields(
  asset: AssetRow,
  point: DataPoint<{
    asOf: string;
    currency: string;
    peRatio: string | null;
    week52Low: string | null;
    week52High: string | null;
    previousClose: string | null;
    change: string | null;
    changePercent: string | null;
    marketCap: string | null;
    eps: string | null;
  }>,
  nowIso: string,
) {
  return {
    id: newId(),
    assetId: asset.id,
    source: point.source,
    asOf: point.asOf,
    fetchedAt: nowIso,
    currency: point.value.currency,
    peRatio: optionalCanonical(point.value.peRatio, SCALES.ratio, 'P/E ratio'),
    week52Low: optionalCanonical(point.value.week52Low, SCALES.unitPrice, '52-week low'),
    week52High: optionalCanonical(point.value.week52High, SCALES.unitPrice, '52-week high'),
    previousClose: optionalCanonical(point.value.previousClose, SCALES.unitPrice, 'previous close'),
    change: optionalCanonical(point.value.change, SCALES.unitPrice, 'price change'),
    changePercent: optionalCanonical(point.value.changePercent, SCALES.ratio, 'percentage change'),
    marketCap: optionalCanonical(point.value.marketCap, SCALES.money, 'market cap'),
    eps: optionalCanonical(point.value.eps, SCALES.unitPrice, 'EPS'),
    note: point.note ?? null,
  };
}

function defaultHistoryRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - HISTORY_DEFAULT_DAYS);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

/**
 * Return cached history when available. A provider fetch is an explicit action
 * (`refresh`), so opening a chart never consumes provider credits.
 */
export async function getMarketHistory(
  db: Database,
  userId: string,
  portfolioId: string,
  assetId: string,
  range: { from?: string; to?: string; refresh?: boolean },
  providers: readonly MarketDataProvider[],
  nowIso: string,
): Promise<MarketHistoryResult> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const asset = await getAsset(db, assetId);
  if (!asset) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }

  const defaults = defaultHistoryRange();
  const from = assertIsoDate(range.from ?? defaults.from, 'history start date');
  const to = assertIsoDate(range.to ?? defaults.to, 'history end date');
  if (from > to) {
    throw new DomainError('VALIDATION_ERROR', 'History start date must be before the end date.');
  }

  const cached = await listAssetPrices(db, assetId, from, to);
  const warnings: string[] = [];

  if (!range.refresh) {
    if (cached.length > 0) {
      return {
        assetId,
        source: cached[0]?.source ?? null,
        cached: true,
        bars: cached.map(toMarketPriceBar),
        warnings,
      };
    }
    warnings.push(
      'No cached price history for this range. Use Fetch history to load it from the provider.',
    );
    return {
      assetId,
      source: null,
      cached: false,
      bars: [],
      warnings,
    };
  }

  const provider = providerFor(providers, 'eodHistory');
  if (!provider?.getHistory) {
    if (cached.length === 0) {
      warnings.push(
        'No historical price provider is configured. Set TWELVE_DATA_API_KEY to load price history.',
      );
    } else {
      warnings.push('Showing cached history; no historical provider is configured.');
    }
    return {
      assetId,
      source: cached[0]?.source ?? null,
      cached: cached.length > 0,
      bars: cached.map(toMarketPriceBar),
      warnings,
    };
  }

  const instrument = instrumentFor(asset);
  if (!instrument) {
    warnings.push(missingReason(asset, undefined) ?? 'This asset cannot be fetched.');
    return {
      assetId,
      source: null,
      cached: cached.length > 0,
      bars: cached.map(toMarketPriceBar),
      warnings,
    };
  }

  try {
    const points = await provider.getHistory(instrument, from, to);
    for (const point of points) {
      await upsertAssetPrice(db, {
        id: newId(),
        assetId,
        source: point.source,
        priceDate: toDate(point.value.date),
        open: optionalCanonical(point.value.open, SCALES.unitPrice, 'open'),
        high: optionalCanonical(point.value.high, SCALES.unitPrice, 'high'),
        low: optionalCanonical(point.value.low, SCALES.unitPrice, 'low'),
        close: canonical(point.value.close, SCALES.unitPrice, 'close'),
        adjustedClose: optionalCanonical(
          point.value.adjustedClose,
          SCALES.unitPrice,
          'adjusted close',
        ),
        volume: optionalCanonical(point.value.volume, SCALES.quantity, 'volume'),
        currency: point.value.currency,
        fetchedAt: nowIso,
      });
    }
    const rows = await listAssetPrices(db, assetId, from, to);
    if (points.length === 0) {
      warnings.push('The provider returned no price history for this range.');
    }
    return {
      assetId,
      source: provider.id,
      cached: false,
      bars: rows.map(toMarketPriceBar),
      warnings,
    };
  } catch (error) {
    if (cached.length > 0) {
      warnings.push(`Live history failed, showing cached data: ${errorMessage(error)}`);
      return {
        assetId,
        source: cached[0]?.source ?? null,
        cached: true,
        bars: cached.map(toMarketPriceBar),
        warnings,
      };
    }
    throw new DomainError(
      'VALIDATION_ERROR',
      `Could not load price history: ${errorMessage(error)}`,
    );
  }
}

/**
 * Fetch market FX rates for the currencies used by active assets. Manual rates
 * remain untouched in `fx_rates`; these observations live in a separate table.
 */
export async function refreshMarketFx(
  db: Database,
  userId: string,
  portfolioId: string,
  providers: readonly MarketDataProvider[],
  nowIso: string,
): Promise<MarketFxRefreshResult> {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const assets = (await listAssets(db)).filter((asset) => asset.isActive);
  const provider = providerFor(providers, 'fx');
  const warnings: string[] = [];
  const rates: MarketFxRate[] = [];
  let failed = 0;

  if (!provider?.getFxRate) {
    warnings.push('No FX provider is configured. The built-in Frankfurter provider needs no key.');
    return { provider: null, fetched: 0, failed: 0, rates, warnings };
  }

  const currencies = new Set<string>();
  for (const asset of assets) {
    if (asset.quoteCurrency && asset.quoteCurrency !== portfolio.baseCurrency) {
      currencies.add(asset.quoteCurrency);
    }
  }

  for (const fromCurrency of currencies) {
    try {
      const point = await provider.getFxRate(fromCurrency, portfolio.baseCurrency);
      const rateDate = toDate(point.value.date);
      const row = await upsertMarketFxRate(db, {
        id: newId(),
        portfolioId,
        fromCurrency,
        toCurrency: portfolio.baseCurrency,
        rate: canonical(point.value.rate, SCALES.fx, 'market FX rate'),
        rateDate,
        source: point.source,
        quality: point.quality,
        fetchedAt: nowIso,
        note: point.note ?? null,
      });
      rates.push(toMarketFxRate(row));
    } catch (error) {
      failed += 1;
      warnings.push(`${fromCurrency}/${portfolio.baseCurrency}: ${errorMessage(error)}`);
    }
  }

  return { provider: provider.id, fetched: rates.length, failed, rates, warnings };
}

/**
 * Fetch market-announced dividends. These are informational only and are kept
 * apart from the append-only ledger; they can never create cash or DIVIDEND rows.
 */
export async function refreshMarketDividends(
  db: Database,
  userId: string,
  portfolioId: string,
  range: { from?: string; to?: string },
  providers: readonly MarketDataProvider[],
  nowIso: string,
): Promise<MarketDividendRefreshResult> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const provider = providerFor(providers, 'dividends');
  const warnings: string[] = [];
  const dividends: MarketDividend[] = [];
  let failed = 0;

  if (!provider?.getDividends) {
    warnings.push(
      'No dividend provider is configured. Set FINNHUB_API_KEY to view announced dividends; received dividends still come from the ledger.',
    );
    return { provider: null, fetched: 0, failed: 0, dividends, warnings };
  }

  const defaults = defaultHistoryRange();
  const from = assertIsoDate(range.from ?? defaults.from, 'dividend start date');
  const to = assertIsoDate(range.to ?? defaults.to, 'dividend end date');
  const assets = (await listAssets(db)).filter((asset) => asset.isActive);

  for (const asset of assets) {
    const instrument = instrumentFor(asset);
    if (!instrument) {
      continue;
    }
    try {
      const points = await provider.getDividends(instrument, from, to);
      for (const point of points) {
        const row = await upsertMarketDividend(db, {
          id: newId(),
          assetId: asset.id,
          source: point.source,
          exDate: point.value.exDate,
          payDate: point.value.payDate,
          amount: canonical(point.value.amount, SCALES.money, 'dividend amount'),
          currency: point.value.currency,
          frequency: point.value.frequency,
          status: point.value.status,
          fetchedAt: nowIso,
          note: point.note ?? 'Market-announced dividend; not received cash.',
        });
        dividends.push(toMarketDividend(row));
      }
    } catch (error) {
      failed += 1;
      warnings.push(`${asset.name}: ${errorMessage(error)}`);
    }
  }

  return { provider: provider.id, fetched: dividends.length, failed, dividends, warnings };
}

export interface ApplyMarketQuoteInput {
  assetId: string;
  /** Optional provider filter. The newest cached quote is used by default. */
  source?: string;
  allowManualOverwrite?: boolean;
}

/**
 * Explicit user action that copies a cached market quote into a valuation.
 * Manual valuations are never replaced unless `allowManualOverwrite` is set.
 */
export async function applyMarketQuote(
  db: Database,
  userId: string,
  portfolioId: string,
  input: ApplyMarketQuoteInput,
  nowIso: string,
): Promise<ApplyMarketQuoteResult> {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const asset = await getAsset(db, input.assetId);
  if (!asset) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }

  const quoteRow = input.source
    ? (await listMarketQuotes(db, [asset.id])).find((row) => row.source === input.source)
    : await getLatestMarketQuote(db, asset.id);
  if (!quoteRow) {
    throw new DomainError(
      'NOT_FOUND',
      'No cached market quote exists for this asset. Refresh market data first.',
    );
  }

  const warnings: string[] = [];
  const valuationDate = toDate(quoteRow.asOf);
  const { fxRateToBase } = await resolveFxRate(
    db,
    portfolio,
    quoteRow.currency,
    valuationDate,
    warnings,
  );

  const valuation = await upsertValuation(
    db,
    userId,
    portfolioId,
    {
      assetId: asset.id,
      valuationDate,
      valuationKind: 'unit',
      unitPrice: quoteRow.price,
      currency: quoteRow.currency,
      fxRateToBase,
      note: `${quoteRow.source} quote observed ${quoteRow.asOf}${
        quoteRow.note ? ` · ${quoteRow.note}` : ''
      }`,
    },
    nowIso,
    { source: 'market', allowManualOverwrite: input.allowManualOverwrite ?? false },
  );

  return {
    quote: toMarketQuote(quoteRow),
    valuation,
    fxRateToBase,
    warnings,
  };
}

async function resolveFxRate(
  db: Database,
  portfolio: PortfolioRow,
  currency: string,
  valuationDate: string,
  warnings: string[],
): Promise<{ fxRateToBase: string }> {
  if (currency === portfolio.baseCurrency) {
    return { fxRateToBase: '1' };
  }

  // Manual rates take precedence over market observations.
  const manual = (
    await listFxRates(db, portfolio.id, {
      fromCurrency: currency,
      toCurrency: portfolio.baseCurrency,
    })
  )[0];
  if (manual) {
    warnings.push('Used the latest manual FX rate to convert this market price.');
    return { fxRateToBase: manual.rate };
  }

  const market = await getLatestMarketFxRate(
    db,
    portfolio.id,
    currency,
    portfolio.baseCurrency,
    valuationDate,
  );
  if (market) {
    warnings.push('Used a market FX rate to convert this price. Add a manual rate to override it.');
    return { fxRateToBase: market.rate };
  }

  throw new DomainError(
    'VALIDATION_ERROR',
    `No ${currency}/${portfolio.baseCurrency} FX rate is available. Add a manual FX rate or refresh market FX before applying this quote.`,
  );
}
