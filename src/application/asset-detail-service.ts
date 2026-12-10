import { assertIsoDate } from '../domain/dates';
import { DomainError } from '../domain/errors';
import { replayLedger } from '../domain/ledger/replay';
import type { Database } from '../infrastructure/db/client';
import {
  getAsset,
  listAccounts,
  listAssets,
  listTransactionsForReplay,
  listValuations,
} from '../infrastructure/db/repositories/finance-repository';
import {
  listAssetPrices,
  listFundamentals,
  listMarketDividends,
  listMarketQuotes,
} from '../infrastructure/db/repositories/market-repository';
import type { AssetRow } from '../infrastructure/db/schema';
import type {
  AssetDetail,
  AssetDetailAccountPosition,
  MarketHistoryResult,
  MarketQuote,
} from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import {
  displayedQuoteQuality,
  toMarketDividend,
  toMarketFundamental,
  toMarketPriceBar,
  toMarketQuote,
} from './market-data-service';
import {
  latestValuationsByAsset,
  mapLedgerSnapshot,
  toAsset,
  toDomainTransaction,
} from './mappers';

const HISTORY_DAYS = 365;

function historyRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date(to);
  from.setUTCDate(from.getUTCDate() - HISTORY_DAYS);
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
}

function quoteOf(row: ReturnType<typeof toMarketQuote> | undefined): MarketQuote | null {
  if (!row) {
    return null;
  }
  return { ...row, quality: displayedQuoteQuality(row) };
}

function missingQuoteReason(asset: AssetRow, quote: MarketQuote | null): string | null {
  if (asset.isManualValuation) {
    return 'This asset is marked for manual valuation; no market quote is expected.';
  }
  if (!asset.ticker) {
    return 'No ticker configured, so no market quote can be fetched.';
  }
  if (!quote) {
    return 'No cached quote yet. Refresh market data to load a price.';
  }
  return null;
}

/**
 * Read-only asset detail projection. It combines the existing ledger replay,
 * latest valuation and cached market data. It never calls a provider and never
 * writes a valuation; fetching history or applying a quote stays explicit.
 */
export async function getAssetDetail(
  db: Database,
  userId: string,
  portfolioId: string,
  assetId: string,
  asOf?: string,
): Promise<AssetDetail> {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  if (asOf) {
    assertIsoDate(asOf, 'as-of date');
  }
  const effectiveDate = asOf ?? new Date().toISOString().slice(0, 10);
  const asset = await getAsset(db, assetId);
  if (!asset) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }

  const [rows, assets, accounts, valuationRows, quoteRows, fundamentalRows, dividendRows] =
    await Promise.all([
      listTransactionsForReplay(db, portfolioId, asOf),
      listAssets(db),
      listAccounts(db, portfolioId),
      listValuations(db, portfolioId, asOf),
      listMarketQuotes(db, [assetId]),
      listFundamentals(db, [assetId]),
      listMarketDividends(db, [assetId]),
    ]);

  const latestValuations = latestValuationsByAsset(valuationRows);
  const replay = replayLedger(rows.map(toDomainTransaction), { valuations: latestValuations });
  const snapshot = mapLedgerSnapshot(replay, assets, accounts);
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const assetById = new Map(assets.map((entry) => [entry.id, entry]));

  const position =
    snapshot.positions.find(
      (entry) =>
        entry.assetId === assetId && !entry.quantity.startsWith('-') && entry.quantity !== '0',
    ) ?? null;

  const accountPositions: AssetDetailAccountPosition[] = snapshot.accountPositions
    .filter(
      (entry) =>
        entry.assetId === assetId && !entry.quantity.startsWith('-') && entry.quantity !== '0',
    )
    .map((entry) => {
      const account = entry.accountId ? accountById.get(entry.accountId) : undefined;
      return {
        accountId: entry.accountId ?? '',
        accountName: entry.accountName,
        institution: account?.institution ?? null,
        currency: entry.currency,
        quantity: entry.quantity,
        averageUnitCost: entry.averageUnitCost,
        totalAcquisitionCost: entry.totalAcquisitionCost,
        remainingFifoCost: entry.remainingFifoCost,
        baseRemainingFifoCost: entry.baseRemainingFifoCost,
        unrealizedResult: entry.unrealizedResult,
        baseUnrealizedResult: entry.baseUnrealizedResult,
        valuation: entry.valuation,
      };
    });

  const quoteRow = quoteRows
    .slice()
    .sort((left, right) => right.fetchedAt.localeCompare(left.fetchedAt))[0];
  const quote = quoteOf(quoteRow ? toMarketQuote(quoteRow) : undefined);
  const fundamentalRow = fundamentalRows
    .slice()
    .sort((left, right) => right.fetchedAt.localeCompare(left.fetchedAt))[0];
  const fundamentals = fundamentalRow ? toMarketFundamental(fundamentalRow) : null;
  const dividends = dividendRows.map(toMarketDividend);

  const range = historyRange();
  const priceRows = await listAssetPrices(db, assetId, range.from, range.to);
  const historyWarning = priceRows.length
    ? []
    : ['No cached price history for the last year. Use “Fetch history” to load it explicitly.'];
  const history: MarketHistoryResult = {
    assetId,
    source: priceRows[0]?.source ?? null,
    cached: priceRows.length > 0,
    bars: priceRows.map(toMarketPriceBar),
    warnings: historyWarning,
  };

  const warnings: string[] = [];
  const quoteReason = missingQuoteReason(asset, quote);
  if (quoteReason) {
    warnings.push(quoteReason);
  }
  if (quote?.quality === 'stale') {
    warnings.push('The latest quote is stale. Refresh market data before relying on it.');
  }
  if (!position) {
    warnings.push('You do not currently hold this asset in this portfolio.');
  } else if (!position.valuation) {
    warnings.push(
      'This position has no valuation, so its current value and unrealised result are unavailable.',
    );
  }
  warnings.push(...history.warnings);

  return {
    portfolioId,
    baseCurrency: portfolio.baseCurrency,
    asOf: effectiveDate,
    asset: toAsset(assetById.get(assetId) ?? asset),
    quote,
    fundamentals,
    dividends,
    position,
    accountPositions,
    valuation: position?.valuation ?? null,
    history,
    warnings,
  };
}
