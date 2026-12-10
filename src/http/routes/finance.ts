import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { createDb } from '../../infrastructure/db/client';
import { requireSession } from '../middleware/auth';
import { requireParam, parseBody, parseQuery } from '../lib/validation';
import { DomainError } from '../../domain/errors';
import {
  correctionSchema,
  createAccountSchema,
  createAssetSchema,
  createPortfolioSchema,
  createTransactionSchema,
  csvImportSchema,
  csvPreviewSchema,
  asOfQuerySchema,
  applyMarketQuoteSchema,
  fxRateQuerySchema,
  ledgerQuerySchema,
  marketDividendQuerySchema,
  marketHistoryQuerySchema,
  screenerQuerySchema,
  createWatchlistSchema,
  updateWatchlistSchema,
  watchlistItemSchema,
  transactionQuerySchema,
  updateAccountSchema,
  updateAssetSchema,
  updatePortfolioSchema,
  upsertFxRateSchema,
  upsertValuationSchema,
} from '../dto/finance';
import {
  createAccount,
  createPortfolio,
  editAccount,
  editPortfolio,
  getAccounts,
  getPortfolios,
} from '../../application/portfolio-service';
import { createAsset, editAsset, getAssets } from '../../application/asset-service';
import {
  correctTransaction,
  createTransaction,
  getLedgerSnapshot,
  getPortfolioEvolution,
  getTransactions,
} from '../../application/transaction-service';
import { getValuations, upsertValuation } from '../../application/valuation-service';
import { getFxRates, upsertFxRate } from '../../application/fx-rate-service';
import { getDividendSummary } from '../../application/dividend-service';
import { getNetWorthSummary } from '../../application/net-worth-service';
import { importCsvTransactions, previewCsvImport } from '../../application/csv-import-service';
import {
  applyMarketQuote,
  getMarketDataOverview,
  getMarketHistory,
  refreshMarketData,
  refreshMarketDividends,
  refreshMarketFx,
} from '../../application/market-data-service';
import { getAssetDetail } from '../../application/asset-detail-service';
import { getDashboardSummary } from '../../application/dashboard-service';
import {
  addWatchlistItem,
  createWatchlist,
  getWatchlistById,
  getWatchlists,
  removeWatchlist,
  removeWatchlistItem,
  renameWatchlist,
} from '../../application/watchlist-service';
import { runScreener } from '../../application/screener-service';
import { createMarketDataProviders } from '../../infrastructure/market/providers';
import type { PortfolioDetail, ScreenerCriteria } from '../../shared/finance-contracts';
import type { ScreenerQueryDto } from '../dto/finance';

export const financeRoutes = new Hono<AppEnv>();

financeRoutes.use('*', requireSession);

financeRoutes.get('/portfolios', async (c) => {
  const db = createDb(c.env.DB);
  return c.json(await getPortfolios(db, c.get('user').id));
});

financeRoutes.post('/portfolios', async (c) => {
  const db = createDb(c.env.DB);
  const input = await parseBody(c, createPortfolioSchema);
  const portfolio = await createPortfolio(db, c.get('user').id, input, new Date().toISOString());
  return c.json(portfolio, 201);
});

financeRoutes.get('/portfolios/:portfolioId', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const portfolios = await getPortfolios(db, c.get('user').id);
  const portfolio = portfolios.find((entry) => entry.id === portfolioId);
  if (!portfolio) {
    throw new DomainError('NOT_FOUND', 'Portfolio not found.');
  }
  const accounts = await getAccounts(db, c.get('user').id, portfolioId);
  const response: PortfolioDetail = { portfolio, accounts };
  return c.json(response);
});

financeRoutes.patch('/portfolios/:portfolioId', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, updatePortfolioSchema);
  return c.json(
    await editPortfolio(db, c.get('user').id, portfolioId, input, new Date().toISOString()),
  );
});

financeRoutes.get('/portfolios/:portfolioId/accounts', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  return c.json(await getAccounts(db, c.get('user').id, portfolioId));
});

financeRoutes.post('/portfolios/:portfolioId/accounts', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, createAccountSchema);
  return c.json(
    await createAccount(db, c.get('user').id, portfolioId, input, new Date().toISOString()),
    201,
  );
});

financeRoutes.patch('/portfolios/:portfolioId/accounts/:accountId', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const accountId = requireParam(c, 'accountId');
  const input = await parseBody(c, updateAccountSchema);
  return c.json(
    await editAccount(
      db,
      c.get('user').id,
      portfolioId,
      accountId,
      input,
      new Date().toISOString(),
    ),
  );
});

financeRoutes.get('/assets', async (c) => {
  const db = createDb(c.env.DB);
  return c.json(await getAssets(db));
});

financeRoutes.post('/assets', async (c) => {
  const db = createDb(c.env.DB);
  const input = await parseBody(c, createAssetSchema);
  return c.json(await createAsset(db, c.get('user').id, input, new Date().toISOString()), 201);
});

financeRoutes.patch('/assets/:assetId', async (c) => {
  const db = createDb(c.env.DB);
  const assetId = requireParam(c, 'assetId');
  const input = await parseBody(c, updateAssetSchema);
  return c.json(await editAsset(db, c.get('user').id, assetId, input, new Date().toISOString()));
});

financeRoutes.get('/portfolios/:portfolioId/transactions', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const filters = parseQuery(c, transactionQuerySchema);
  return c.json(await getTransactions(db, c.get('user').id, portfolioId, filters));
});

financeRoutes.get('/portfolios/:portfolioId/dividends', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  return c.json(await getDividendSummary(db, c.get('user').id, portfolioId));
});

financeRoutes.get('/portfolios/:portfolioId/net-worth', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const query = parseQuery(c, asOfQuerySchema);
  return c.json(await getNetWorthSummary(db, c.get('user').id, portfolioId, query.asOf));
});

financeRoutes.get('/portfolios/:portfolioId/evolution', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  return c.json(await getPortfolioEvolution(db, c.get('user').id, portfolioId));
});

financeRoutes.post('/portfolios/:portfolioId/transactions', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, createTransactionSchema);
  return c.json(
    await createTransaction(db, c.get('user').id, portfolioId, input, new Date().toISOString()),
    201,
  );
});

financeRoutes.post('/portfolios/:portfolioId/imports/csv/preview', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, csvPreviewSchema);
  return c.json(await previewCsvImport(db, c.get('user').id, portfolioId, input));
});

financeRoutes.post('/portfolios/:portfolioId/imports/csv', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, csvImportSchema);
  return c.json(
    await importCsvTransactions(
      db,
      c.get('user').id,
      portfolioId,
      input,
      input.excludeRows ?? [],
      new Date().toISOString(),
    ),
    201,
  );
});

financeRoutes.post(
  '/portfolios/:portfolioId/transactions/:transactionId/corrections',
  async (c) => {
    const db = createDb(c.env.DB);
    const portfolioId = requireParam(c, 'portfolioId');
    const transactionId = requireParam(c, 'transactionId');
    const input = await parseBody(c, correctionSchema);
    return c.json(
      await correctTransaction(
        db,
        c.get('user').id,
        portfolioId,
        transactionId,
        input,
        new Date().toISOString(),
      ),
      201,
    );
  },
);

financeRoutes.get('/portfolios/:portfolioId/ledger', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const query = parseQuery(c, ledgerQuerySchema);
  return c.json(await getLedgerSnapshot(db, c.get('user').id, portfolioId, query.asOf));
});

financeRoutes.get('/portfolios/:portfolioId/valuations', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const query = parseQuery(c, ledgerQuerySchema);
  return c.json(await getValuations(db, c.get('user').id, portfolioId, query.asOf));
});

financeRoutes.post('/portfolios/:portfolioId/valuations', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, upsertValuationSchema);
  return c.json(
    await upsertValuation(db, c.get('user').id, portfolioId, input, new Date().toISOString()),
    201,
  );
});

financeRoutes.get('/portfolios/:portfolioId/fx-rates', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const filters = parseQuery(c, fxRateQuerySchema);
  return c.json(await getFxRates(db, c.get('user').id, portfolioId, filters));
});

financeRoutes.post('/portfolios/:portfolioId/fx-rates', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, upsertFxRateSchema);
  return c.json(
    await upsertFxRate(db, c.get('user').id, portfolioId, input, new Date().toISOString()),
    201,
  );
});

financeRoutes.get('/portfolios/:portfolioId/market-data', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  return c.json(await getMarketDataOverview(db, c.get('user').id, portfolioId, c.env));
});

financeRoutes.post('/portfolios/:portfolioId/market-data/refresh', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  return c.json(
    await refreshMarketData(
      db,
      c.get('user').id,
      portfolioId,
      createMarketDataProviders(c.env),
      new Date().toISOString(),
    ),
  );
});

financeRoutes.get('/portfolios/:portfolioId/market-data/assets/:assetId/history', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const assetId = requireParam(c, 'assetId');
  const query = parseQuery(c, marketHistoryQuerySchema);
  return c.json(
    await getMarketHistory(
      db,
      c.get('user').id,
      portfolioId,
      assetId,
      query,
      createMarketDataProviders(c.env),
      new Date().toISOString(),
    ),
  );
});

financeRoutes.post('/portfolios/:portfolioId/market-data/quotes/apply', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, applyMarketQuoteSchema);
  return c.json(
    await applyMarketQuote(db, c.get('user').id, portfolioId, input, new Date().toISOString()),
  );
});

financeRoutes.post('/portfolios/:portfolioId/market-data/fx/refresh', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  return c.json(
    await refreshMarketFx(
      db,
      c.get('user').id,
      portfolioId,
      createMarketDataProviders(c.env),
      new Date().toISOString(),
    ),
  );
});

financeRoutes.post('/portfolios/:portfolioId/market-data/dividends/refresh', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const query = parseQuery(c, marketDividendQuerySchema);
  return c.json(
    await refreshMarketDividends(
      db,
      c.get('user').id,
      portfolioId,
      query,
      createMarketDataProviders(c.env),
      new Date().toISOString(),
    ),
  );
});

function toScreenerCriteria(input: ScreenerQueryDto): ScreenerCriteria {
  return {
    assetType: input.assetType ?? null,
    market: input.market ?? null,
    currency: input.currency ?? null,
    query: input.query ?? null,
    peMin: input.peMin ?? null,
    peMax: input.peMax ?? null,
    changePercentMin: input.changePercentMin ?? null,
    changePercentMax: input.changePercentMax ?? null,
    week52PositionMin: input.week52PositionMin ?? null,
    week52PositionMax: input.week52PositionMax ?? null,
  };
}

financeRoutes.get('/portfolios/:portfolioId/dashboard', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  return c.json(await getDashboardSummary(db, c.get('user').id, portfolioId, c.env));
});

financeRoutes.get('/portfolios/:portfolioId/assets/:assetId', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const assetId = requireParam(c, 'assetId');
  return c.json(await getAssetDetail(db, c.get('user').id, portfolioId, assetId));
});

financeRoutes.get('/portfolios/:portfolioId/screener', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const query = parseQuery(c, screenerQuerySchema);
  return c.json(await runScreener(db, c.get('user').id, portfolioId, toScreenerCriteria(query)));
});

financeRoutes.get('/portfolios/:portfolioId/watchlists', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  return c.json(await getWatchlists(db, c.get('user').id, portfolioId));
});

financeRoutes.post('/portfolios/:portfolioId/watchlists', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const input = await parseBody(c, createWatchlistSchema);
  return c.json(
    await createWatchlist(db, c.get('user').id, portfolioId, input, new Date().toISOString()),
    201,
  );
});

financeRoutes.get('/portfolios/:portfolioId/watchlists/:watchlistId', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const watchlistId = requireParam(c, 'watchlistId');
  return c.json(await getWatchlistById(db, c.get('user').id, portfolioId, watchlistId));
});

financeRoutes.patch('/portfolios/:portfolioId/watchlists/:watchlistId', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const watchlistId = requireParam(c, 'watchlistId');
  const input = await parseBody(c, updateWatchlistSchema);
  return c.json(
    await renameWatchlist(
      db,
      c.get('user').id,
      portfolioId,
      watchlistId,
      input,
      new Date().toISOString(),
    ),
  );
});

financeRoutes.delete('/portfolios/:portfolioId/watchlists/:watchlistId', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const watchlistId = requireParam(c, 'watchlistId');
  await removeWatchlist(db, c.get('user').id, portfolioId, watchlistId);
  return c.json({ deleted: true });
});

financeRoutes.post('/portfolios/:portfolioId/watchlists/:watchlistId/items', async (c) => {
  const db = createDb(c.env.DB);
  const portfolioId = requireParam(c, 'portfolioId');
  const watchlistId = requireParam(c, 'watchlistId');
  const input = await parseBody(c, watchlistItemSchema);
  return c.json(
    await addWatchlistItem(
      db,
      c.get('user').id,
      portfolioId,
      watchlistId,
      input.assetId,
      new Date().toISOString(),
    ),
    201,
  );
});

financeRoutes.delete(
  '/portfolios/:portfolioId/watchlists/:watchlistId/items/:assetId',
  async (c) => {
    const db = createDb(c.env.DB);
    const portfolioId = requireParam(c, 'portfolioId');
    const watchlistId = requireParam(c, 'watchlistId');
    const assetId = requireParam(c, 'assetId');
    return c.json(
      await removeWatchlistItem(
        db,
        c.get('user').id,
        portfolioId,
        watchlistId,
        assetId,
        new Date().toISOString(),
      ),
    );
  },
);
