export type MarketQuality = 'live' | 'delayed' | 'last_available' | 'stale' | 'unavailable';

export type InstrumentKind = 'stock' | 'etf' | 'mutual_fund' | 'fund' | 'other';

export interface InstrumentRef {
  id: string;
  ticker: string | null;
  isin: string | null;
  exchange: string | null;
  currency: string;
  kind: InstrumentKind;
}

export interface Quote {
  price: string;
  currency: string;
  previousClose: string | null;
  change: string | null;
  changePercent: string | null;
  week52Low: string | null;
  week52High: string | null;
  marketState: string | null;
}

export interface PriceBar {
  date: string;
  open: string | null;
  high: string | null;
  low: string | null;
  close: string;
  adjustedClose: string | null;
  volume: string | null;
  currency: string;
}

export interface FxRatePoint {
  base: string;
  quote: string;
  rate: string;
  date: string;
  quality: MarketQuality;
}

export interface Fundamentals {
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
}

export interface DividendAnnouncement {
  exDate: string | null;
  payDate: string | null;
  amount: string;
  currency: string;
  frequency: string | null;
  status: 'announced' | 'expected';
}

export interface DataPoint<T> {
  value: T;
  /** Timestamp or date of the underlying observation, never the fetch time. */
  asOf: string;
  source: string;
  quality: MarketQuality;
  note?: string;
}

export interface ProviderCapabilities {
  quotes: boolean;
  eodHistory: boolean;
  fundamentals: boolean;
  fx: boolean;
  dividends: boolean;
  assetKinds: InstrumentKind[];
  /** Expected delay in minutes for a "current" quote. */
  quoteDelayMinutes: number;
  requiresKey: boolean;
  licence: string;
  attribution: string | null;
}

export interface MarketDataProvider {
  readonly id: string;
  readonly capabilities: ProviderCapabilities;
  getQuote?(instrument: InstrumentRef): Promise<DataPoint<Quote>>;
  getHistory?(instrument: InstrumentRef, from: string, to: string): Promise<DataPoint<PriceBar>[]>;
  getFundamentals?(instrument: InstrumentRef): Promise<DataPoint<Fundamentals>>;
  getDividends?(
    instrument: InstrumentRef,
    from: string,
    to: string,
  ): Promise<DataPoint<DividendAnnouncement>[]>;
  getFxRate?(base: string, quote: string, date?: string): Promise<DataPoint<FxRatePoint>>;
  getFxHistory?(
    base: string,
    quote: string,
    from: string,
    to: string,
  ): Promise<DataPoint<FxRatePoint>[]>;
}

export class MarketDataError extends Error {
  constructor(
    readonly provider: string,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'MarketDataError';
  }
}

/** Classifies a quote from its observation time and the provider's declared delay. */
export function classifyQuote(
  asOf: string,
  providerDelayMinutes: number,
  now: Date = new Date(),
): MarketQuality {
  const observed = new Date(asOf).getTime();
  if (!Number.isFinite(observed)) {
    return 'last_available';
  }
  const ageMinutes = Math.max(0, (now.getTime() - observed) / 60_000);
  if (ageMinutes <= Math.max(0, providerDelayMinutes) + 15) {
    return providerDelayMinutes === 0 ? 'live' : 'delayed';
  }
  if (ageMinutes <= 3 * 24 * 60) {
    return 'last_available';
  }
  return 'stale';
}
