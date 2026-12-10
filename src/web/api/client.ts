import type {
  ApiErrorBody,
  BackupCodesResponse,
  HealthResponse,
  LogoutResponse,
  SessionResponse,
} from '../../shared/contracts';
import type {
  ApplyMarketQuoteResult,
  Asset,
  AssetDetail,
  AssetValuation,
  CsvImportPreview,
  CsvImportResult,
  DashboardSummary,
  DividendSummary,
  FinancialAccount,
  FxRate,
  LedgerSnapshot,
  LedgerTransaction,
  MarketDataOverview,
  MarketDividendRefreshResult,
  MarketFxRefreshResult,
  MarketHistoryResult,
  MarketRefreshResult,
  NetWorthSummary,
  Portfolio,
  PortfolioDetail,
  PortfolioEvolutionPoint,
  ScreenerResult,
  Watchlist,
} from '../../shared/finance-contracts';

export type ApiResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string; code?: string };

export interface CsvImportRequest {
  csvText: string;
  delimiter?: string;
  hasHeader?: boolean;
  mapping?: Record<string, string>;
  defaultAccountId?: string;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<ApiResult<T>> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  headers.set('X-Requested-With', 'fetch');
  if (init.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }

  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers,
      credentials: 'same-origin',
    });
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'Could not reach the server. Check your connection and try again.',
    };
  }

  const text = await response.text();
  let body: unknown = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (response.ok) {
    return { ok: true, status: response.status, data: body as T };
  }

  const errorBody = body as ApiErrorBody | null;
  return {
    ok: false,
    status: response.status,
    error: errorBody?.error?.message ?? `Request failed (${response.status}).`,
    code: errorBody?.error?.code,
  };
}

export const api = {
  session: () => request<SessionResponse>('/api/auth/session'),

  loginWithTotp: (code: string) =>
    request<SessionResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  loginWithBackupCode: (backupCode: string) =>
    request<SessionResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ backupCode }),
    }),

  logout: () =>
    request<LogoutResponse>('/api/auth/logout', {
      method: 'POST',
    }),

  logoutAll: () =>
    request<LogoutResponse>('/api/auth/logout-all', {
      method: 'POST',
    }),

  generateBackupCodes: () =>
    request<BackupCodesResponse>('/api/auth/backup-codes', {
      method: 'POST',
    }),

  health: () => request<HealthResponse>('/api/health'),

  portfolios: () => request<Portfolio[]>('/api/portfolios'),

  portfolio: (portfolioId: string) =>
    request<PortfolioDetail>(`/api/portfolios/${encodeURIComponent(portfolioId)}`),

  createPortfolio: (body: { name: string; baseCurrency?: string; fiscalYearStart?: string }) =>
    request<Portfolio>('/api/portfolios', { method: 'POST', body: JSON.stringify(body) }),

  updatePortfolio: (
    portfolioId: string,
    body: {
      name?: string;
      baseCurrency?: string;
      fiscalYearStart?: string;
      isArchived?: boolean;
    },
  ) =>
    request<Portfolio>(`/api/portfolios/${encodeURIComponent(portfolioId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  createAccount: (
    portfolioId: string,
    body: {
      name: string;
      institution?: string;
      accountType?: string;
      currency?: string;
      externalRef?: string;
    },
  ) =>
    request<FinancialAccount>(`/api/portfolios/${encodeURIComponent(portfolioId)}/accounts`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateAccount: (
    portfolioId: string,
    accountId: string,
    body: {
      name?: string;
      institution?: string | null;
      accountType?: string;
      currency?: string;
      externalRef?: string | null;
      isArchived?: boolean;
    },
  ) =>
    request<FinancialAccount>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/accounts/${encodeURIComponent(
        accountId,
      )}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    ),

  assets: () => request<Asset[]>('/api/assets'),

  createAsset: (body: {
    name: string;
    assetType: string;
    ticker?: string;
    isin?: string;
    market?: string;
    country?: string;
    quoteCurrency?: string;
    sector?: string;
    industry?: string;
    isManualValuation?: boolean;
    notes?: string;
  }) => request<Asset>('/api/assets', { method: 'POST', body: JSON.stringify(body) }),

  updateAsset: (
    assetId: string,
    body: {
      name?: string;
      assetType?: string;
      ticker?: string | null;
      isin?: string | null;
      market?: string | null;
      country?: string | null;
      quoteCurrency?: string;
      sector?: string | null;
      industry?: string | null;
      isManualValuation?: boolean;
      isActive?: boolean;
      notes?: string | null;
    },
  ) =>
    request<Asset>(`/api/assets/${encodeURIComponent(assetId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  transactions: (
    portfolioId: string,
    filters: {
      assetId?: string;
      accountId?: string;
      type?: string;
      from?: string;
      to?: string;
      limit?: number;
      offset?: number;
    } = {},
  ) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') {
        params.set(key, String(value));
      }
    }
    const query = params.toString();
    return request<LedgerTransaction[]>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/transactions${query ? `?${query}` : ''}`,
    );
  },

  createTransaction: (portfolioId: string, body: Record<string, unknown>) =>
    request<LedgerTransaction>(`/api/portfolios/${encodeURIComponent(portfolioId)}/transactions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  createCorrection: (portfolioId: string, transactionId: string, body: Record<string, unknown>) =>
    request<LedgerTransaction>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/transactions/${encodeURIComponent(
        transactionId,
      )}/corrections`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  previewCsvImport: (portfolioId: string, body: CsvImportRequest) =>
    request<CsvImportPreview>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/imports/csv/preview`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  importCsv: (portfolioId: string, body: CsvImportRequest & { excludeRows?: number[] }) =>
    request<CsvImportResult>(`/api/portfolios/${encodeURIComponent(portfolioId)}/imports/csv`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  ledger: (portfolioId: string, asOf?: string) =>
    request<LedgerSnapshot>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/ledger${
        asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''
      }`,
    ),

  evolution: (portfolioId: string) =>
    request<PortfolioEvolutionPoint[]>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/evolution`,
    ),

  dividends: (portfolioId: string) =>
    request<DividendSummary>(`/api/portfolios/${encodeURIComponent(portfolioId)}/dividends`),

  netWorth: (portfolioId: string, asOf?: string) =>
    request<NetWorthSummary>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/net-worth${
        asOf ? `?asOf=${encodeURIComponent(asOf)}` : ''
      }`,
    ),

  valuations: (portfolioId: string) =>
    request<AssetValuation[]>(`/api/portfolios/${encodeURIComponent(portfolioId)}/valuations`),

  upsertValuation: (
    portfolioId: string,
    body: {
      assetId: string;
      valuationDate: string;
      valuationKind?: 'unit' | 'total';
      unitPrice?: string;
      totalValue?: string;
      currency?: string;
      fxRateToBase?: string;
      note?: string;
    },
  ) =>
    request<AssetValuation>(`/api/portfolios/${encodeURIComponent(portfolioId)}/valuations`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  fxRates: (portfolioId: string) =>
    request<FxRate[]>(`/api/portfolios/${encodeURIComponent(portfolioId)}/fx-rates`),

  upsertFxRate: (
    portfolioId: string,
    body: {
      fromCurrency: string;
      toCurrency: string;
      rate: string;
      rateDate: string;
      note?: string;
    },
  ) =>
    request<FxRate>(`/api/portfolios/${encodeURIComponent(portfolioId)}/fx-rates`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  marketData: (portfolioId: string) =>
    request<MarketDataOverview>(`/api/portfolios/${encodeURIComponent(portfolioId)}/market-data`),

  refreshMarketData: (portfolioId: string) =>
    request<MarketRefreshResult>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/market-data/refresh`,
      { method: 'POST' },
    ),

  refreshMarketFx: (portfolioId: string) =>
    request<MarketFxRefreshResult>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/market-data/fx/refresh`,
      { method: 'POST' },
    ),

  refreshMarketDividends: (portfolioId: string) =>
    request<MarketDividendRefreshResult>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/market-data/dividends/refresh`,
      { method: 'POST' },
    ),

  marketHistory: (
    portfolioId: string,
    assetId: string,
    query: { from?: string; to?: string; refresh?: boolean } = {},
  ) => {
    const params = new URLSearchParams();
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    if (query.refresh) params.set('refresh', 'true');
    const suffix = params.toString();
    return request<MarketHistoryResult>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/market-data/assets/${encodeURIComponent(
        assetId,
      )}/history${suffix ? `?${suffix}` : ''}`,
    );
  },

  applyMarketQuote: (
    portfolioId: string,
    body: { assetId: string; source?: string; allowManualOverwrite?: boolean },
  ) =>
    request<ApplyMarketQuoteResult>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/market-data/quotes/apply`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  dashboard: (portfolioId: string) =>
    request<DashboardSummary>(`/api/portfolios/${encodeURIComponent(portfolioId)}/dashboard`),

  assetDetail: (portfolioId: string, assetId: string) =>
    request<AssetDetail>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/assets/${encodeURIComponent(assetId)}`,
    ),

  screener: (
    portfolioId: string,
    filters: {
      assetType?: string;
      market?: string;
      currency?: string;
      query?: string;
      peMin?: string;
      peMax?: string;
      changePercentMin?: string;
      changePercentMax?: string;
      week52PositionMin?: string;
      week52PositionMax?: string;
    } = {},
  ) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (value !== undefined && value !== '') {
        params.set(key, value);
      }
    }
    const query = params.toString();
    return request<ScreenerResult>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/screener${query ? `?${query}` : ''}`,
    );
  },

  watchlists: (portfolioId: string) =>
    request<Watchlist[]>(`/api/portfolios/${encodeURIComponent(portfolioId)}/watchlists`),

  createWatchlist: (portfolioId: string, name: string) =>
    request<Watchlist>(`/api/portfolios/${encodeURIComponent(portfolioId)}/watchlists`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),

  updateWatchlist: (portfolioId: string, watchlistId: string, name: string) =>
    request<Watchlist>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/watchlists/${encodeURIComponent(
        watchlistId,
      )}`,
      { method: 'PATCH', body: JSON.stringify({ name }) },
    ),

  deleteWatchlist: (portfolioId: string, watchlistId: string) =>
    request<{ deleted: boolean }>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/watchlists/${encodeURIComponent(
        watchlistId,
      )}`,
      { method: 'DELETE' },
    ),

  addWatchlistItem: (portfolioId: string, watchlistId: string, assetId: string) =>
    request<Watchlist>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/watchlists/${encodeURIComponent(
        watchlistId,
      )}/items`,
      { method: 'POST', body: JSON.stringify({ assetId }) },
    ),

  removeWatchlistItem: (portfolioId: string, watchlistId: string, assetId: string) =>
    request<Watchlist>(
      `/api/portfolios/${encodeURIComponent(portfolioId)}/watchlists/${encodeURIComponent(
        watchlistId,
      )}/items/${encodeURIComponent(assetId)}`,
      { method: 'DELETE' },
    ),
};
