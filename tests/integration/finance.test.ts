import { beforeEach, describe, expect, it } from 'vitest';
import { apiFetch, loginWithTotp } from '../helpers/api';

let cookie = '';

beforeEach(async () => {
  cookie = await loginWithTotp();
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

interface Portfolio {
  id: string;
  name: string;
  baseCurrency: string;
  isArchived: boolean;
}

interface Account {
  id: string;
  portfolioId: string;
  name: string;
  institution: string | null;
  accountType: string;
  currency: string;
  isArchived: boolean;
}

interface Asset {
  id: string;
  name: string;
  ticker: string | null;
  isin: string | null;
  quoteCurrency: string;
}

interface Transaction {
  id: string;
  type: string;
  tradeDate: string;
  quantity: string | null;
  cashEffect: string;
  correctionOf: string | null;
  correctedBy: string | null;
}

interface Ledger {
  positions: Array<{
    assetId: string;
    quantity: string;
    remainingFifoCost: string;
    baseRemainingFifoCost: string;
    realizedResult: string;
    unrealizedResult: string | null;
    valuation: unknown;
  }>;
  cash: Array<{
    accountId: string;
    currency: string;
    balance: string;
    negative: boolean;
  }>;
  consumptions: Array<{ quantity: string; realizedGain: string }>;
  lots: Array<{ quantityRemaining: string }>;
  warnings: string[];
}

interface Valuation {
  assetId: string;
  valuationDate: string;
  valuationKind: 'unit' | 'total';
  unitPrice: string | null;
  totalValue: string | null;
  currency: string;
}

interface FxRate {
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  rateDate: string;
}

interface EvolutionPoint {
  date: string;
  pricedPositions: number;
  unpricedPositions: number;
  positionsBaseValue: string;
  cashBaseValue: string;
  totalBaseValue: string;
}

async function createPortfolio(name: string): Promise<Portfolio> {
  return post<Portfolio>('/api/portfolios', { name, baseCurrency: 'EUR' });
}

async function createAccount(portfolioId: string, name = 'Broker'): Promise<Account> {
  return post<Account>(`/api/portfolios/${portfolioId}/accounts`, {
    name,
    accountType: 'broker',
    currency: 'EUR',
  });
}

async function createAsset(name: string, overrides: Record<string, unknown> = {}): Promise<Asset> {
  return post<Asset>('/api/assets', {
    name,
    assetType: 'stock',
    quoteCurrency: 'EUR',
    ...overrides,
  });
}

async function addTransaction(
  portfolioId: string,
  accountId: string,
  body: Record<string, unknown>,
): Promise<Transaction> {
  return post<Transaction>(`/api/portfolios/${portfolioId}/transactions`, {
    accountId,
    ...body,
  });
}

describe('finance API', () => {
  it('requires an authenticated session', async () => {
    const response = await apiFetch('/api/portfolios');
    expect(response.status).toBe(401);
  });

  it('creates portfolios, accounts and assets and archives a portfolio', async () => {
    const portfolio = await createPortfolio('Core holdings');
    const account = await createAccount(portfolio.id, 'DEGIRO');
    const asset = await createAsset('World ETF', {
      assetType: 'etf',
      ticker: 'iwda',
      isin: 'IE00B4L5Y983',
      country: 'IE',
    });

    expect(account.portfolioId).toBe(portfolio.id);
    expect(asset.ticker).toBe('IWDA');

    const detailResponse = await api(`/api/portfolios/${portfolio.id}`);
    const detail = (await detailResponse.json()) as { accounts: Account[] };
    expect(detail.accounts.map((entry) => entry.name)).toEqual(['DEGIRO']);

    const archiveResponse = await api(`/api/portfolios/${portfolio.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isArchived: true }),
    });
    expect(archiveResponse.status).toBe(200);
    expect(((await archiveResponse.json()) as Portfolio).isArchived).toBe(true);
  });

  it('rejects duplicate ISINs with a conflict', async () => {
    await createAsset('First fund', { isin: 'IE00B4L5Y983' });
    const response = await api('/api/assets', {
      method: 'POST',
      body: JSON.stringify({
        name: 'Duplicate fund',
        assetType: 'etf',
        quoteCurrency: 'EUR',
        isin: 'IE00B4L5Y983',
      }),
    });
    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe('CONFLICT');
  });

  it('replays the mandatory fee-free FIFO example through the API', async () => {
    const portfolio = await createPortfolio('FIFO example');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Example stock');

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
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-02-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '120',
    });
    await addTransaction(portfolio.id, account.id, {
      type: 'SELL',
      tradeDate: '2026-03-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '12',
      unitPrice: '130',
    });

    const ledgerResponse = await api(`/api/portfolios/${portfolio.id}/ledger`);
    expect(ledgerResponse.status).toBe(200);
    const ledger = (await ledgerResponse.json()) as Ledger;

    expect(ledger.consumptions.map((entry) => entry.quantity)).toEqual(['10', '2']);
    expect(ledger.positions[0]).toMatchObject({
      quantity: '8',
      remainingFifoCost: '960',
      realizedResult: '320',
      unrealizedResult: null,
    });
    expect(ledger.lots.filter((lot) => lot.quantityRemaining !== '0')).toHaveLength(1);
    expect(ledger.cash[0]).toMatchObject({ currency: 'EUR', balance: '9360' });
  });

  it('rejects an oversell and leaves no transaction behind', async () => {
    const portfolio = await createPortfolio('Oversell');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Scarce stock');

    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const response = await api(`/api/portfolios/${portfolio.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        accountId: account.id,
        type: 'SELL',
        tradeDate: '2026-01-03',
        currency: 'EUR',
        assetId: asset.id,
        quantity: '11',
        unitPrice: '130',
      }),
    });
    expect(response.status).toBe(422);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'INSUFFICIENT_LOTS',
    );

    const historyResponse = await api(`/api/portfolios/${portfolio.id}/transactions`);
    expect(((await historyResponse.json()) as Transaction[]).length).toBe(1);
  });

  it('captures gross, withholding and net dividend cash', async () => {
    const portfolio = await createPortfolio('Dividends');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Dividend payer');

    const dividend = await addTransaction(portfolio.id, account.id, {
      type: 'DIVIDEND',
      tradeDate: '2026-04-01',
      currency: 'EUR',
      assetId: asset.id,
      grossAmount: '100',
      withholdingTax: '15',
      taxes: '5',
    });

    expect(dividend.cashEffect).toBe('80');
    const ledgerResponse = await api(`/api/portfolios/${portfolio.id}/ledger`);
    const ledger = (await ledgerResponse.json()) as Ledger;
    expect(ledger.cash[0]!.balance).toBe('80');
  });

  it('keeps multi-currency cash and FX conversions consistent', async () => {
    const portfolio = await createPortfolio('Multi currency');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('US stock', {
      quoteCurrency: 'USD',
      ticker: 'USD1',
    });

    await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      grossAmount: '1000',
    });
    const conversion = await addTransaction(portfolio.id, account.id, {
      type: 'FX_CONVERSION',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      grossAmount: '500',
      fxTargetCurrency: 'USD',
      fxRate: '1.1',
    });
    expect(conversion.cashEffect).toBe('-500');

    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-03',
      currency: 'USD',
      fxRateToBase: '0.909090909091',
      assetId: asset.id,
      quantity: '4',
      unitPrice: '100',
    });

    const ledgerResponse = await api(`/api/portfolios/${portfolio.id}/ledger`);
    const ledger = (await ledgerResponse.json()) as Ledger;
    const eur = ledger.cash.find((bucket) => bucket.currency === 'EUR')!;
    const usd = ledger.cash.find((bucket) => bucket.currency === 'USD')!;

    expect(eur.balance).toBe('500');
    expect(usd.balance).toBe('150');
    expect(ledger.positions[0]!.baseRemainingFifoCost).toBe('363.63636364');
  });

  it('rejects asset transactions in a currency other than the quote currency', async () => {
    const portfolio = await createPortfolio('Currency safety');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Euro asset');

    const response = await api(`/api/portfolios/${portfolio.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        accountId: account.id,
        type: 'BUY',
        tradeDate: '2026-01-02',
        currency: 'USD',
        fxRateToBase: '0.9',
        assetId: asset.id,
        quantity: '1',
        unitPrice: '100',
      }),
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'CURRENCY_MISMATCH',
    );
  });

  it('computes unrealized results only from explicit manual valuations', async () => {
    const portfolio = await createPortfolio('Valuation');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Private holding');

    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const before = (await (await api(`/api/portfolios/${portfolio.id}/ledger`)).json()) as Ledger;
    expect(before.positions[0]!.unrealizedResult).toBeNull();
    expect(before.warnings.join(' ')).toMatch(/No valuation/u);

    const valuationResponse = await api(`/api/portfolios/${portfolio.id}/valuations`, {
      method: 'POST',
      body: JSON.stringify({
        assetId: asset.id,
        valuationDate: '2026-02-01',
        unitPrice: '150',
      }),
    });
    expect(valuationResponse.status).toBe(201);

    const after = (await (await api(`/api/portfolios/${portfolio.id}/ledger`)).json()) as Ledger;
    expect(after.positions[0]).toMatchObject({
      unrealizedResult: '500',
      baseUnrealizedResult: '500',
    });

    const asOfBefore = (await (
      await api(`/api/portfolios/${portfolio.id}/ledger?asOf=2026-01-31`)
    ).json()) as Ledger;
    expect(asOfBefore.positions[0]!.unrealizedResult).toBeNull();
  });

  it('reuses a valuation for the same asset and date', async () => {
    const portfolio = await createPortfolio('Valuation upsert');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Revalued holding');
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '2',
      unitPrice: '100',
    });

    await post(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: asset.id,
      valuationDate: '2026-02-01',
      unitPrice: '110',
    });
    await post(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: asset.id,
      valuationDate: '2026-02-01',
      unitPrice: '130',
    });

    const valuationsResponse = await api(`/api/portfolios/${portfolio.id}/valuations`);
    const valuations = (await valuationsResponse.json()) as Valuation[];
    expect(valuations).toHaveLength(1);
    expect(valuations[0]!.unitPrice).toBe('130');

    const ledger = (await (await api(`/api/portfolios/${portfolio.id}/ledger`)).json()) as Ledger;
    expect(ledger.positions[0]!.unrealizedResult).toBe('60');
  });

  it('supports total-value valuations only on consolidated positions', async () => {
    const portfolio = await createPortfolio('Total valuation');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Non-listed holding', { assetType: 'pension' });
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const valuation = await post<Valuation>(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: asset.id,
      valuationDate: '2026-02-01',
      valuationKind: 'total',
      totalValue: '1250',
    });
    expect(valuation.valuationKind).toBe('total');
    expect(valuation.totalValue).toBe('1250');
    expect(valuation.unitPrice).toBeNull();

    const ledger = (await (await api(`/api/portfolios/${portfolio.id}/ledger`)).json()) as Ledger;
    expect(ledger.positions[0]!.unrealizedResult).toBe('250');
    expect(ledger.positions[0]!.valuation).toMatchObject({ kind: 'total', totalValue: '1250' });

    const accountLedger = (await (
      await api(`/api/portfolios/${portfolio.id}/ledger?groupBy=account`)
    ).json()) as Ledger & {
      accountPositions: Array<{ unrealizedResult: string | null }>;
    };
    expect(accountLedger.accountPositions[0]!.unrealizedResult).toBeNull();
  });

  it('stores reusable manual FX rates and computes valuation evolution', async () => {
    const portfolio = await createPortfolio('FX and evolution');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('FX holding');
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '2',
      unitPrice: '100',
    });

    const fxRate = await post<FxRate>(`/api/portfolios/${portfolio.id}/fx-rates`, {
      fromCurrency: 'USD',
      toCurrency: 'EUR',
      rate: '0.92',
      rateDate: '2026-01-02',
    });
    expect(fxRate.rate).toBe('0.92');

    const rates = (await (
      await api(`/api/portfolios/${portfolio.id}/fx-rates`)
    ).json()) as FxRate[];
    expect(rates).toHaveLength(1);

    await post(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: asset.id,
      valuationDate: '2026-02-01',
      unitPrice: '150',
    });
    await post(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: asset.id,
      valuationDate: '2026-03-01',
      unitPrice: '175',
    });

    const evolution = (await (
      await api(`/api/portfolios/${portfolio.id}/evolution`)
    ).json()) as EvolutionPoint[];
    expect(evolution).toHaveLength(2);
    expect(evolution[1]).toMatchObject({
      date: '2026-03-01',
      pricedPositions: 1,
      unpricedPositions: 0,
      positionsBaseValue: '350',
      cashBaseValue: '-200',
      totalBaseValue: '150',
    });
  });

  it('records corrections as append-only adjustments without rewriting history', async () => {
    const portfolio = await createPortfolio('Corrections');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Corrected stock');

    const original = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const correction = await post<Transaction>(
      `/api/portfolios/${portfolio.id}/transactions/${original.id}/corrections`,
      { quantity: '-2', unitPrice: '100', cashEffect: '200' },
    );
    expect(correction.type).toBe('ADJUSTMENT');
    expect(correction.correctionOf).toBe(original.id);

    const history = (await (
      await api(`/api/portfolios/${portfolio.id}/transactions`)
    ).json()) as Transaction[];
    expect(history).toHaveLength(2);
    expect(history.find((entry) => entry.id === original.id)!.quantity).toBe('10');

    const ledger = (await (await api(`/api/portfolios/${portfolio.id}/ledger`)).json()) as Ledger;
    expect(ledger.positions[0]!.quantity).toBe('8');
    expect(ledger.positions[0]!.remainingFifoCost).toBe('800');
    expect(ledger.cash[0]!.balance).toBe('-800');
  });

  it('does not allow an account from another portfolio to be used', async () => {
    const first = await createPortfolio('First');
    const second = await createPortfolio('Second');
    const foreignAccount = await createAccount(second.id);

    const response = await api(`/api/portfolios/${first.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        accountId: foreignAccount.id,
        type: 'DEPOSIT',
        tradeDate: '2026-01-02',
        currency: 'EUR',
        grossAmount: '10',
      }),
    });
    expect(response.status).toBe(404);
  });

  it('edits and archives accounts and blocks new ledger rows while archived', async () => {
    const portfolio = await createPortfolio('Account lifecycle');
    const account = await createAccount(portfolio.id, 'DEGIRO');
    const patchAccount = (body: Record<string, unknown>) =>
      api(`/api/portfolios/${portfolio.id}/accounts/${account.id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });

    const renameResponse = await patchAccount({
      name: 'DEGIRO Main',
      institution: 'DEGIRO',
      accountType: 'broker',
    });
    expect(renameResponse.status).toBe(200);
    expect((await renameResponse.json()) as Account).toMatchObject({
      name: 'DEGIRO Main',
      institution: 'DEGIRO',
      accountType: 'broker',
      isArchived: false,
    });

    await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      grossAmount: '1000',
    });

    const currencyResponse = await patchAccount({ currency: 'USD' });
    expect(currencyResponse.status).toBe(409);
    expect(((await currencyResponse.json()) as { error: { code: string } }).error.code).toBe(
      'CONFLICT',
    );

    const archiveResponse = await patchAccount({ isArchived: true });
    expect(archiveResponse.status).toBe(200);
    expect(((await archiveResponse.json()) as Account).isArchived).toBe(true);

    const blockedResponse = await api(`/api/portfolios/${portfolio.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        accountId: account.id,
        type: 'DEPOSIT',
        tradeDate: '2026-01-02',
        currency: 'EUR',
        grossAmount: '10',
      }),
    });
    expect(blockedResponse.status).toBe(409);
    expect(((await blockedResponse.json()) as { error: { code: string } }).error.code).toBe(
      'CONFLICT',
    );

    // Archiving hides nothing: the account and its history stay readable.
    const detail = (await (await api(`/api/portfolios/${portfolio.id}`)).json()) as {
      accounts: Account[];
    };
    expect(detail.accounts[0]!.isArchived).toBe(true);
    const history = (await (
      await api(`/api/portfolios/${portfolio.id}/transactions`)
    ).json()) as Transaction[];
    expect(history).toHaveLength(1);

    const restoreResponse = await patchAccount({ isArchived: false });
    expect(restoreResponse.status).toBe(200);
    await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      grossAmount: '10',
    });
  });

  it('filters and paginates the history and exposes correction links', async () => {
    const portfolio = await createPortfolio('History');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('History stock');

    const deposit = await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      grossAmount: '1000',
    });
    const buy = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });
    await addTransaction(portfolio.id, account.id, {
      type: 'DIVIDEND',
      tradeDate: '2026-02-01',
      currency: 'EUR',
      assetId: asset.id,
      grossAmount: '20',
    });
    const correction = await post<Transaction>(
      `/api/portfolios/${portfolio.id}/transactions/${buy.id}/corrections`,
      { quantity: '-1', unitPrice: '100', cashEffect: '100' },
    );

    const history = async (query: string) =>
      (await (
        await api(`/api/portfolios/${portfolio.id}/transactions?${query}`)
      ).json()) as Transaction[];

    const deposits = await history('type=DEPOSIT');
    expect(deposits.map((entry) => entry.id)).toEqual([deposit.id]);

    const byAccount = await history(`accountId=${account.id}`);
    expect(byAccount).toHaveLength(4);

    const byAsset = await history(`assetId=${asset.id}`);
    expect(byAsset.map((entry) => entry.type).sort()).toEqual(['ADJUSTMENT', 'BUY', 'DIVIDEND']);

    const byDate = await history('from=2026-01-02&to=2026-02-01');
    expect(byDate).toHaveLength(3);

    const firstPage = await history('limit=2&offset=0');
    const secondPage = await history('limit=2&offset=2');
    expect(firstPage.map((entry) => entry.id)).toEqual([expect.any(String), correction.id]);
    expect(firstPage[0]!.type).toBe('DIVIDEND');
    expect(secondPage.map((entry) => entry.id)).toEqual([buy.id, deposit.id]);

    expect(byAccount.find((entry) => entry.id === buy.id)!.correctedBy).toBe(correction.id);
  });
});
