import {
  MarketDataError,
  type DataPoint,
  type FxRatePoint,
  type MarketDataProvider,
  type ProviderCapabilities,
} from '../../domain/market/types';
import { fetchMarketJson } from './http';

interface FrankfurterLatest {
  amount: number;
  base: string;
  date: string;
  rates: Record<string, number>;
}

interface FrankfurterSeries {
  amount: number;
  base: string;
  start_date: string;
  end_date: string;
  rates: Record<string, Record<string, number>>;
}

const BASE_URL = 'https://api.frankfurter.dev/v1';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function decimal(value: number): string {
  return String(value);
}

/**
 * Frankfurter mirrors central-bank reference rates. It needs no key and is used
 * only for FX; it is not a substitute for a traded market quote.
 */
export class FrankfurterProvider implements MarketDataProvider {
  readonly id = 'frankfurter';

  readonly capabilities: ProviderCapabilities = {
    quotes: false,
    eodHistory: false,
    fundamentals: false,
    fx: true,
    dividends: false,
    assetKinds: [],
    quoteDelayMinutes: 60 * 24,
    requiresKey: false,
    licence: 'Free central-bank reference rates; attribution to the underlying central bank.',
    attribution: 'Source: European Central Bank / Frankfurter',
  };

  constructor(private readonly timeoutMs?: number) {}

  async getFxRate(base: string, quote: string, date?: string): Promise<DataPoint<FxRatePoint>> {
    if (base === quote) {
      const asOf = date ?? todayIso();
      return {
        value: { base, quote, rate: '1', date: asOf, quality: 'last_available' },
        asOf,
        source: this.id,
        quality: 'last_available',
      };
    }

    const path = date ? `/${date}` : '/latest';
    const url = `${BASE_URL}${path}?base=${encodeURIComponent(base)}&symbols=${encodeURIComponent(
      quote,
    )}`;
    const data = await fetchMarketJson<FrankfurterLatest>(url, {
      provider: this.id,
      timeoutMs: this.timeoutMs,
    });
    const rate = data.rates[quote];
    if (rate === undefined) {
      throw new MarketDataError(this.id, `No ${base}/${quote} reference rate available.`);
    }
    const quality = data.date === todayIso() ? 'delayed' : 'last_available';
    return {
      value: { base, quote, rate: decimal(rate), date: data.date, quality },
      asOf: data.date,
      source: this.id,
      quality,
      note: this.capabilities.attribution ?? undefined,
    };
  }

  async getFxHistory(
    base: string,
    quote: string,
    from: string,
    to: string,
  ): Promise<DataPoint<FxRatePoint>[]> {
    if (base === quote) {
      return [];
    }
    const url = `${BASE_URL}/${from}..${to}?base=${encodeURIComponent(
      base,
    )}&symbols=${encodeURIComponent(quote)}`;
    const data = await fetchMarketJson<FrankfurterSeries>(url, {
      provider: this.id,
      timeoutMs: this.timeoutMs,
    });
    return Object.entries(data.rates).flatMap(([date, rates]) => {
      const rate = rates[quote];
      if (rate === undefined) {
        return [];
      }
      return [
        {
          value: { base, quote, rate: decimal(rate), date, quality: 'last_available' as const },
          asOf: date,
          source: this.id,
          quality: 'last_available' as const,
          note: this.capabilities.attribution ?? undefined,
        },
      ];
    });
  }
}
