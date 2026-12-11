import type {
  MarketDataQuality,
  MarketFundamental,
  MarketQuote,
} from '../shared/finance-contracts';
import { getCurrentLanguage } from './locale';

export const QUALITY_LABELS: Record<MarketDataQuality, string> = {
  live: 'Live',
  delayed: 'Delayed',
  last_available: 'Last available',
  stale: 'Stale',
  unavailable: 'Unavailable',
};

export function localizeDecimal(value: string): string {
  return getCurrentLanguage() === 'es' ? value.replace('.', ',') : value;
}

/** Formats an ISO timestamp for display without pretending to know the timezone. */
export function formatTimestamp(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    return value;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString().replace('T', ' ').slice(0, 16);
}

export function formatPercent(value: string | null): string {
  return value === null ? '—' : `${localizeDecimal(value)}%`;
}

/** A price with its own currency; no conversion is implied. */
export function formatPrice(value: string | null, currency: string): string {
  return value === null || value === '' ? '—' : `${localizeDecimal(value)} ${currency}`;
}

/** 52-week range from the best available source; each bound may be missing. */
export function priceRange(
  fundamentals: MarketFundamental | null,
  quote: MarketQuote | null,
): string {
  const low = fundamentals?.week52Low ?? quote?.week52Low ?? null;
  const high = fundamentals?.week52High ?? quote?.week52High ?? null;
  if (low === null && high === null) {
    return '—';
  }
  return `${low === null ? '—' : localizeDecimal(low)} – ${high === null ? '—' : localizeDecimal(high)}`;
}
