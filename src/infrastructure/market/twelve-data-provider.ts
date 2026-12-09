import {
  classifyQuote,
  MarketDataError,
  type DataPoint,
  type Fundamentals,
  type InstrumentRef,
  type MarketDataProvider,
  type PriceBar,
  type ProviderCapabilities,
  type Quote,
} from '../../domain/market/types';
import { fetchMarketJson } from './http';

interface TwelveDataQuote {
  symbol?: string;
  currency?: string;
  datetime?: string;
  timestamp?: number;
  close?: string;
  previous_close?: string;
  change?: string;
  percent_change?: string;
  is_market_open?: boolean;
  fifty_two_week?: {
    low?: string;
    high?: string;
  };
  status?: string;
  message?: string;
  code?: number;
}

interface TwelveDataHistory {
  meta?: { currency?: string };
  values?: Array<{
    datetime?: string;
    open?: string;
    high?: string;
    low?: string;
    close?: string;
    volume?: string;
  }>;
  status?: string;
  message?: string;
  code?: number;
}

const BASE_URL = 'https://api.twelvedata.com';

function text(value: string | number | null | undefined): string | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  return String(value);
}

function assertOk(payload: { status?: string; message?: string; code?: number }, provider: string) {
  if (payload.status === 'error' || payload.code !== undefined) {
    throw new MarketDataError(
      provider,
      payload.message ?? `Provider error${payload.code ? ` (${payload.code})` : ''}.`,
      payload.code,
    );
  }
}

/** Twelve Data returns `2026-01-15 18:00:00` without a zone when timestamp is absent. */
function quoteTimestamp(data: TwelveDataQuote): string {
  if (data.timestamp !== undefined) {
    const fromEpoch = new Date(data.timestamp * 1000);
    if (Number.isFinite(fromEpoch.getTime())) {
      return fromEpoch.toISOString();
    }
  }
  if (data.datetime) {
    const normalized = data.datetime.includes(' ')
      ? data.datetime.replace(' ', 'T')
      : data.datetime.includes('T')
        ? data.datetime
        : `${data.datetime}T00:00:00`;
    const withZone = /(?:Z|[+-]\d{2}:\d{2})$/u.test(normalized) ? normalized : `${normalized}Z`;
    const parsed = new Date(withZone);
    if (Number.isFinite(parsed.getTime())) {
      return parsed.toISOString();
    }
  }
  return new Date().toISOString();
}

/**
 * Twelve Data Basic is the EOD history source. Its free plan is limited to a
 * small market set and 800 credits/day, so the application refreshes on demand
 * and caches historical bars.
 */
export class TwelveDataProvider implements MarketDataProvider {
  readonly id = 'twelve_data';

  readonly capabilities: ProviderCapabilities = {
    quotes: true,
    eodHistory: true,
    fundamentals: true,
    fx: false,
    dividends: false,
    assetKinds: ['stock', 'etf', 'mutual_fund', 'fund'],
    quoteDelayMinutes: 15,
    requiresKey: true,
    licence:
      'Free Basic plan for personal/internal use; not licensed for commercial redistribution.',
    attribution: 'Data provided by Twelve Data',
  };

  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs?: number,
  ) {}

  async getQuote(instrument: InstrumentRef): Promise<DataPoint<Quote>> {
    if (!instrument.ticker) {
      throw new MarketDataError(this.id, 'The asset has no ticker for Twelve Data.');
    }
    const url = `${BASE_URL}/quote?symbol=${encodeURIComponent(
      instrument.ticker,
    )}&apikey=${encodeURIComponent(this.apiKey)}`;
    const data = await fetchMarketJson<TwelveDataQuote>(url, {
      provider: this.id,
      timeoutMs: this.timeoutMs,
    });
    assertOk(data, this.id);
    if (text(data.close) === null) {
      throw new MarketDataError(this.id, 'Quote response did not contain a price.');
    }

    const asOf = quoteTimestamp(data);
    const quality = classifyQuote(asOf, this.capabilities.quoteDelayMinutes);

    return {
      value: {
        price: text(data.close)!,
        currency: text(data.currency) ?? instrument.currency,
        previousClose: text(data.previous_close),
        change: text(data.change),
        changePercent: text(data.percent_change),
        week52Low: text(data.fifty_two_week?.low),
        week52High: text(data.fifty_two_week?.high),
        marketState:
          data.is_market_open === undefined ? null : data.is_market_open ? 'open' : 'closed',
      },
      asOf,
      source: this.id,
      quality,
      note: this.capabilities.attribution ?? undefined,
    };
  }

  async getHistory(
    instrument: InstrumentRef,
    from: string,
    to: string,
  ): Promise<DataPoint<PriceBar>[]> {
    if (!instrument.ticker) {
      throw new MarketDataError(this.id, 'The asset has no ticker for Twelve Data.');
    }
    const url = `${BASE_URL}/time_series?symbol=${encodeURIComponent(
      instrument.ticker,
    )}&interval=1day&start_date=${from}&end_date=${to}&outputsize=5000&apikey=${encodeURIComponent(
      this.apiKey,
    )}`;
    const data = await fetchMarketJson<TwelveDataHistory>(url, {
      provider: this.id,
      timeoutMs: this.timeoutMs,
    });
    assertOk(data, this.id);
    const currency = data.meta?.currency ?? instrument.currency;
    return (data.values ?? []).flatMap((row) => {
      if (!row.datetime || text(row.close) === null) {
        return [];
      }
      return [
        {
          value: {
            date: row.datetime,
            open: text(row.open),
            high: text(row.high),
            low: text(row.low),
            close: text(row.close)!,
            adjustedClose: text(row.close),
            volume: text(row.volume),
            currency,
          },
          asOf: row.datetime,
          source: this.id,
          quality: 'last_available' as const,
          note: this.capabilities.attribution ?? undefined,
        },
      ];
    });
  }

  async getFundamentals(instrument: InstrumentRef): Promise<DataPoint<Fundamentals>> {
    const quote = await this.getQuote(instrument);
    return {
      value: {
        asOf: quote.asOf,
        currency: quote.value.currency,
        // The free plan does not include earnings, so P/E is genuinely unavailable.
        peRatio: null,
        week52Low: quote.value.week52Low,
        week52High: quote.value.week52High,
        previousClose: quote.value.previousClose,
        change: quote.value.change,
        changePercent: quote.value.changePercent,
        marketCap: null,
        eps: null,
      },
      asOf: quote.asOf,
      source: this.id,
      quality: quote.quality,
      note: 'Free plan: 52-week range and price variation; P/E is not included.',
    };
  }
}
