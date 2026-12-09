import { afterEach, describe, expect, it, vi } from 'vitest';
import { FinnhubProvider } from '../../src/infrastructure/market/finnhub-provider';
import { FrankfurterProvider } from '../../src/infrastructure/market/frankfurter-provider';
import { TwelveDataProvider } from '../../src/infrastructure/market/twelve-data-provider';

const instrument = {
  id: 'asset-1',
  ticker: 'ABC',
  isin: null,
  exchange: 'XETRA',
  currency: 'EUR',
  kind: 'stock' as const,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function stubFetch(handler: (url: string) => Response | Promise<Response>) {
  const calls: string[] = [];
  vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    return Promise.resolve(handler(url));
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Frankfurter provider', () => {
  it('parses a reference rate and classifies a non-today date as last available', async () => {
    stubFetch(() =>
      jsonResponse({ amount: 1, base: 'USD', date: '2020-01-02', rates: { EUR: 0.9 } }),
    );
    const provider = new FrankfurterProvider();
    const point = await provider.getFxRate('USD', 'EUR');

    expect(point.value.rate).toBe('0.9');
    expect(point.asOf).toBe('2020-01-02');
    expect(point.quality).toBe('last_available');
  });

  it('returns 1 for the same currency without a request', async () => {
    const calls = stubFetch(() => jsonResponse({}));
    const provider = new FrankfurterProvider();
    const point = await provider.getFxRate('EUR', 'EUR', '2026-01-15');
    expect(point.value.rate).toBe('1');
    expect(calls).toHaveLength(0);
  });
});

describe('Twelve Data provider', () => {
  it('parses a quote and derives the 52-week range', async () => {
    stubFetch(() =>
      jsonResponse({
        symbol: 'ABC',
        currency: 'EUR',
        datetime: '2026-01-15 18:00:00',
        close: '101.5',
        previous_close: '100',
        change: '1.5',
        percent_change: '1.5',
        is_market_open: false,
        fifty_two_week: { low: '80', high: '120' },
      }),
    );
    const provider = new TwelveDataProvider('key');
    const quote = await provider.getQuote(instrument);

    expect(quote.value.price).toBe('101.5');
    expect(quote.value.week52Low).toBe('80');
    expect(quote.value.week52High).toBe('120');
    expect(quote.value.marketState).toBe('closed');
    expect(quote.source).toBe('twelve_data');
  });

  it('raises a provider error instead of inventing a price', async () => {
    stubFetch(() => jsonResponse({ code: 429, message: 'API limit reached', status: 'error' }));
    const provider = new TwelveDataProvider('key');
    await expect(provider.getQuote(instrument)).rejects.toMatchObject({
      name: 'MarketDataError',
      message: 'API limit reached',
      status: 429,
    });
  });

  it('reports P/E as null on the free plan', async () => {
    stubFetch(() =>
      jsonResponse({
        currency: 'EUR',
        datetime: '2026-01-15 18:00:00',
        close: '101.5',
        fifty_two_week: { low: '80', high: '120' },
      }),
    );
    const provider = new TwelveDataProvider('key');
    const fundamentals = await provider.getFundamentals(instrument);
    expect(fundamentals.value.peRatio).toBeNull();
    expect(fundamentals.value.marketCap).toBeNull();
  });
});

describe('Finnhub provider', () => {
  it('parses a current quote', async () => {
    stubFetch(() =>
      jsonResponse({
        c: 10.5,
        d: 0.5,
        dp: 5,
        pc: 10,
        t: Math.floor(Date.now() / 1000),
      }),
    );
    const provider = new FinnhubProvider('key');
    const quote = await provider.getQuote(instrument);
    expect(quote.value.price).toBe('10.5');
    expect(quote.value.changePercent).toBe('5');
    expect(quote.quality).toBe('live');
  });

  it('treats a zero price as missing data', async () => {
    stubFetch(() => jsonResponse({ c: 0, d: null, dp: null, pc: 10, t: 0 }));
    const provider = new FinnhubProvider('key');
    await expect(provider.getQuote(instrument)).rejects.toMatchObject({
      name: 'MarketDataError',
    });
  });

  it('parses fundamentals and keeps absent metrics null', async () => {
    stubFetch((url) => {
      if (url.includes('/quote')) {
        return jsonResponse({ c: 10.5, d: 0.5, dp: 5, pc: 10, t: 1_767_000_000 });
      }
      return jsonResponse({
        metric: {
          peBasicExclExtraTTM: 14.2,
          '52WeekLow': 8,
          '52WeekHigh': 12,
          marketCapitalization: 1000,
        },
      });
    });
    const provider = new FinnhubProvider('key');
    const fundamentals = await provider.getFundamentals(instrument);
    expect(fundamentals.value.peRatio).toBe('14.2');
    expect(fundamentals.value.eps).toBeNull();
    expect(fundamentals.value.marketCap).toBe('1000');
  });

  it('labels dividends as announced and never as received cash', async () => {
    stubFetch(() =>
      jsonResponse([
        {
          date: '2026-02-01',
          payDate: '2026-02-15',
          amount: 1.25,
          currency: 'EUR',
          frequency: 4,
        },
      ]),
    );
    const provider = new FinnhubProvider('key');
    const dividends = await provider.getDividends(instrument, '2026-01-01', '2026-12-31');
    expect(dividends).toHaveLength(1);
    expect(dividends[0]!.value.status).toBe('announced');
    expect(dividends[0]!.note).toContain('never posted to the ledger');
  });
});

describe('market HTTP client', () => {
  it('turns a network failure into a provider error without leaking the URL', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('fetch failed for https://example/key')));
    const provider = new FrankfurterProvider();
    await expect(provider.getFxRate('USD', 'EUR')).rejects.toMatchObject({
      name: 'MarketDataError',
      message: 'Request failed (Error).',
    });
  });

  it('turns a non-JSON body into a clear error', async () => {
    stubFetch(
      () =>
        new Response('<html>not json</html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    );
    const provider = new TwelveDataProvider('key');
    await expect(provider.getQuote(instrument)).rejects.toMatchObject({
      name: 'MarketDataError',
      message: 'Provider returned an invalid JSON response.',
    });
  });
});
