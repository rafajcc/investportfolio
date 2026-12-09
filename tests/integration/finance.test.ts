import { beforeEach, describe, expect, it } from 'vitest';
import { apiFetch, loginWithTotp } from '../helpers/api';
import type { CsvImportPreview, CsvImportResult } from '../../src/shared/finance-contracts';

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

async function getJson<T>(path: string): Promise<T> {
  const response = await api(path);
  expect(response.status).toBe(200);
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

interface DividendTotals {
  grossAmount: string;
  withholdingTax: string;
  taxes: string;
  deductions: string;
  correctionAmount: string;
  netAmount: string;
  count: number;
  correctedCount: number;
}

interface DividendGroup {
  key: string;
  label: string;
  totals: DividendTotals;
}

interface DividendSummary {
  baseCurrency: string;
  totals: DividendTotals;
  byYear: DividendGroup[];
  byAsset: DividendGroup[];
  byAccount: DividendGroup[];
  entries: Array<{
    id: string;
    assetName: string | null;
    accountName: string | null;
    currency: string;
    grossAmount: string;
    baseGrossAmount: string;
    baseWithholdingTax: string;
    baseTaxes: string;
    baseNetAmount: string;
    correctionCount: number;
    correctionAmount: string;
    baseCorrectionAmount: string;
    correctedNetAmount: string;
    baseCorrectedNetAmount: string;
  }>;
}

interface NetWorthGroup {
  key: string;
  label: string;
  baseValue: string;
  pricedCount: number;
  unpricedCount: number;
}

interface NetWorthComponent {
  id: string;
  source: 'position' | 'cash' | 'valuation';
  category: 'listed_investment' | 'cash_and_bank' | 'manual_asset';
  assetId: string | null;
  assetName: string | null;
  accountName: string | null;
  institution: string | null;
  currency: string;
  value: string | null;
  baseValue: string | null;
  priced: boolean;
  note: string | null;
}

interface NetWorthSummary {
  baseCurrency: string;
  asOf: string;
  totalBaseValue: string;
  pricedCount: number;
  unpricedCount: number;
  byCategory: NetWorthGroup[];
  byAssetType: NetWorthGroup[];
  byAccount: NetWorthGroup[];
  byCurrency: NetWorthGroup[];
  components: NetWorthComponent[];
  warnings: string[];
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

    const summary = await getJson<DividendSummary>(`/api/portfolios/${portfolio.id}/dividends`);
    expect(summary.totals).toMatchObject({
      grossAmount: '100',
      withholdingTax: '15',
      taxes: '5',
      deductions: '20',
      netAmount: '80',
      count: 1,
      correctedCount: 0,
    });
  });

  it('summarises dividends by year, asset and account using stored FX rates', async () => {
    const portfolio = await createPortfolio('Dividend summary');
    const euroAccount = await createAccount(portfolio.id, 'Broker EUR');
    const dollarAccount = await createAccount(portfolio.id, 'Broker USD');
    const euroAsset = await createAsset('Euro dividend payer');
    const dollarAsset = await createAsset('USD dividend payer', {
      quoteCurrency: 'USD',
      ticker: 'DIVUSD',
    });

    await addTransaction(portfolio.id, euroAccount.id, {
      type: 'DIVIDEND',
      tradeDate: '2025-06-01',
      currency: 'EUR',
      assetId: euroAsset.id,
      grossAmount: '100',
      withholdingTax: '15',
      taxes: '5',
    });
    await addTransaction(portfolio.id, dollarAccount.id, {
      type: 'DIVIDEND',
      tradeDate: '2026-03-01',
      currency: 'USD',
      fxRateToBase: '0.9',
      assetId: dollarAsset.id,
      grossAmount: '200',
      withholdingTax: '30',
      taxes: '10',
    });
    await addTransaction(portfolio.id, euroAccount.id, {
      type: 'DIVIDEND',
      tradeDate: '2026-04-01',
      currency: 'EUR',
      assetId: euroAsset.id,
      grossAmount: '50',
    });

    const summary = await getJson<DividendSummary>(`/api/portfolios/${portfolio.id}/dividends`);

    expect(summary.baseCurrency).toBe('EUR');
    expect(summary.totals).toMatchObject({
      grossAmount: '330',
      withholdingTax: '42',
      taxes: '14',
      deductions: '56',
      correctionAmount: '0',
      netAmount: '274',
      count: 3,
      correctedCount: 0,
    });
    expect(summary.byYear.map((group) => group.key)).toEqual(['2026', '2025']);
    expect(summary.byYear[0]!.totals).toMatchObject({
      grossAmount: '230',
      netAmount: '194',
      count: 2,
    });
    expect(summary.byYear[1]!.totals).toMatchObject({
      grossAmount: '100',
      netAmount: '80',
      count: 1,
    });

    const euroGroup = summary.byAsset.find((group) => group.key === euroAsset.id)!;
    const dollarGroup = summary.byAsset.find((group) => group.key === dollarAsset.id)!;
    expect(euroGroup.totals).toMatchObject({ grossAmount: '150', netAmount: '130' });
    expect(dollarGroup.totals).toMatchObject({ grossAmount: '180', netAmount: '144' });

    expect(summary.byAccount.find((group) => group.key === euroAccount.id)!.totals.netAmount).toBe(
      '130',
    );
    expect(
      summary.byAccount.find((group) => group.key === dollarAccount.id)!.totals.netAmount,
    ).toBe('144');

    expect(summary.entries).toHaveLength(3);
    expect(summary.entries[0]).toMatchObject({
      assetName: 'Euro dividend payer',
      currency: 'EUR',
      grossAmount: '50',
      baseNetAmount: '50',
    });
    expect(summary.entries[1]).toMatchObject({
      assetName: 'USD dividend payer',
      currency: 'USD',
      baseGrossAmount: '180',
      baseWithholdingTax: '27',
      baseTaxes: '9',
      baseNetAmount: '144',
    });
  });

  it('applies dividend corrections without double counting or rewriting history', async () => {
    const portfolio = await createPortfolio('Dividend corrections');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Corrected dividend payer');

    const dividend = await addTransaction(portfolio.id, account.id, {
      type: 'DIVIDEND',
      tradeDate: '2026-05-01',
      currency: 'EUR',
      assetId: asset.id,
      grossAmount: '100',
      withholdingTax: '15',
    });

    const before = await getJson<DividendSummary>(`/api/portfolios/${portfolio.id}/dividends`);
    expect(before.totals.netAmount).toBe('85');

    const correction = await post<Transaction>(
      `/api/portfolios/${portfolio.id}/transactions/${dividend.id}/corrections`,
      { cashEffect: '-85', note: 'Dividend reversed by broker' },
    );
    expect(correction.type).toBe('ADJUSTMENT');
    expect(correction.correctionOf).toBe(dividend.id);

    const after = await getJson<DividendSummary>(`/api/portfolios/${portfolio.id}/dividends`);
    expect(after.totals).toMatchObject({
      grossAmount: '100',
      withholdingTax: '15',
      deductions: '15',
      correctionAmount: '-85',
      netAmount: '0',
      count: 1,
      correctedCount: 1,
    });
    expect(after.entries).toHaveLength(1);
    expect(after.entries[0]).toMatchObject({
      id: dividend.id,
      correctionCount: 1,
      correctionAmount: '-85',
      baseCorrectionAmount: '-85',
      correctedNetAmount: '0',
      baseCorrectedNetAmount: '0',
    });
    expect(after.byAsset[0]!.totals).toMatchObject({
      correctionAmount: '-85',
      netAmount: '0',
      count: 1,
    });

    const history = await getJson<Transaction[]>(`/api/portfolios/${portfolio.id}/transactions`);
    expect(history.filter((entry) => entry.type === 'DIVIDEND')).toHaveLength(1);
    expect(history).toHaveLength(2);

    const ledger = await getJson<Ledger>(`/api/portfolios/${portfolio.id}/ledger`);
    expect(ledger.cash[0]!.balance).toBe('0');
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

  it('builds global net worth once across positions, cash and external assets', async () => {
    const portfolio = await createPortfolio('Net worth');
    const account = await createAccount(portfolio.id, 'DEGIRO');
    const asset = await createAsset('World ETF', { assetType: 'etf' });
    const pension = await createAsset('Company pension', {
      assetType: 'pension',
      isManualValuation: true,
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
      valuationDate: '2026-02-01',
      unitPrice: '150',
    });
    await post(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: pension.id,
      valuationDate: '2026-02-01',
      valuationKind: 'total',
      totalValue: '25000',
    });

    const summary = await getJson<NetWorthSummary>(`/api/portfolios/${portfolio.id}/net-worth`);
    expect(summary.baseCurrency).toBe('EUR');
    expect(summary.totalBaseValue).toBe('35500');
    expect(summary.pricedCount).toBe(3);
    expect(summary.unpricedCount).toBe(0);
    expect(summary.byCategory).toEqual([
      {
        key: 'listed_investment',
        label: 'Listed investments',
        baseValue: '1500',
        pricedCount: 1,
        unpricedCount: 0,
      },
      {
        key: 'cash_and_bank',
        label: 'Cash & bank balances',
        baseValue: '9000',
        pricedCount: 1,
        unpricedCount: 0,
      },
      {
        key: 'manual_asset',
        label: 'Other manually valued assets',
        baseValue: '25000',
        pricedCount: 1,
        unpricedCount: 0,
      },
    ]);

    // Cash from the ledger is counted exactly once, even though the same account
    // also holds an investment position.
    const cashComponents = summary.components.filter((component) => component.source === 'cash');
    expect(cashComponents).toHaveLength(1);
    expect(cashComponents[0]).toMatchObject({
      accountName: 'DEGIRO',
      currency: 'EUR',
      value: '9000',
      baseValue: '9000',
      category: 'cash_and_bank',
    });
    expect(summary.components.filter((component) => component.source === 'valuation')).toHaveLength(
      1,
    );
    expect(summary.byAccount.find((group) => group.key === account.id)!.baseValue).toBe('10500');
    expect(summary.byAccount.find((group) => group.key === '__external__')!.baseValue).toBe(
      '25000',
    );
    expect(summary.byCurrency).toEqual([
      {
        key: 'EUR',
        label: 'EUR',
        baseValue: '35500',
        pricedCount: 3,
        unpricedCount: 0,
      },
    ]);

    // The ledger itself is untouched by the read-only projection.
    const ledger = await getJson<Ledger>(`/api/portfolios/${portfolio.id}/ledger`);
    expect(ledger.positions[0]!.quantity).toBe('10');
    expect(ledger.cash[0]!.balance).toBe('9000');

    // Before the valuation dates the position and external asset stay unpriced.
    const before = await getJson<NetWorthSummary>(
      `/api/portfolios/${portfolio.id}/net-worth?asOf=2026-01-31`,
    );
    expect(before.totalBaseValue).toBe('9000');
    expect(before.unpricedCount).toBe(2);
    expect(before.components.filter((component) => !component.priced)).toHaveLength(2);
  });

  it('converts external assets and cash with their stored historical FX rates', async () => {
    const portfolio = await createPortfolio('Net worth FX');
    const usdAccount = await post<Account>(`/api/portfolios/${portfolio.id}/accounts`, {
      name: 'USD savings',
      accountType: 'bank',
      currency: 'USD',
    });
    const gold = await createAsset('Gold bars', {
      assetType: 'physical_gold',
      quoteCurrency: 'USD',
      isManualValuation: true,
    });

    await addTransaction(portfolio.id, usdAccount.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-02-01',
      currency: 'USD',
      fxRateToBase: '0.9',
      grossAmount: '1000',
    });
    await post(`/api/portfolios/${portfolio.id}/valuations`, {
      assetId: gold.id,
      valuationDate: '2026-02-01',
      valuationKind: 'total',
      totalValue: '2000',
      fxRateToBase: '0.9',
    });

    const summary = await getJson<NetWorthSummary>(`/api/portfolios/${portfolio.id}/net-worth`);
    expect(summary.totalBaseValue).toBe('2700');
    expect(summary.byCurrency).toEqual([
      {
        key: 'USD',
        label: 'USD',
        baseValue: '2700',
        pricedCount: 2,
        unpricedCount: 0,
      },
    ]);
    const goldComponent = summary.components.find((component) => component.source === 'valuation')!;
    expect(goldComponent).toMatchObject({
      category: 'manual_asset',
      currency: 'USD',
      value: '2000',
      baseValue: '1800',
    });
    const cashComponent = summary.components.find((component) => component.source === 'cash')!;
    expect(cashComponent).toMatchObject({ value: '1000', baseValue: '900' });
  });

  it('lists assets without a valuation instead of treating them as zero', async () => {
    const portfolio = await createPortfolio('Net worth unpriced');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Unpriced stock');
    const pension = await createAsset('Unfunded pension', {
      assetType: 'pension',
      isManualValuation: true,
    });

    await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      grossAmount: '1000',
    });
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const summary = await getJson<NetWorthSummary>(`/api/portfolios/${portfolio.id}/net-worth`);
    expect(summary.totalBaseValue).toBe('0');
    expect(summary.pricedCount).toBe(0);
    expect(summary.unpricedCount).toBe(2);
    expect(summary.components.every((component) => component.priced === false)).toBe(true);
    expect(summary.components.map((component) => component.assetId).sort()).toEqual(
      [asset.id, pension.id].sort(),
    );
    expect(
      summary.byCategory.find((group) => group.key === 'listed_investment')!.unpricedCount,
    ).toBe(1);
    expect(summary.byCategory.find((group) => group.key === 'manual_asset')!.unpricedCount).toBe(1);
    expect(summary.warnings.join(' ')).toMatch(/No valuation/u);
  });

  it('imports European CSV rows through the existing ledger validation', async () => {
    const portfolio = await createPortfolio('CSV import');
    const broker = await createAccount(portfolio.id, 'Broker');
    const bank = await createAccount(portfolio.id, 'Bank');
    const asset = await createAsset('CSV Test AG', { ticker: 'CSV' });

    const csv = [
      'Datum;Typ;Wertpapier;Konto;Stück;Kurs;Betrag;Gebühr;Währung',
      '02.01.2026;Kauf;CSV Test AG;Broker;10;100,50;;1,25;EUR',
      '03.01.2026;Einzahlung;;Broker;;;2.000,00;;EUR',
      '04.01.2026;Verkauf;CSV Test AG;Broker;4;120,00;;0,50;EUR',
      '05.01.2026;Einzahlung;;Bank;;;500,00;;EUR',
    ].join('\n');
    const mapping = {
      tradeDate: 'Datum',
      type: 'Typ',
      asset: 'Wertpapier',
      account: 'Konto',
      quantity: 'Stück',
      unitPrice: 'Kurs',
      grossAmount: 'Betrag',
      commission: 'Gebühr',
      currency: 'Währung',
    };

    const preview = await post<CsvImportPreview>(
      `/api/portfolios/${portfolio.id}/imports/csv/preview`,
      { csvText: csv, mapping },
    );
    expect(preview.delimiter).toBe(';');
    expect(preview.rowCount).toBe(4);
    expect(preview.validCount).toBe(4);
    expect(preview.invalidCount).toBe(0);
    expect(preview.rows[0]?.draft).toMatchObject({
      type: 'BUY',
      tradeDate: '2026-01-02',
      assetId: asset.id,
      accountId: broker.id,
      quantity: '10',
      unitPrice: '100.50',
      commission: '1.25',
    });

    const result = await post<CsvImportResult>(`/api/portfolios/${portfolio.id}/imports/csv`, {
      csvText: csv,
      mapping,
    });
    expect(result).toMatchObject({ imported: 4, skippedDuplicates: 0, rejected: 0 });

    const ledger = await getJson<Ledger>(`/api/portfolios/${portfolio.id}/ledger`);
    expect(ledger.positions).toHaveLength(1);
    expect(ledger.positions[0]).toMatchObject({
      assetId: asset.id,
      quantity: '6',
      realizedResult: '77',
    });
    expect(ledger.cash.find((entry) => entry.accountId === broker.id)).toMatchObject({
      currency: 'EUR',
      balance: '1473.25',
    });
    expect(ledger.cash.find((entry) => entry.accountId === bank.id)).toMatchObject({
      currency: 'EUR',
      balance: '500',
    });

    const history = await getJson<Transaction[]>(
      `/api/portfolios/${portfolio.id}/transactions?limit=50`,
    );
    expect(history).toHaveLength(4);
    expect(history.find((entry) => entry.type === 'BUY')).toMatchObject({
      tradeDate: '2026-01-02',
      quantity: '10',
    });
  });

  it('reports invalid CSV rows with the reason and imports nothing', async () => {
    const portfolio = await createPortfolio('CSV invalid rows');
    const account = await createAccount(portfolio.id);

    const csv = [
      'date,type,asset,quantity,price,currency',
      '31/02/2026,BUY,Missing,1,10,EUR',
      '2026-01-01,BUY,Missing,1,10,EUR',
      '2026-01-02,TRANSFER,Missing,1,10,EUR',
    ].join('\n');
    const mapping = {
      tradeDate: 'date',
      type: 'type',
      asset: 'asset',
      quantity: 'quantity',
      unitPrice: 'price',
      currency: 'currency',
    };

    const preview = await post<CsvImportPreview>(
      `/api/portfolios/${portfolio.id}/imports/csv/preview`,
      { csvText: csv, mapping, defaultAccountId: account.id },
    );
    expect(preview.validCount).toBe(0);
    expect(preview.invalidCount).toBe(3);
    expect(preview.rows[0]?.errors.join(' ')).toMatch(/Invalid date/u);
    expect(preview.rows[1]?.errors.join(' ')).toMatch(/Unknown asset/u);
    expect(preview.rows[2]?.errors.join(' ')).toMatch(/Unsupported transaction type/u);

    const result = await post<CsvImportResult>(`/api/portfolios/${portfolio.id}/imports/csv`, {
      csvText: csv,
      mapping,
      defaultAccountId: account.id,
    });
    expect(result).toMatchObject({ imported: 0, skippedDuplicates: 0, rejected: 3 });
    expect(result.rows.map((row) => row.status)).toEqual(['rejected', 'rejected', 'rejected']);

    const ledger = await getJson<Ledger>(`/api/portfolios/${portfolio.id}/ledger`);
    expect(ledger.positions).toHaveLength(0);
    expect(ledger.cash).toHaveLength(0);
  });

  it('prevents the same CSV batch from being imported twice', async () => {
    const portfolio = await createPortfolio('CSV duplicates');
    const account = await createAccount(portfolio.id);
    const csv = ['date,type,amount,currency', '2026-02-01,DEPOSIT,100.00,EUR'].join('\n');
    const mapping = {
      tradeDate: 'date',
      type: 'type',
      grossAmount: 'amount',
      currency: 'currency',
    };

    const first = await post<CsvImportResult>(`/api/portfolios/${portfolio.id}/imports/csv`, {
      csvText: csv,
      mapping,
      defaultAccountId: account.id,
    });
    expect(first).toMatchObject({ imported: 1, skippedDuplicates: 0, rejected: 0 });

    const second = await post<CsvImportResult>(`/api/portfolios/${portfolio.id}/imports/csv`, {
      csvText: csv,
      mapping,
      defaultAccountId: account.id,
    });
    expect(second).toMatchObject({ imported: 0, skippedDuplicates: 1, rejected: 0 });

    const preview = await post<CsvImportPreview>(
      `/api/portfolios/${portfolio.id}/imports/csv/preview`,
      { csvText: csv, mapping, defaultAccountId: account.id },
    );
    expect(preview.duplicateCount).toBe(1);
    expect(preview.rows[0]?.duplicate).toBe(true);

    const ledger = await getJson<Ledger>(`/api/portfolios/${portfolio.id}/ledger`);
    expect(ledger.cash).toMatchObject([{ accountId: account.id, currency: 'EUR', balance: '100' }]);
  });
});
