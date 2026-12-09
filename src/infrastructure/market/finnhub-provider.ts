import {
  classifyQuote,
  MarketDataError,
  type DataPoint,
  type DividendAnnouncement,
  type Fundamentals,
  type InstrumentRef,
  type MarketDataProvider,
  type ProviderCapabilities,
  type Quote,
} from '../../domain/market/types';
import { fetchMarketJson } from './http';

interface FinnhubQuote {
  c?: number;
  d?: number;
  dp?: number;
  h?: number;
  l?: number;
  o?: number;
  pc?: number;
  t?: number;
  error?: string;
}

interface FinnhubMetricResponse {
  metric?: Record<string, number | string | null>;
  error?: string;
}

interface FinnhubDividend {
  date?: string;
  payDate?: string;
  amount?: number;
  currency?: string;
  frequency?: number | string;
  symbol?: string;
}

const BASE_URL = 'https://finnhub.io/api/v1';

function optional(value: number | null | undefined): string | null {
  return value === null || value === undefined ? null : String(value);
}

function assertOk(payload: { error?: string }, provider: string) {
  if (payload.error) {
    throw new MarketDataError(provider, payload.error);
  }
}

/**
 * Finnhub's free tier provides current quotes and basic metrics (including P/E
 * and the 52-week range) for a personal tracker. Historical candles are premium,
 * so history is delegated to Twelve Data.
 */
export class FinnhubProvider implements MarketDataProvider {
  readonly id = 'finnhub';

  readonly capabilities: ProviderCapabilities = {
    quotes: true,
    eodHistory: false,
    fundamentals: true,
    fx: false,
    dividends: true,
    assetKinds: ['stock', 'etf', 'mutual_fund', 'fund'],
    quoteDelayMinutes: 0,
    requiresKey: true,
    licence: 'Free plan for personal use; do not redistribute. Some endpoints vary by symbol.',
    attribution: 'Data provided by Finnhub',
  };

  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs?: number,
  ) {}

  private url(path: string, params: Record<string, string>): string {
    const query = new URLSearchParams({ ...params, token: this.apiKey });
    return `${BASE_URL}${path}?${query.toString()}`;
  }

  async getQuote(instrument: InstrumentRef): Promise<DataPoint<Quote>> {
    if (!instrument.ticker) {
      throw new MarketDataError(this.id, 'The asset has no ticker for Finnhub.');
    }
    const data = await fetchMarketJson<FinnhubQuote>(
      this.url('/quote', { symbol: instrument.ticker }),
      { provider: this.id, timeoutMs: this.timeoutMs },
    );
    assertOk(data, this.id);
    if (data.c === undefined || data.c === null || data.c === 0 || !data.t) {
      throw new MarketDataError(this.id, 'No current quote is available for this symbol.');
    }
    const asOf = new Date(data.t * 1000).toISOString();
    return {
      value: {
        price: String(data.c),
        currency: instrument.currency,
        previousClose: optional(data.pc),
        change: optional(data.d),
        changePercent: optional(data.dp),
        week52Low: null,
        week52High: null,
        marketState: null,
      },
      asOf,
      source: this.id,
      quality: classifyQuote(asOf, this.capabilities.quoteDelayMinutes),
      note: this.capabilities.attribution ?? undefined,
    };
  }

  async getFundamentals(instrument: InstrumentRef): Promise<DataPoint<Fundamentals>> {
    if (!instrument.ticker) {
      throw new MarketDataError(this.id, 'The asset has no ticker for Finnhub.');
    }
    const data = await fetchMarketJson<FinnhubMetricResponse>(
      this.url('/stock/metric', { symbol: instrument.ticker, metric: 'all' }),
      { provider: this.id, timeoutMs: this.timeoutMs },
    );
    assertOk(data, this.id);
    const metric = data.metric;
    if (!metric) {
      throw new MarketDataError(this.id, 'No fundamental metrics are available for this symbol.');
    }
    const quote = await this.getQuote(instrument).catch(() => null);
    const asOf = quote?.asOf ?? new Date().toISOString();
    const value = (key: string): string | null => {
      const raw = metric[key];
      return raw === null || raw === undefined ? null : String(raw);
    };

    return {
      value: {
        asOf,
        currency: instrument.currency,
        peRatio: value('peBasicExclExtraTTM') ?? value('peTTM'),
        week52Low: value('52WeekLow'),
        week52High: value('52WeekHigh'),
        previousClose: quote?.value.previousClose ?? null,
        change: quote?.value.change ?? null,
        changePercent: quote?.value.changePercent ?? null,
        marketCap: value('marketCapitalization'),
        eps: value('epsBasicExclExtraItemsTTM') ?? value('epsTTM'),
      },
      asOf,
      source: this.id,
      quality: quote?.quality ?? 'last_available',
      note: this.capabilities.attribution ?? undefined,
    };
  }

  async getDividends(
    instrument: InstrumentRef,
    from: string,
    to: string,
  ): Promise<DataPoint<DividendAnnouncement>[]> {
    if (!instrument.ticker) {
      throw new MarketDataError(this.id, 'The asset has no ticker for Finnhub.');
    }
    const data = await fetchMarketJson<FinnhubDividend[] | { error?: string }>(
      this.url('/stock/dividend2', { symbol: instrument.ticker, from, to }),
      { provider: this.id, timeoutMs: this.timeoutMs },
    );
    if (!Array.isArray(data)) {
      assertOk(data, this.id);
      throw new MarketDataError(this.id, 'Unexpected dividend response.');
    }

    return data.flatMap((row) => {
      const exDate = row.date ?? null;
      const payDate = row.payDate ?? null;
      if (row.amount === undefined || row.amount === null || (!exDate && !payDate)) {
        return [];
      }
      const frequency =
        row.frequency === undefined || row.frequency === null ? null : String(row.frequency);
      return [
        {
          value: {
            exDate,
            payDate,
            amount: String(row.amount),
            currency: row.currency ?? instrument.currency,
            frequency,
            status: 'announced' as const,
          },
          asOf: exDate ?? payDate ?? to,
          source: this.id,
          quality: 'last_available' as const,
          note: 'Announced dividend only; not received cash and never posted to the ledger.',
        },
      ];
    });
  }
}
