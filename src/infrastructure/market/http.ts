import { MarketDataError } from '../../domain/market/types';

export interface MarketHttpOptions {
  provider: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_USER_AGENT =
  'InvestPortfolio/0.1 (+https://github.com/rafajcc/investportfolio; personal portfolio tracker)';

export async function fetchMarketJson<T>(url: string, options: MarketHttpOptions): Promise<T> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': DEFAULT_USER_AGENT,
        ...options.headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error';
    // Never include the request URL in the message: provider keys travel in query strings.
    throw new MarketDataError(options.provider, `Request failed (${name}).`);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    const detail = body.slice(0, 300).replace(/\s+/gu, ' ').trim();
    throw new MarketDataError(
      options.provider,
      `HTTP ${response.status}${detail ? `: ${detail}` : ''}`,
      response.status,
    );
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new MarketDataError(options.provider, 'Provider returned an invalid JSON response.');
  }
}
