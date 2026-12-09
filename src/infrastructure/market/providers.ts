import type { MarketDataProvider } from '../../domain/market/types';
import type { MarketProviderStatus } from '../../shared/finance-contracts';
import { FinnhubProvider } from './finnhub-provider';
import { FrankfurterProvider } from './frankfurter-provider';
import { TwelveDataProvider } from './twelve-data-provider';

export interface MarketDataEnv {
  TWELVE_DATA_API_KEY?: string;
  FINNHUB_API_KEY?: string;
  MARKET_DATA_TIMEOUT_MS?: string;
}

function timeoutMs(env: MarketDataEnv): number | undefined {
  const parsed = Number(env.MARKET_DATA_TIMEOUT_MS);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Providers are ordered by preference for quotes: Finnhub first (live quotes and
 * P/E), then Twelve Data. History always uses Twelve Data because Finnhub's
 * candles are premium. Frankfurter handles FX without a key.
 */
export function createMarketDataProviders(env: MarketDataEnv): MarketDataProvider[] {
  const timeout = timeoutMs(env);
  const providers: MarketDataProvider[] = [new FrankfurterProvider(timeout)];
  if (env.FINNHUB_API_KEY) {
    providers.push(new FinnhubProvider(env.FINNHUB_API_KEY, timeout));
  }
  if (env.TWELVE_DATA_API_KEY) {
    providers.push(new TwelveDataProvider(env.TWELVE_DATA_API_KEY, timeout));
  }
  return providers;
}

/** Includes providers that are not configured so the UI can explain how to enable them. */
export function describeMarketProviders(env: MarketDataEnv): MarketProviderStatus[] {
  const timeout = timeoutMs(env);
  const configured: Array<{ provider: MarketDataProvider; configured: boolean; note: string }> = [
    {
      provider: new FrankfurterProvider(timeout),
      configured: true,
      note: 'Keyless central-bank reference rates.',
    },
    {
      provider: new FinnhubProvider(env.FINNHUB_API_KEY ?? '', timeout),
      configured: Boolean(env.FINNHUB_API_KEY),
      note: env.FINNHUB_API_KEY
        ? 'Live quotes, P/E and 52-week metrics for supported symbols.'
        : 'Set FINNHUB_API_KEY to enable live quotes and P/E.',
    },
    {
      provider: new TwelveDataProvider(env.TWELVE_DATA_API_KEY ?? '', timeout),
      configured: Boolean(env.TWELVE_DATA_API_KEY),
      note: env.TWELVE_DATA_API_KEY
        ? 'EOD history and fallback quotes within the free plan.'
        : 'Set TWELVE_DATA_API_KEY to enable EOD history.',
    },
  ];

  return configured.map(({ provider, configured: isConfigured, note }) => ({
    id: provider.id,
    configured: isConfigured,
    requiresKey: provider.capabilities.requiresKey,
    quotes: provider.capabilities.quotes,
    history: provider.capabilities.eodHistory,
    fundamentals: provider.capabilities.fundamentals,
    fx: provider.capabilities.fx,
    dividends: provider.capabilities.dividends,
    attribution: provider.capabilities.attribution,
    licence: provider.capabilities.licence,
    note,
  }));
}
