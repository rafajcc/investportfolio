import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  applyMarketQuote,
  getMarketDataOverview,
  getMarketHistory,
  refreshMarketData,
  refreshMarketDividends,
  refreshMarketFx,
} from '../../src/application/market-data-service';
import {
  MarketDataError,
  type DataPoint,
  type DividendAnnouncement,
  type Fundamentals,
  type InstrumentRef,
  type MarketDataProvider,
  type PriceBar,
  type ProviderCapabilities,
  type Quote,
} from '../../src/domain/market/types';
import { findFirstUser } from '../../src/infrastructure/auth/user-repository';
import { createDb, type Database } from '../../src/infrastructure/db/client';
import type {
  AssetValuation,
  MarketDataOverview,
  MarketRefreshResult,
} from '../../src/shared/finance-contracts';
import { apiFetch, loginWithTotp } from '../helpers/api';

const testEnv = env as unknown as { DB: D1Database };

let cookie = '';
let db: Database;
let userId = '';
let now = '';

beforeEach(async () => {
  cookie = await loginWithTotp();
  db = createDb(testEnv.DB);
  const user = await findFirstUser(db);
  userId = user!.id;
  now = new Date().toISOString();
});

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Cookie', cookie);
  return apiFetch(path, { ...init, headers });
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await api(path, { method: 'POST', body: JSON.stringify(body) });
  expect(response.status).toBeLessThan(300);
  return (await response.json()) as T;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await api(path);
  expect(response.status).toBe(200);
  return (await response.json()) as T;
}

async function createPortfolio(
  name = 'Market data',
): Promise<{ id: string; baseCurrency: string }> {
  return post('/api/portfolios', { name, baseCurrency: 'EUR' });
}

async function createAsset(overrides: Record<string, unknown> = {}): Promise<{
  id: string;
  name: string;
  ticker: string | null;
}> {
  return post('/api/assets', {
    name: 'Test asset',
    assetType: 'stock',
    quoteCurrency: 'EUR',
    ...overrides,
  });
}

async function ledgerCount(portfolioId: string): Promise<number> {
  const transactions = await getJson<unknown[]>(
    `/api/portfolios/${portfolioId}/transactions?limit=500`,
  );
  return transactions.length;
}

const CAPABILITIES: ProviderCapabilities = {
  quotes: true,
  eodHistory: true,
  fundamentals: true,
  fx: true,
  dividends: true,
  assetKinds: ['stock', 'etf', 'mutual_fund'],
  quoteDelayMinutes: 0,
  requiresKey: false,
  licence: 'Test provider',
  attribution: null,
};

interface FakeHandlers {
  quote?: (instrument: InstrumentRef) => Promise<DataPoint<Quote>>;
  history?: (instrument: InstrumentRef, from: string, to: string) => Promise<DataPoint<PriceBar>[]>;
  fundamentals?: (instrument: InstrumentRef) => Promise<DataPoint<Fundamentals>>;
  dividends?: (
    instrument: InstrumentRef,
    from: string,
    to: string,
  ) => Promise<DataPoint<DividendAnnouncement>[]>;
  fx?: (
    base: string,
    quote: string,
  ) => Promise<
    DataPoint<{ base: string; quote: string; rate: string; date: string; quality: 'delayed' }>
  >;
}

class FakeProvider implements MarketDataProvider {
  readonly id = 'fake';
  readonly capabilities: ProviderCapabilities;
  readonly calls = { quote: 0, history: 0, fundamentals: 0, dividends: 0, fx: 0 };

  constructor(private readonly handlers: FakeHandlers) {
    this.capabilities = {
      ...CAPABILITIES,
      quotes: Boolean(handlers.quote),
      eodHistory: Boolean(handlers.history),
      fundamentals: Boolean(handlers.fundamentals),
      dividends: Boolean(handlers.dividends),
      fx: Boolean(handlers.fx),
    };
  }

  getQuote(instrument: InstrumentRef): Promise<DataPoint<Quote>> {
    this.calls.quote += 1;
    if (!this.handlers.quote) return Promise.reject(new MarketDataError(this.id, 'No quotes.'));
    return this.handlers.quote(instrument);
  }

  getHistory(instrument: InstrumentRef, from: string, to: string): Promise<DataPoint<PriceBar>[]> {
    this.calls.history += 1;
    if (!this.handlers.history) return Promise.resolve([]);
    return this.handlers.history(instrument, from, to);
  }

  getFundamentals(instrument: InstrumentRef): Promise<DataPoint<Fundamentals>> {
    this.calls.fundamentals += 1;
    if (!this.handlers.fundamentals) {
      return Promise.reject(new MarketDataError(this.id, 'No fundamentals.'));
    }
    return this.handlers.fundamentals(instrument);
  }

  getDividends(
    instrument: InstrumentRef,
    from: string,
    to: string,
  ): Promise<DataPoint<DividendAnnouncement>[]> {
    this.calls.dividends += 1;
    if (!this.handlers.dividends) return Promise.resolve([]);
    return this.handlers.dividends(instrument, from, to);
  }

  getFxRate(
    base: string,
    quote: string,
  ): Promise<
    DataPoint<{ base: string; quote: string; rate: string; date: string; quality: 'delayed' }>
  > {
    this.calls.fx += 1;
    if (!this.handlers.fx) return Promise.reject(new MarketDataError(this.id, 'No FX.'));
    return this.handlers.fx(base, quote);
  }
}

function quotePoint(overrides: Partial<Quote> = {}): DataPoint<Quote> {
  return {
    value: {
      price: '100',
      currency: 'EUR',
      previousClose: '98',
      change: '2',
      changePercent: '2.04',
      week52Low: '80',
      week52High: '120',
      marketState: 'closed',
      ...overrides,
    },
    asOf: now,
    source: 'fake',
    quality: 'live',
    note: 'Test quote',
  };
}

describe('market data', () => {
  it('retrieves quotes and fundamentals from a mocked provider and exposes them over HTTP', async () => {
    const portfolio = await createPortfolio();
    const asset = await createAsset({ ticker: 'abc', quoteCurrency: 'USD' });
    const provider = new FakeProvider({
      quote: () => Promise.resolve(quotePoint({ currency: 'USD' })),
      fundamentals: () =>
        Promise.resolve({
          value: {
            asOf: now,
            currency: 'USD',
            peRatio: '15.5',
            week52Low: '70',
            week52High: '130',
            previousClose: '98',
            change: '2',
            changePercent: '2.04',
            marketCap: '1000000',
            eps: '6.45',
          },
          asOf: now,
          source: 'fake',
          quality: 'live',
          note: 'Test fundamentals',
        }),
    });

    const result = await refreshMarketData(db, userId, portfolio.id, [provider], now);
    expect(result.fetched).toBe(1);
    expect(result.failed).toBe(0);
    expect(provider.calls.quote).toBe(1);
    expect(provider.calls.fundamentals).toBe(1);

    const overview = await getMarketDataOverview(db, userId, portfolio.id, {});
    const view = overview.assets.find((entry) => entry.assetId === asset.id)!;
    expect(view.quote?.price).toBe('100');
    expect(view.quote?.currency).toBe('USD');
    expect(view.quote?.quality).toBe('live');
    expect(view.fundamentals?.peRatio).toBe('15.5');
    expect(view.missingReason).toBeNull();

    const httpOverview = await getJson<MarketDataOverview>(
      `/api/portfolios/${portfolio.id}/market-data`,
    );
    expect(httpOverview.assets.find((entry) => entry.assetId === asset.id)?.quote?.price).toBe(
      '100',
    );
  });

  it('caches historical prices and reuses the cache without another provider call', async () => {
    const portfolio = await createPortfolio();
    const asset = await createAsset({ ticker: 'hist' });
    const bars: PriceBar[] = [
      {
        date: '2026-01-02',
        open: '10',
        high: '11',
        low: '9',
        close: '10.5',
        adjustedClose: '10.5',
        volume: '100',
        currency: 'EUR',
      },
      {
        date: '2026-01-03',
        open: '10.5',
        high: '12',
        low: '10',
        close: '11.5',
        adjustedClose: '11.5',
        volume: '120',
        currency: 'EUR',
      },
    ];
    const provider = new FakeProvider({
      history: () =>
        Promise.resolve(
          bars.map((bar) => ({
            value: bar,
            asOf: bar.date,
            source: 'fake',
            quality: 'last_available' as const,
          })),
        ),
    });

    const first = await getMarketHistory(
      db,
      userId,
      portfolio.id,
      asset.id,
      { from: '2026-01-01', to: '2026-01-31', refresh: true },
      [provider],
      now,
    );
    expect(first.cached).toBe(false);
    expect(first.bars.map((bar) => bar.priceDate)).toEqual(['2026-01-02', '2026-01-03']);
    expect(provider.calls.history).toBe(1);

    const second = await getMarketHistory(
      db,
      userId,
      portfolio.id,
      asset.id,
      { from: '2026-01-01', to: '2026-01-31' },
      [provider],
      now,
    );
    expect(second.cached).toBe(true);
    expect(second.bars).toHaveLength(2);
    expect(provider.calls.history).toBe(1);
  });

  it('stores market-announced dividends separately and never touches the ledger', async () => {
    const portfolio = await createPortfolio();
    const asset = await createAsset({ ticker: 'div' });
    const before = await ledgerCount(portfolio.id);
    const provider = new FakeProvider({
      dividends: () =>
        Promise.resolve([
          {
            value: {
              exDate: '2026-02-01',
              payDate: '2026-02-15',
              amount: '1.25',
              currency: 'EUR',
              frequency: 'quarterly',
              status: 'announced',
            },
            asOf: '2026-02-01',
            source: 'fake',
            quality: 'last_available',
            note: 'Announced dividend only; not received cash and never posted to the ledger.',
          },
        ]),
    });

    const result = await refreshMarketDividends(
      db,
      userId,
      portfolio.id,
      { from: '2026-01-01', to: '2026-12-31' },
      [provider],
      now,
    );
    expect(result.fetched).toBe(1);
    expect(result.dividends[0]?.status).toBe('announced');
    expect(await ledgerCount(portfolio.id)).toBe(before);

    const overview = await getMarketDataOverview(db, userId, portfolio.id, {});
    const view = overview.assets.find((entry) => entry.assetId === asset.id)!;
    expect(view.dividends).toHaveLength(1);
    expect(view.dividends[0]?.amount).toBe('1.25');
  });

  it('keeps manual valuations on refresh and requires confirmation before applying over one', async () => {
    const portfolio = await createPortfolio();
    const asset = await createAsset({ ticker: 'manual' });
    const valuationDate = '2026-01-15';
    const manual = await post<AssetValuation>(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: asset.id,
      valuationDate,
      valuationKind: 'unit',
      unitPrice: '50',
    });
    expect(manual.source).toBe('manual');

    const provider = new FakeProvider({
      quote: () =>
        Promise.resolve({
          ...quotePoint({ price: '120' }),
          asOf: '2026-01-15T18:00:00.000Z',
        }),
    });
    const before = await ledgerCount(portfolio.id);

    await refreshMarketData(db, userId, portfolio.id, [provider], now);
    const manualAfterRefresh = await getJson<AssetValuation[]>(
      `/api/portfolios/${portfolio.id}/valuations`,
    );
    expect(manualAfterRefresh.find((entry) => entry.assetId === asset.id)?.unitPrice).toBe('50');
    expect(manualAfterRefresh.find((entry) => entry.assetId === asset.id)?.source).toBe('manual');

    await expect(
      applyMarketQuote(db, userId, portfolio.id, { assetId: asset.id }, now),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    const applied = await applyMarketQuote(
      db,
      userId,
      portfolio.id,
      { assetId: asset.id, allowManualOverwrite: true },
      now,
    );
    expect(applied.valuation.source).toBe('market');
    expect(applied.valuation.unitPrice).toBe('120');
    expect(applied.fxRateToBase).toBe('1');
    expect(await ledgerCount(portfolio.id)).toBe(before);
  });

  it('prefers manual FX and falls back to cached market FX without rewriting history', async () => {
    const portfolio = await createPortfolio();
    const usdAsset = await createAsset({ name: 'US asset', ticker: 'usd', quoteCurrency: 'USD' });
    const gbpAsset = await createAsset({ name: 'UK asset', ticker: 'gbp', quoteCurrency: 'GBP' });

    const manual = await post<{ rate: string; source: string }>(
      `/api/portfolios/${portfolio.id}/fx-rates`,
      { fromCurrency: 'USD', toCurrency: 'EUR', rate: '0.9', rateDate: now.slice(0, 10) },
    );
    expect(manual.source).toBe('manual');

    const provider = new FakeProvider({
      quote: (instrument) =>
        Promise.resolve(quotePoint({ price: '100', currency: instrument.currency })),
      fx: (base, quote) =>
        Promise.resolve({
          value: { base, quote, rate: '1.2', date: now.slice(0, 10), quality: 'delayed' },
          asOf: now.slice(0, 10),
          source: 'fake',
          quality: 'delayed',
        }),
    });

    await refreshMarketData(db, userId, portfolio.id, [provider], now);
    const fxResult = await refreshMarketFx(db, userId, portfolio.id, [provider], now);
    expect(fxResult.fetched).toBe(2);

    const usd = await applyMarketQuote(db, userId, portfolio.id, { assetId: usdAsset.id }, now);
    expect(usd.fxRateToBase).toBe('0.9');
    expect(usd.warnings.join(' ')).toContain('manual FX');

    const gbp = await applyMarketQuote(db, userId, portfolio.id, { assetId: gbpAsset.id }, now);
    expect(gbp.fxRateToBase).toBe('1.2');
    expect(gbp.warnings.join(' ')).toContain('market FX');

    const fxRates = await getJson<Array<{ fromCurrency: string; rate: string; source: string }>>(
      `/api/portfolios/${portfolio.id}/fx-rates`,
    );
    expect(fxRates).toHaveLength(1);
    expect(fxRates[0]).toMatchObject({ fromCurrency: 'USD', rate: '0.9', source: 'manual' });
  });

  it('reports provider errors and missing identifiers without failing the whole refresh', async () => {
    const portfolio = await createPortfolio();
    const noTicker = await createAsset({ name: 'No ticker', ticker: null });
    const failing = await createAsset({ name: 'Failing', ticker: 'fail' });

    const provider = new FakeProvider({
      quote: () => Promise.reject(new MarketDataError('fake', 'Rate limit reached', 429)),
    });
    const result: MarketRefreshResult = await refreshMarketData(
      db,
      userId,
      portfolio.id,
      [provider],
      now,
    );

    expect(result.failed).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.items.find((item) => item.assetId === failing.id)?.message).toContain(
      'Rate limit',
    );
    expect(result.items.find((item) => item.assetId === noTicker.id)?.status).toBe('skipped');

    const overview = await getMarketDataOverview(db, userId, portfolio.id, {});
    const view = overview.assets.find((entry) => entry.assetId === noTicker.id)!;
    expect(view.missingReason).toContain('ticker');
    const failingView = overview.assets.find((entry) => entry.assetId === failing.id)!;
    expect(failingView.quote).toBeNull();
    expect(failingView.missingReason).toContain('Refresh');
  });

  it('remains usable with no provider configured and never calls an external service', async () => {
    const portfolio = await createPortfolio();
    await createAsset({ ticker: 'none' });

    const overview = await getJson<MarketDataOverview>(
      `/api/portfolios/${portfolio.id}/market-data`,
    );
    expect(overview.providers.find((provider) => provider.id === 'frankfurter')?.configured).toBe(
      true,
    );
    expect(overview.warnings.join(' ')).toContain('No equity quote provider');

    const refresh = await post<MarketRefreshResult>(
      `/api/portfolios/${portfolio.id}/market-data/refresh`,
      {},
    );
    expect(refresh.fetched).toBe(0);
    expect(refresh.warnings.length).toBeGreaterThan(0);
  });

  it('returns cached history or a clear error when no history provider is configured', async () => {
    const portfolio = await createPortfolio();
    const asset = await createAsset({ ticker: 'no-history' });

    await expect(
      getMarketHistory(
        db,
        userId,
        portfolio.id,
        asset.id,
        { from: '2026-01-01', to: '2026-01-31', refresh: true },
        [],
        now,
      ),
    ).resolves.toMatchObject({ cached: false, bars: [], source: null });
  });
});
