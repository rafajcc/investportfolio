import { normaliseDecimal, parseDecimal, SCALES, type Decimal } from '../domain/money/decimal';
import type { Database } from '../infrastructure/db/client';
import { listFxRates } from '../infrastructure/db/repositories/finance-repository';
import { listMarketFxRates } from '../infrastructure/db/repositories/market-repository';
import type {
  DashboardMovement,
  DashboardPerformance,
  DashboardSummary,
  MarketQuote,
} from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { getDividendSummary } from './dividend-service';
import { getMarketDataOverview } from './market-data-service';
import type { MarketDataEnv } from '../infrastructure/market/providers';
import { getNetWorthSummary } from './net-worth-service';
import { getLedgerSnapshot } from './transaction-service';

function money(value: Decimal): string {
  return normaliseDecimal(value, SCALES.money);
}

interface FxLookup {
  get(fromCurrency: string, toCurrency: string): Decimal | null;
}

function buildFxLookup(
  manual: Awaited<ReturnType<typeof listFxRates>>,
  market: Awaited<ReturnType<typeof listMarketFxRates>>,
  baseCurrency: string,
): FxLookup {
  const manualRates = new Map<string, Decimal>();
  for (const row of manual) {
    if (row.toCurrency !== baseCurrency) continue;
    const key = row.fromCurrency;
    if (!manualRates.has(key)) {
      manualRates.set(key, parseDecimal(row.rate));
    }
  }
  const marketRates = new Map<string, Decimal>();
  for (const row of market) {
    if (row.toCurrency !== baseCurrency) continue;
    const key = row.fromCurrency;
    if (!marketRates.has(key)) {
      marketRates.set(key, parseDecimal(row.rate));
    }
  }

  return {
    get(fromCurrency: string, toCurrency: string): Decimal | null {
      if (fromCurrency === toCurrency) {
        return parseDecimal('1');
      }
      if (toCurrency !== baseCurrency) {
        return null;
      }
      return manualRates.get(fromCurrency) ?? marketRates.get(fromCurrency) ?? null;
    },
  };
}

/**
 * Dashboard projection. It reuses the ledger, net-worth, dividend and cached
 * market-data services instead of duplicating their rules. Performance is only
 * computed from data that actually exists: unpriced positions and quotes without
 * an FX rate are counted as missing, never valued at zero.
 */
export async function getDashboardSummary(
  db: Database,
  userId: string,
  portfolioId: string,
  env: MarketDataEnv,
): Promise<DashboardSummary> {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const [netWorth, ledger, dividends, marketOverview, manualFx, marketFx] = await Promise.all([
    getNetWorthSummary(db, userId, portfolioId),
    getLedgerSnapshot(db, userId, portfolioId),
    getDividendSummary(db, userId, portfolioId),
    getMarketDataOverview(db, userId, portfolioId, env),
    listFxRates(db, portfolioId),
    listMarketFxRates(db, portfolioId),
  ]);

  const baseCurrency = portfolio.baseCurrency;
  const fx = buildFxLookup(manualFx, marketFx, baseCurrency);

  // The overview already contains display-quality quotes; reuse them by asset.
  const quotesByAsset = new Map<string, MarketQuote>();
  for (const entry of marketOverview.assets) {
    if (entry.quote) {
      quotesByAsset.set(entry.assetId, entry.quote);
    }
  }

  let unrealized = parseDecimal('0');
  let realized = parseDecimal('0');
  let pricedPositions = 0;
  let unpricedPositions = 0;
  let dailyChange = parseDecimal('0');
  let coveredMarketValue = parseDecimal('0');
  let coveredPositions = 0;
  let missingPositions = 0;

  const heldPositions = ledger.positions.filter((position) =>
    parseDecimal(position.quantity).isPositive(),
  );

  for (const position of ledger.positions) {
    realized = realized.plus(parseDecimal(position.baseRealizedResult));
  }

  for (const position of heldPositions) {
    if (position.baseUnrealizedResult !== null) {
      unrealized = unrealized.plus(position.baseUnrealizedResult);
      pricedPositions += 1;
    } else {
      unpricedPositions += 1;
    }

    const quote = quotesByAsset.get(position.assetId);
    if (!quote || quote.change === null) {
      missingPositions += 1;
      continue;
    }
    const rate = fx.get(quote.currency, baseCurrency);
    if (!rate) {
      missingPositions += 1;
      continue;
    }
    const quantity = parseDecimal(position.quantity);
    dailyChange = dailyChange.plus(quantity.times(parseDecimal(quote.change)).times(rate));
    coveredMarketValue = coveredMarketValue.plus(
      quantity.times(parseDecimal(quote.price)).times(rate),
    );
    coveredPositions += 1;
  }

  const previousValue = coveredMarketValue.minus(dailyChange);
  const dailyPercent = previousValue.isZero()
    ? null
    : normaliseDecimal(dailyChange.div(previousValue).times(100), SCALES.ratio);

  const overallNote =
    unpricedPositions > 0
      ? 'Unrealised result covers only positions with a valuation; unpriced positions are excluded rather than assumed flat.'
      : 'Unrealised result of held positions plus realised ledger results. This is not a time-weighted return.';
  const dailyNote =
    missingPositions > 0
      ? 'Daily movement covers only holdings with a cached quote and an FX rate; the rest are excluded.'
      : 'Daily movement of priced holdings versus the previous close, converted to the base currency.';

  const performance: DashboardPerformance = {
    overall: {
      unrealizedBase: money(unrealized),
      realizedBase: money(realized),
      totalBase: money(unrealized.plus(realized)),
      pricedPositions,
      unpricedPositions,
      note: overallNote,
    },
    daily: {
      changeBase: money(dailyChange),
      changePercent: dailyPercent,
      coveredPositions,
      missingPositions,
      note: dailyNote,
    },
  };

  const movements: DashboardMovement[] = [];
  for (const entry of marketOverview.assets) {
    const quote = entry.quote;
    if (!quote) {
      continue;
    }
    movements.push({
      assetId: entry.assetId,
      assetName: entry.assetName,
      ticker: entry.ticker,
      currency: quote.currency,
      price: quote.price,
      change: quote.change,
      changePercent: quote.changePercent,
      quality: quote.quality,
      asOf: quote.asOf,
    });
  }
  movements.sort((left, right) => {
    const leftValue = left.changePercent === null ? -1 : Math.abs(Number(left.changePercent));
    const rightValue = right.changePercent === null ? -1 : Math.abs(Number(right.changePercent));
    return rightValue - leftValue;
  });
  movements.splice(8);

  const warnings = new Set<string>(netWorth.warnings);
  for (const warning of marketOverview.warnings) {
    warnings.add(warning);
  }
  if (unpricedPositions > 0) {
    warnings.add(
      `${unpricedPositions} held position${unpricedPositions === 1 ? '' : 's'} have no valuation; total value and overall performance are partial.`,
    );
  }
  if (missingPositions > 0 && heldPositions.length > 0) {
    warnings.add(
      `${missingPositions} held position${missingPositions === 1 ? '' : 's'} have no cached quote or FX rate; daily performance is partial.`,
    );
  }
  const staleQuotes = marketOverview.assets.filter(
    (entry) => entry.quote?.quality === 'stale',
  ).length;
  if (staleQuotes > 0) {
    warnings.add(
      `${staleQuotes} quote${staleQuotes === 1 ? ' is' : 's are'} stale. Refresh market data for current prices.`,
    );
  }

  return {
    portfolioId,
    baseCurrency,
    asOf: netWorth.asOf,
    totalBaseValue: netWorth.totalBaseValue,
    pricedCount: netWorth.pricedCount,
    unpricedCount: netWorth.unpricedCount,
    performance,
    dividends: dividends.totals,
    movements,
    warnings: [...warnings],
  };
}
