import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { newId } from '../../src/domain/ids';
import { createDb, type Database } from '../../src/infrastructure/db/client';
import {
  upsertAssetPrice,
  upsertFundamental,
  upsertMarketDividend,
  upsertMarketQuote,
} from '../../src/infrastructure/db/repositories/market-repository';
import type {
  Asset,
  AssetDetail,
  DashboardSummary,
  ScreenerResult,
  Watchlist,
} from '../../src/shared/finance-contracts';
import { apiFetch, loginWithTotp } from '../helpers/api';

const testEnv = env as unknown as { DB: D1Database };

let cookie = '';
let db: Database;

beforeEach(async () => {
  cookie = await loginWithTotp();
  db = createDb(testEnv.DB);
});

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Cookie', cookie);
  return apiFetch(path, { ...init, headers });
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await api(path, { method: 'POST', body: JSON.stringify(body) });
  expect(response.status).toBeLessThan(300);
  return (await response.json()) as T;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await api(path);
  expect(response.status).toBe(200);
  return (await response.json()) as T;
}

async function createPortfolio(name = 'Application features'): Promise<{ id: string }> {
  return post('/api/portfolios', { name, baseCurrency: 'EUR' });
}

async function createAccount(portfolioId: string): Promise<{ id: string }> {
  return post(`/api/portfolios/${portfolioId}/accounts`, {
    name: 'Broker',
    accountType: 'broker',
    currency: 'EUR',
  });
}

async function createAsset(overrides: Record<string, unknown> = {}): Promise<Asset> {
  return post('/api/assets', {
    name: 'Test asset',
    assetType: 'stock',
    quoteCurrency: 'EUR',
    ...overrides,
  });
}

async function addTransaction(
  portfolioId: string,
  accountId: string,
  body: Record<string, unknown>,
): Promise<void> {
  await post(`/api/portfolios/${portfolioId}/transactions`, { accountId, ...body });
}

const NOW = new Date().toISOString();
const TODAY = NOW.slice(0, 10);

async function seedQuote(assetId: string, overrides: Record<string, unknown> = {}): Promise<void> {
  await upsertMarketQuote(db, {
    id: newId(),
    assetId,
    source: 'test',
    price: '100',
    currency: 'EUR',
    asOf: NOW,
    fetchedAt: NOW,
    quality: 'live',
    ...overrides,
  } as Parameters<typeof upsertMarketQuote>[1]);
}

async function seedFundamental(
  assetId: string,
  overrides: Record<string, unknown> = {},
): Promise<void> {
  await upsertFundamental(db, {
    id: newId(),
    assetId,
    source: 'test',
    asOf: NOW,
    fetchedAt: NOW,
    currency: 'EUR',
    ...overrides,
  } as Parameters<typeof upsertFundamental>[1]);
}

describe('Phase 5 application features', () => {
  it('manages watchlists and shows only cached prices', async () => {
    const portfolio = await createPortfolio();
    const watched = await createAsset({ name: 'Watched stock', ticker: 'WCH' });
    await seedQuote(watched.id, {
      price: '42.5',
      change: '0.5',
      changePercent: '1.19',
    });

    expect(await getJson<Watchlist[]>(`/api/portfolios/${portfolio.id}/watchlists`)).toEqual([]);

    const created = await post<Watchlist>(`/api/portfolios/${portfolio.id}/watchlists`, {
      name: 'Long term',
    });
    expect(created.name).toBe('Long term');

    const added = await post<Watchlist>(
      `/api/portfolios/${portfolio.id}/watchlists/${created.id}/items`,
      { assetId: watched.id },
    );
    expect(added.items).toHaveLength(1);
    expect(added.items[0]?.assetName).toBe('Watched stock');
    expect(added.items[0]?.quote?.price).toBe('42.5');
    expect(added.items[0]?.quote?.changePercent).toBe('1.19');

    const duplicate = await api(`/api/portfolios/${portfolio.id}/watchlists/${created.id}/items`, {
      method: 'POST',
      body: JSON.stringify({ assetId: watched.id }),
    });
    expect(duplicate.status).toBe(409);

    const renamedResponse = await api(`/api/portfolios/${portfolio.id}/watchlists/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ name: 'Watch later' }),
    });
    expect(renamedResponse.status).toBe(200);
    expect(((await renamedResponse.json()) as Watchlist).name).toBe('Watch later');

    const afterRemoval = await api(
      `/api/portfolios/${portfolio.id}/watchlists/${created.id}/items/${watched.id}`,
      { method: 'DELETE' },
    );
    expect(afterRemoval.status).toBe(200);
    expect(((await afterRemoval.json()) as Watchlist).items).toEqual([]);

    const removedResponse = await api(`/api/portfolios/${portfolio.id}/watchlists/${created.id}`, {
      method: 'DELETE',
    });
    expect(removedResponse.status).toBe(200);
    expect(await getJson<Watchlist[]>(`/api/portfolios/${portfolio.id}/watchlists`)).toEqual([]);
  });

  it('screens cached assets without treating missing fundamentals as zero', async () => {
    const portfolio = await createPortfolio();
    const stock = await createAsset({
      name: 'Screened stock',
      ticker: 'ZZZ',
      market: 'XETRA',
    });
    const etf = await createAsset({
      name: 'Screened ETF',
      ticker: 'ETF',
      assetType: 'etf',
      market: 'XETRA',
    });

    await seedQuote(stock.id, {
      price: '100',
      changePercent: '5',
      week52Low: '50',
      week52High: '200',
    });
    await seedFundamental(stock.id, { peRatio: '20' });
    await seedQuote(etf.id, {
      price: '50',
      changePercent: '-1',
      week52Low: '10',
      week52High: '60',
    });

    const all = await getJson<ScreenerResult>(`/api/portfolios/${portfolio.id}/screener`);
    expect(all.total).toBe(2);
    const stockRow = all.assets.find((asset) => asset.assetId === stock.id);
    const etfRow = all.assets.find((asset) => asset.assetId === etf.id);
    expect(stockRow?.peRatio).toBe('20');
    expect(stockRow?.week52Position).toBe('33.333333333333');
    expect(etfRow?.peRatio).toBeNull();
    expect(etfRow?.week52Position).toBe('80');

    const peFiltered = await getJson<ScreenerResult>(
      `/api/portfolios/${portfolio.id}/screener?peMin=10&peMax=30`,
    );
    expect(peFiltered.total).toBe(1);
    expect(peFiltered.assets[0]?.assetId).toBe(stock.id);

    const etfOnly = await getJson<ScreenerResult>(
      `/api/portfolios/${portfolio.id}/screener?assetType=etf`,
    );
    expect(etfOnly.total).toBe(1);
    expect(etfOnly.assets[0]?.assetId).toBe(etf.id);

    const byQuery = await getJson<ScreenerResult>(
      `/api/portfolios/${portfolio.id}/screener?query=ZZZ`,
    );
    expect(byQuery.total).toBe(1);
    expect(byQuery.assets[0]?.assetId).toBe(stock.id);
  });

  it('combines ledger position, quote, fundamentals, dividends and history in asset detail', async () => {
    const portfolio = await createPortfolio();
    const account = await createAccount(portfolio.id);
    const asset = await createAsset({
      name: 'Detail stock',
      ticker: 'DTL',
      isin: 'DE0000000001',
      market: 'XETRA',
    });

    await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      grossAmount: '10000',
    });
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });
    await post(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: asset.id,
      valuationDate: TODAY,
      valuationKind: 'unit',
      unitPrice: '120',
      currency: 'EUR',
      fxRateToBase: '1',
    });

    await seedQuote(asset.id, {
      price: '130',
      change: '3',
      changePercent: '2.36',
      week52Low: '80',
      week52High: '150',
    });
    await seedFundamental(asset.id, { peRatio: '15', week52Low: '80', week52High: '150' });
    await upsertMarketDividend(db, {
      id: newId(),
      assetId: asset.id,
      source: 'test',
      exDate: '2026-03-01',
      payDate: '2026-03-15',
      amount: '1.5',
      currency: 'EUR',
      status: 'announced',
      fetchedAt: NOW,
    });
    await upsertAssetPrice(db, {
      id: newId(),
      assetId: asset.id,
      source: 'test',
      priceDate: '2026-01-02',
      close: '121',
      currency: 'EUR',
      fetchedAt: NOW,
    });
    await upsertAssetPrice(db, {
      id: newId(),
      assetId: asset.id,
      source: 'test',
      priceDate: '2026-01-03',
      close: '125',
      currency: 'EUR',
      fetchedAt: NOW,
    });

    const detail = await getJson<AssetDetail>(`/api/portfolios/${portfolio.id}/assets/${asset.id}`);
    expect(detail.asset.name).toBe('Detail stock');
    expect(detail.asset.isin).toBe('DE0000000001');
    expect(detail.quote?.price).toBe('130');
    expect(detail.fundamentals?.peRatio).toBe('15');
    expect(detail.dividends).toHaveLength(1);
    expect(detail.dividends[0]?.amount).toBe('1.5');
    expect(detail.position?.quantity).toBe('10');
    expect(detail.position?.averageUnitCost).toBe('100');
    expect(detail.accountPositions).toHaveLength(1);
    expect(detail.accountPositions[0]?.accountId).toBe(account.id);
    expect(detail.accountPositions[0]?.quantity).toBe('10');
    expect(detail.accountPositions[0]?.valuation?.unitPrice).toBe('120');
    expect(detail.history.bars.map((bar) => bar.close)).toEqual(['121', '125']);
  });

  it('reports partial performance and counts unpriced holdings instead of assuming zero', async () => {
    const portfolio = await createPortfolio();
    const account = await createAccount(portfolio.id);
    const priced = await createAsset({ name: 'Priced stock', ticker: 'PRC' });
    const unpriced = await createAsset({ name: 'Unpriced stock', ticker: 'UNP' });

    await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      grossAmount: '10000',
    });
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: priced.id,
      quantity: '10',
      unitPrice: '100',
    });
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-03',
      currency: 'EUR',
      assetId: unpriced.id,
      quantity: '5',
      unitPrice: '50',
    });
    await post(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: priced.id,
      valuationDate: TODAY,
      valuationKind: 'unit',
      unitPrice: '120',
      currency: 'EUR',
      fxRateToBase: '1',
    });
    await seedQuote(priced.id, {
      price: '130',
      change: '3',
      changePercent: '2.36',
    });

    const summary = await getJson<DashboardSummary>(`/api/portfolios/${portfolio.id}/dashboard`);

    expect(summary.performance.overall.unrealizedBase).toBe('200');
    expect(summary.performance.overall.realizedBase).toBe('0');
    expect(summary.performance.overall.totalBase).toBe('200');
    expect(summary.performance.overall.pricedPositions).toBe(1);
    expect(summary.performance.overall.unpricedPositions).toBe(1);
    expect(summary.performance.daily.changeBase).toBe('30');
    expect(summary.performance.daily.changePercent).toBe('2.362204724409');
    expect(summary.performance.daily.coveredPositions).toBe(1);
    expect(summary.performance.daily.missingPositions).toBe(1);
    expect(summary.movements).toHaveLength(1);
    expect(summary.movements[0]?.assetId).toBe(priced.id);
    expect(summary.warnings.some((warning) => warning.includes('no valuation'))).toBe(true);
    expect(summary.warnings.some((warning) => warning.includes('no cached quote'))).toBe(true);
  });
});
