import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { BackupCodesResponse, SessionResponse } from '../../shared/contracts';
import {
  ASSET_TYPES,
  LEDGER_TRANSACTION_TYPES,
  type AccountType,
  type Asset,
  type AssetValuation,
  type DashboardSummary,
  type DividendSummary,
  type FinancialAccount,
  type FxRate,
  type LedgerSnapshot,
  type LedgerTransaction,
  type LedgerTransactionType,
  type NetWorthSummary,
  type Portfolio,
  type PortfolioDetail,
  type PortfolioEvolutionPoint,
} from '../../shared/finance-contracts';
import { api, type ApiResult } from '../api/client';
import { AssetDetailPanel } from '../components/AssetDetailPanel';
import { CsvImportPanel } from '../components/CsvImportPanel';
import { DashboardOverview } from '../components/DashboardOverview';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { MarketDataPanel } from '../components/MarketDataPanel';
import { PortfolioCharts } from '../components/PortfolioCharts';
import { ScreenerPanel } from '../components/ScreenerPanel';
import { WatchlistPanel } from '../components/WatchlistPanel';
import { displayMoney } from '../format';
import { getLocale } from '../locale';
import { localizeDecimal } from '../market-format';
import { useI18n } from '../i18n';

interface DashboardPageProps {
  session: SessionResponse;
  onLogout: () => Promise<void>;
  onLogoutAll: () => Promise<void>;
  onSessionExpired: () => void;
}

const CREATABLE_TYPES = LEDGER_TRANSACTION_TYPES.filter((type) => type !== 'ADJUSTMENT');

const HISTORY_PAGE_SIZE = 25;

interface HistoryFilters {
  assetId: string;
  accountId: string;
  type: string;
  from: string;
  to: string;
}

const EMPTY_HISTORY_FILTERS: HistoryFilters = {
  assetId: '',
  accountId: '',
  type: '',
  from: '',
  to: '',
};

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

function displayQuantity(value: string | null): string {
  return value === null || value === '' ? '—' : localizeDecimal(value);
}

function formatDate(value: string): string {
  const [year, month, day] = value.split('-');
  return year && month && day ? `${day}/${month}/${year}` : value;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(getLocale(), {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(date);
}

type BackupCodeState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: BackupCodesResponse }
  | { status: 'error'; message: string };

interface TransactionFormState {
  type: LedgerTransactionType;
  tradeDate: string;
  settlementDate: string;
  accountId: string;
  assetId: string;
  currency: string;
  quantity: string;
  unitPrice: string;
  grossAmount: string;
  commission: string;
  taxes: string;
  withholdingTax: string;
  fxRateToBase: string;
  fxTargetCurrency: string;
  fxRate: string;
  note: string;
}

function blankTransaction(currency = 'EUR'): TransactionFormState {
  return {
    type: 'BUY',
    tradeDate: today(),
    settlementDate: '',
    accountId: '',
    assetId: '',
    currency,
    quantity: '',
    unitPrice: '',
    grossAmount: '',
    commission: '',
    taxes: '',
    withholdingTax: '',
    fxRateToBase: '',
    fxTargetCurrency: '',
    fxRate: '',
    note: '',
  };
}

function nonEmpty(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function DashboardPage({
  session,
  onLogout,
  onLogoutAll,
  onSessionExpired,
}: DashboardPageProps) {
  const { t } = useI18n();
  const [portfolios, setPortfolios] = useState<Portfolio[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [detail, setDetail] = useState<PortfolioDetail | null>(null);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [ledger, setLedger] = useState<LedgerSnapshot | null>(null);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [valuations, setValuations] = useState<AssetValuation[]>([]);
  const [evolution, setEvolution] = useState<PortfolioEvolutionPoint[]>([]);
  const [dividends, setDividends] = useState<DividendSummary | null>(null);
  const [netWorth, setNetWorth] = useState<NetWorthSummary | null>(null);
  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [assetDetailId, setAssetDetailId] = useState<string | null>(null);
  const [fxRates, setFxRates] = useState<FxRate[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [positionScope, setPositionScope] = useState<'portfolio' | 'account'>('portfolio');
  const [correctionId, setCorrectionId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [backupCodes, setBackupCodes] = useState<BackupCodeState>({ status: 'idle' });
  const [historyFilters, setHistoryFilters] = useState<HistoryFilters>(EMPTY_HISTORY_FILTERS);
  const [historyOffset, setHistoryOffset] = useState(0);
  const [historyHasNext, setHistoryHasNext] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyReload, setHistoryReload] = useState(0);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accountEditForm, setAccountEditForm] = useState({
    name: '',
    institution: '',
    accountType: 'broker' as AccountType,
    currency: 'EUR',
  });
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [assetEditForm, setAssetEditForm] = useState({
    name: '',
    assetType: 'stock',
    isManualValuation: false,
  });

  const [portfolioForm, setPortfolioForm] = useState({ name: '', baseCurrency: 'EUR' });
  const [accountForm, setAccountForm] = useState({
    name: '',
    institution: '',
    accountType: 'broker' as AccountType,
    currency: 'EUR',
  });
  const [assetForm, setAssetForm] = useState({
    name: '',
    assetType: 'stock',
    ticker: '',
    isin: '',
    market: '',
    country: '',
    quoteCurrency: 'EUR',
    sector: '',
    isManualValuation: false,
  });
  const [txForm, setTxForm] = useState<TransactionFormState>(blankTransaction());
  const [valuationForm, setValuationForm] = useState({
    assetId: '',
    valuationDate: today(),
    valuationKind: 'unit' as 'unit' | 'total',
    unitPrice: '',
    totalValue: '',
    fxRateToBase: '',
    note: '',
  });
  const [fxForm, setFxForm] = useState({
    fromCurrency: '',
    toCurrency: '',
    rate: '',
    rateDate: today(),
    note: '',
  });

  const selectedPortfolio = portfolios.find((portfolio) => portfolio.id === selectedId) ?? null;
  const baseCurrency = selectedPortfolio?.baseCurrency ?? 'EUR';
  const activeAccounts = (detail?.accounts ?? []).filter((account) => !account.isArchived);

  const finish = useCallback(
    async <T,>(result: ApiResult<T>, success?: string): Promise<T | null> => {
      if (!result.ok) {
        if (result.status === 401) {
          onSessionExpired();
        } else {
          setError(result.error);
        }
        return null;
      }
      setError('');
      if (success) {
        setNotice(success);
      }
      return result.data;
    },
    [onSessionExpired],
  );

  const loadPortfolios = useCallback(async () => {
    const result = await api.portfolios();
    const data = await finish(result);
    if (!data) {
      setStatus('error');
      return;
    }
    setPortfolios(data);
    setSelectedId((current) => {
      if (current && data.some((portfolio) => portfolio.id === current)) {
        return current;
      }
      return data[0]?.id ?? '';
    });
    setStatus('ready');
  }, [finish]);

  const loadAssets = useCallback(async () => {
    const data = await finish(await api.assets());
    if (data) {
      setAssets(data);
    }
  }, [finish]);

  const loadPortfolioData = useCallback(
    async (portfolioId: string) => {
      setStatus('loading');
      const [
        detailResult,
        ledgerResult,
        valuationResult,
        fxResult,
        evolutionResult,
        dividendResult,
        netWorthResult,
        dashboardResult,
      ] = await Promise.all([
        api.portfolio(portfolioId),
        api.ledger(portfolioId),
        api.valuations(portfolioId),
        api.fxRates(portfolioId),
        api.evolution(portfolioId),
        api.dividends(portfolioId),
        api.netWorth(portfolioId),
        api.dashboard(portfolioId),
      ]);

      const detailData = await finish(detailResult);
      const ledgerData = await finish(ledgerResult);
      const valuationData = await finish(valuationResult);
      const fxData = await finish(fxResult);
      const evolutionData = await finish(evolutionResult);
      const dividendData = await finish(dividendResult);
      const netWorthData = await finish(netWorthResult);
      const dashboardData = await finish(dashboardResult);

      if (
        !detailData ||
        !ledgerData ||
        !valuationData ||
        !fxData ||
        !evolutionData ||
        !dividendData ||
        !netWorthData ||
        !dashboardData
      ) {
        setStatus('error');
        return;
      }

      setDetail(detailData);
      setLedger(ledgerData);
      setValuations(valuationData);
      setFxRates(fxData);
      setEvolution(evolutionData);
      setDividends(dividendData);
      setNetWorth(netWorthData);
      setDashboard(dashboardData);
      setAccountForm((current) => ({
        ...current,
        currency: current.currency === 'EUR' ? detailData.portfolio.baseCurrency : current.currency,
      }));
      setTxForm((current) => ({
        ...current,
        accountId: detailData.accounts.some((account) => account.id === current.accountId)
          ? current.accountId
          : (detailData.accounts.find((account) => !account.isArchived)?.id ?? ''),
      }));
      setStatus('ready');
    },
    [finish],
  );

  const loadHistory = useCallback(
    async (portfolioId: string, filters: HistoryFilters, offset: number) => {
      setHistoryLoading(true);
      const data = await finish(
        await api.transactions(portfolioId, {
          ...filters,
          limit: HISTORY_PAGE_SIZE + 1,
          offset,
        }),
      );
      if (data) {
        setHistoryHasNext(data.length > HISTORY_PAGE_SIZE);
        setTransactions(data.slice(0, HISTORY_PAGE_SIZE));
      }
      setHistoryLoading(false);
    },
    [finish],
  );

  const selectPortfolio = (portfolioId: string) => {
    setHistoryFilters(EMPTY_HISTORY_FILTERS);
    setHistoryOffset(0);
    setEditingAccountId(null);
    setAssetDetailId(null);
    setSelectedId(portfolioId);
  };

  const openAsset = (assetId: string) => {
    setAssetDetailId(assetId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    void loadPortfolios();
    void loadAssets();
  }, [loadPortfolios, loadAssets]);

  useEffect(() => {
    if (selectedId) {
      void loadPortfolioData(selectedId);
    } else {
      setDetail(null);
      setLedger(null);
      setTransactions([]);
      setValuations([]);
      setEvolution([]);
      setDividends(null);
      setNetWorth(null);
      setDashboard(null);
      setAssetDetailId(null);
      setFxRates([]);
      setHistoryHasNext(false);
    }
  }, [selectedId, loadPortfolioData]);

  useEffect(() => {
    if (selectedId) {
      void loadHistory(selectedId, historyFilters, historyOffset);
    }
  }, [selectedId, historyFilters, historyOffset, historyReload, loadHistory]);

  const refreshPortfolio = async (message: string) => {
    if (!selectedId) {
      return;
    }
    await loadPortfolioData(selectedId);
    setNotice(message);
  };

  const handleCreatePortfolio = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const data = await finish(
      await api.createPortfolio({
        name: portfolioForm.name,
        baseCurrency: portfolioForm.baseCurrency,
      }),
    );
    if (data) {
      setPortfolioForm({ name: '', baseCurrency: 'EUR' });
      setNotice(t('Portfolio created.'));
      await loadPortfolios();
      setSelectedId(data.id);
    }
    setBusy(false);
  };

  const handleArchive = async () => {
    if (!selectedPortfolio) {
      return;
    }
    setBusy(true);
    await finish(
      await api.updatePortfolio(selectedPortfolio.id, {
        isArchived: !selectedPortfolio.isArchived,
      }),
    );
    await loadPortfolios();
    await refreshPortfolio(
      selectedPortfolio.isArchived ? t('Portfolio restored.') : t('Portfolio archived.'),
    );
    setBusy(false);
  };

  const handleCreateAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedId) {
      return;
    }
    setBusy(true);
    const data = await finish(
      await api.createAccount(selectedId, {
        name: accountForm.name,
        institution: nonEmpty(accountForm.institution),
        accountType: accountForm.accountType,
        currency: accountForm.currency,
      }),
    );
    if (data) {
      setAccountForm((current) => ({ ...current, name: '', institution: '' }));
      await refreshPortfolio(t('Financial account created.'));
    }
    setBusy(false);
  };

  const handleEditAccountStart = (account: FinancialAccount) => {
    setEditingAccountId(account.id);
    setAccountEditForm({
      name: account.name,
      institution: account.institution ?? '',
      accountType: account.accountType,
      currency: account.currency,
    });
  };

  const handleUpdateAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedId || !editingAccountId) {
      return;
    }
    setBusy(true);
    const data = await finish(
      await api.updateAccount(selectedId, editingAccountId, {
        name: accountEditForm.name,
        institution: nonEmpty(accountEditForm.institution) ?? null,
        accountType: accountEditForm.accountType,
        currency: accountEditForm.currency,
      }),
    );
    if (data) {
      setEditingAccountId(null);
      await refreshPortfolio(t('Financial account updated.'));
    }
    setBusy(false);
  };

  const handleArchiveAccount = async (account: FinancialAccount) => {
    if (!selectedId) {
      return;
    }
    setBusy(true);
    const data = await finish(
      await api.updateAccount(selectedId, account.id, { isArchived: !account.isArchived }),
    );
    if (data) {
      setEditingAccountId((current) => (current === account.id ? null : current));
      await refreshPortfolio(
        account.isArchived ? t('Financial account restored.') : t('Financial account archived.'),
      );
    }
    setBusy(false);
  };

  const handleCreateAsset = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    const data = await finish(
      await api.createAsset({
        name: assetForm.name,
        assetType: assetForm.assetType,
        ticker: nonEmpty(assetForm.ticker),
        isin: nonEmpty(assetForm.isin),
        market: nonEmpty(assetForm.market),
        country: nonEmpty(assetForm.country),
        quoteCurrency: assetForm.quoteCurrency,
        sector: nonEmpty(assetForm.sector),
        isManualValuation: assetForm.isManualValuation,
      }),
    );
    if (data) {
      setAssetForm((current) => ({
        ...current,
        name: '',
        ticker: '',
        isin: '',
        market: '',
        country: '',
        sector: '',
      }));
      await loadAssets();
      setValuationForm((current) => ({ ...current, assetId: data.id }));
      setNotice(t('Asset created in the catalog.'));
    }
    setBusy(false);
  };

  const handleEditAssetStart = (asset: Asset) => {
    setEditingAssetId(asset.id);
    setAssetEditForm({
      name: asset.name,
      assetType: asset.assetType,
      isManualValuation: asset.isManualValuation,
    });
  };

  const handleUpdateAsset = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingAssetId) {
      return;
    }
    setBusy(true);
    const data = await finish(
      await api.updateAsset(editingAssetId, {
        name: assetEditForm.name,
        assetType: assetEditForm.assetType,
        isManualValuation: assetEditForm.isManualValuation,
      }),
      t('Asset updated.'),
    );
    if (data) {
      setEditingAssetId(null);
      await loadAssets();
      if (selectedId) {
        await loadPortfolioData(selectedId);
      }
    }
    setBusy(false);
  };

  const handleCreateTransaction = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedId) {
      return;
    }

    const payload: Record<string, unknown> = {
      type: txForm.type,
      tradeDate: txForm.tradeDate,
      accountId: txForm.accountId || detail?.accounts[0]?.id || '',
      currency: txForm.currency,
    };

    if (txForm.settlementDate.trim() !== '') {
      payload.settlementDate = txForm.settlementDate.trim();
    }
    if (txForm.fxRateToBase.trim() !== '') payload.fxRateToBase = txForm.fxRateToBase.trim();
    if (txForm.note.trim() !== '') payload.note = txForm.note.trim();

    if (txForm.type === 'BUY' || txForm.type === 'SELL') {
      payload.assetId = txForm.assetId;
      payload.quantity = txForm.quantity.trim();
      payload.unitPrice = txForm.unitPrice.trim();
      if (txForm.commission.trim() !== '') payload.commission = txForm.commission.trim();
      if (txForm.taxes.trim() !== '') payload.taxes = txForm.taxes.trim();
    } else if (txForm.type === 'DIVIDEND') {
      payload.assetId = txForm.assetId;
      payload.grossAmount = txForm.grossAmount.trim();
      if (txForm.withholdingTax.trim() !== '') {
        payload.withholdingTax = txForm.withholdingTax.trim();
      }
      if (txForm.taxes.trim() !== '') payload.taxes = txForm.taxes.trim();
    } else if (txForm.type === 'FX_CONVERSION') {
      payload.grossAmount = txForm.grossAmount.trim();
      payload.fxTargetCurrency = txForm.fxTargetCurrency.trim();
      payload.fxRate = txForm.fxRate.trim();
    } else {
      payload.grossAmount = txForm.grossAmount.trim();
    }

    setBusy(true);
    const data = await finish(
      await api.createTransaction(selectedId, payload),
      t('Transaction appended to the ledger.'),
    );
    if (data) {
      setTxForm((current) => ({
        ...blankTransaction(current.currency),
        accountId: current.accountId,
        tradeDate: current.tradeDate,
      }));
      setHistoryOffset(0);
      setHistoryReload((current) => current + 1);
      await loadPortfolioData(selectedId);
    }
    setBusy(false);
  };

  const handleCorrection = async (transactionId: string, payload: Record<string, unknown>) => {
    if (!selectedId) {
      return;
    }
    setBusy(true);
    const data = await finish(
      await api.createCorrection(selectedId, transactionId, payload),
      t('Correction recorded as an append-only adjustment.'),
    );
    if (data) {
      setCorrectionId(null);
      setHistoryOffset(0);
      setHistoryReload((current) => current + 1);
      await loadPortfolioData(selectedId);
    }
    setBusy(false);
  };

  const handleValuationEdit = (valuation: AssetValuation) => {
    setValuationForm({
      assetId: valuation.assetId,
      valuationDate: valuation.valuationDate,
      valuationKind: valuation.valuationKind,
      unitPrice: valuation.unitPrice ?? '',
      totalValue: valuation.totalValue ?? '',
      fxRateToBase: valuation.fxRateToBase === '1' ? '' : valuation.fxRateToBase,
      note: valuation.note ?? '',
    });
  };

  const handleValuation = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedId || !valuationForm.assetId) {
      return;
    }
    const asset = assets.find((entry) => entry.id === valuationForm.assetId);
    const payload: {
      assetId: string;
      valuationDate: string;
      valuationKind: 'unit' | 'total';
      unitPrice?: string;
      totalValue?: string;
      currency?: string;
      fxRateToBase?: string;
      note?: string;
    } = {
      assetId: valuationForm.assetId,
      valuationDate: valuationForm.valuationDate,
      valuationKind: valuationForm.valuationKind,
      currency: asset?.quoteCurrency ?? baseCurrency,
    };
    if (valuationForm.valuationKind === 'unit') {
      payload.unitPrice = valuationForm.unitPrice;
    } else {
      payload.totalValue = valuationForm.totalValue;
    }
    if (valuationForm.fxRateToBase.trim() !== '') {
      payload.fxRateToBase = valuationForm.fxRateToBase.trim();
    }
    if (valuationForm.note.trim() !== '') {
      payload.note = valuationForm.note.trim();
    }

    setBusy(true);
    const data = await finish(
      await api.upsertValuation(selectedId, payload),
      t('Manual valuation saved.'),
    );
    if (data) {
      setValuationForm((current) => ({
        ...current,
        unitPrice: '',
        totalValue: '',
        note: '',
      }));
      await loadPortfolioData(selectedId);
    }
    setBusy(false);
  };

  const handleFxRate = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedId) {
      return;
    }
    const data = await finish(
      await api.upsertFxRate(selectedId, {
        fromCurrency: fxForm.fromCurrency,
        toCurrency: fxForm.toCurrency,
        rate: fxForm.rate,
        rateDate: fxForm.rateDate,
        note: nonEmpty(fxForm.note),
      }),
      t('Manual FX rate saved.'),
    );
    if (data) {
      setFxForm((current) => ({ ...current, rate: '', note: '' }));
      await loadPortfolioData(selectedId);
    }
  };

  const positions = useMemo(() => {
    if (!ledger) {
      return [];
    }
    return positionScope === 'portfolio' ? ledger.positions : ledger.accountPositions;
  }, [ledger, positionScope]);

  const heldPositions = positions.filter((position) => position.quantity !== '0');

  const exposure = useMemo(() => {
    const assetById = new Map(assets.map((asset) => [asset.id, asset]));
    const byClass = new Map<string, number>();
    const byCurrency = new Map<string, number>();
    const byAccount = new Map<string, number>();
    for (const position of heldPositions) {
      const asset = assetById.get(position.assetId);
      const assetClass = asset?.assetType ?? 'other';
      byClass.set(assetClass, (byClass.get(assetClass) ?? 0) + 1);
      byCurrency.set(position.currency, (byCurrency.get(position.currency) ?? 0) + 1);
      const account = position.accountName ?? 'Consolidated';
      byAccount.set(account, (byAccount.get(account) ?? 0) + 1);
    }
    return {
      byClass: [...byClass.entries()].sort((left, right) => left[0].localeCompare(right[0])),
      byCurrency: [...byCurrency.entries()].sort((left, right) => left[0].localeCompare(right[0])),
      byAccount: [...byAccount.entries()].sort((left, right) => left[0].localeCompare(right[0])),
    };
  }, [assets, heldPositions]);

  const staleValuationCutoff = useMemo(() => {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 90);
    return cutoff.toISOString().slice(0, 10);
  }, []);

  const valuationCurrency =
    assets.find((asset) => asset.id === valuationForm.assetId)?.quoteCurrency ?? baseCurrency;
  const transactionRates = fxRates.filter(
    (rate) => rate.fromCurrency === txForm.currency && rate.toCurrency === baseCurrency,
  );
  const valuationRates = fxRates.filter(
    (rate) => rate.fromCurrency === valuationCurrency && rate.toCurrency === baseCurrency,
  );

  const needsAsset = txForm.type === 'BUY' || txForm.type === 'SELL' || txForm.type === 'DIVIDEND';
  const needsQuantity = txForm.type === 'BUY' || txForm.type === 'SELL';
  const needsGross =
    txForm.type === 'DIVIDEND' ||
    txForm.type === 'DEPOSIT' ||
    txForm.type === 'WITHDRAWAL' ||
    txForm.type === 'FEE' ||
    txForm.type === 'TAX' ||
    txForm.type === 'FX_CONVERSION';
  const accounts = detail?.accounts ?? [];
  const archived = selectedPortfolio?.isArchived ?? false;

  const handleAssetSelection = (assetId: string) => {
    const asset = assets.find((entry) => entry.id === assetId);
    setTxForm((current) => ({
      ...current,
      assetId,
      currency: asset?.quoteCurrency ?? current.currency,
    }));
  };

  const generateBackupCodes = useCallback(async () => {
    setBackupCodes({ status: 'loading' });
    const result = await api.generateBackupCodes();

    if (result.status === 401) {
      onSessionExpired();
      return;
    }

    if (result.ok) {
      setBackupCodes({ status: 'ready', data: result.data });
      return;
    }

    setBackupCodes({ status: 'error', message: result.error });
  }, [onSessionExpired]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-mark small-mark" aria-hidden="true">
            {t('PCC')}
          </span>
          <div>
            <p className="topbar-title">{t('Portfolio Control Center')}</p>
            <p className="muted tiny">{t('Ledger, FIFO and multi-currency cash')}</p>
          </div>
        </div>
        <div className="topbar-actions">
          <LanguageSwitcher />
          <label className="portfolio-select">
            <span className="muted tiny">{t('Portfolio')}</span>
            <select value={selectedId} onChange={(event) => selectPortfolio(event.target.value)}>
              <option value="">{t('Select…')}</option>
              {portfolios.map((portfolio) => (
                <option key={portfolio.id} value={portfolio.id}>
                  {portfolio.name}
                  {portfolio.isArchived ? t('(archived)') : ''}
                </option>
              ))}
            </select>
          </label>
          <span className="user-chip" title={session.user.email}>
            {session.user.displayName ?? session.user.email}
          </span>
          <button type="button" className="button ghost" onClick={() => void onLogoutAll()}>
            {t('Sign out everywhere')}
          </button>
          <button type="button" className="button ghost" onClick={() => void onLogout()}>
            {t('Sign out')}
          </button>
        </div>
      </header>

      <main className="content">
        <section className="hero">
          <div>
            <p className="eyebrow">{t('Phase 5 · Application features')}</p>
            <h1>{selectedPortfolio?.name ?? t('Your portfolios')}</h1>
            <p className="muted hero-copy">
              {t(
                'Append-only transactions, account-scoped FIFO, derived cash and multi-currency net worth. Market data is optional and only shown when cached; no price or performance is invented.',
              )}
            </p>
          </div>
          <div className="hero-pills">
            <span className="status-pill">
              {t('Base')} {baseCurrency}
            </span>
            <span className={`status-pill ${archived ? '' : 'ok'}`}>
              {archived ? t('Archived') : status === 'ready' ? t('Ledger loaded') : t('Loading')}
            </span>
          </div>
        </section>

        {error ? (
          <p className="form-error" role="alert">
            {t(error)}
          </p>
        ) : null}
        {notice ? (
          <p className="form-notice" role="status">
            {notice}
          </p>
        ) : null}

        {status === 'error' ? (
          <section className="card">
            <h2>{t('Data could not be loaded')}</h2>
            <button type="button" className="button primary" onClick={() => void loadPortfolios()}>
              {t('Try again')}
            </button>
          </section>
        ) : null}

        {assetDetailId && selectedId ? (
          <AssetDetailPanel
            key={`${selectedId}:${assetDetailId}`}
            portfolioId={selectedId}
            assetId={assetDetailId}
            onClose={() => setAssetDetailId(null)}
          />
        ) : null}

        {dashboard && selectedId ? (
          <DashboardOverview summary={dashboard} onOpenAsset={openAsset} />
        ) : null}

        <div className="grid">
          <section className="card" aria-labelledby="portfolio-title">
            <p className="eyebrow">{t('Scope')}</p>
            <h2 id="portfolio-title">{t('Portfolios')}</h2>
            <ul className="compact-list">
              {portfolios.map((portfolio) => (
                <li key={portfolio.id}>
                  <button
                    type="button"
                    className={`list-link ${portfolio.id === selectedId ? 'active' : ''}`}
                    onClick={() => selectPortfolio(portfolio.id)}
                  >
                    <span>{portfolio.name}</span>
                    <span className="muted tiny">
                      {portfolio.baseCurrency}
                      {portfolio.isArchived ? t('· archived') : ''}
                    </span>
                  </button>
                </li>
              ))}
              {portfolios.length === 0 ? (
                <li className="muted small">{t('No portfolios yet.')}</li>
              ) : null}
            </ul>

            <form className="stack-form" onSubmit={(event) => void handleCreatePortfolio(event)}>
              <label>
                {t('New portfolio')}
                <input
                  value={portfolioForm.name}
                  onChange={(event) =>
                    setPortfolioForm((current) => ({ ...current, name: event.target.value }))
                  }
                  placeholder={t('Core holdings')}
                  required
                />
              </label>
              <label>
                {t('Base currency')}
                <input
                  value={portfolioForm.baseCurrency}
                  maxLength={3}
                  onChange={(event) =>
                    setPortfolioForm((current) => ({
                      ...current,
                      baseCurrency: event.target.value.toUpperCase(),
                    }))
                  }
                />
              </label>
              <button type="submit" className="button secondary" disabled={busy}>
                {t('Create portfolio')}
              </button>
            </form>

            {selectedPortfolio ? (
              <>
                <p className="muted small">
                  {t('Base currency:')} <strong>{selectedPortfolio.baseCurrency}</strong>.{' '}
                  {transactions.length > 0 || valuations.length > 0
                    ? t(
                        'It is locked because transactions or valuations already exist; historical rows keep the base currency they were recorded with.',
                      )
                    : t('It can still be changed while the ledger is empty.')}
                </p>
                <button
                  type="button"
                  className="link-button left-link"
                  onClick={() => void handleArchive()}
                  disabled={busy}
                >
                  {selectedPortfolio.isArchived ? t('Restore portfolio') : t('Archive portfolio')}
                </button>
              </>
            ) : null}
          </section>

          <section className="card" aria-labelledby="accounts-title">
            <p className="eyebrow">{t('Custody')}</p>
            <h2 id="accounts-title">{t('Financial accounts')}</h2>
            <p className="muted small">
              {t(
                'Cash is derived per account and currency. Accounts can represent brokers, banks, pension providers or cash wallets.',
              )}
            </p>
            <ul className="compact-list">
              {accounts.map((account) => (
                <li key={account.id} className="static-row account-row">
                  <div>
                    <span>{account.name}</span>
                    {account.isArchived ? (
                      <span className="type-badge archived-badge">{t('archived')}</span>
                    ) : null}
                    <span className="muted tiny account-meta">
                      {account.accountType} · {account.currency}
                      {account.institution ? ` · ${account.institution}` : ''}
                    </span>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="button ghost tiny-button"
                      onClick={() =>
                        editingAccountId === account.id
                          ? setEditingAccountId(null)
                          : handleEditAccountStart(account)
                      }
                      disabled={busy}
                    >
                      {editingAccountId === account.id ? t('Close') : t('Edit')}
                    </button>
                    <button
                      type="button"
                      className="button ghost tiny-button"
                      onClick={() => void handleArchiveAccount(account)}
                      disabled={busy}
                    >
                      {account.isArchived ? t('Restore') : t('Archive')}
                    </button>
                  </div>
                  {editingAccountId === account.id ? (
                    <form
                      className="stack-form account-edit-form"
                      onSubmit={(event) => void handleUpdateAccount(event)}
                    >
                      <label>
                        {t('Account name')}
                        <input
                          value={accountEditForm.name}
                          onChange={(event) =>
                            setAccountEditForm((current) => ({
                              ...current,
                              name: event.target.value,
                            }))
                          }
                          required
                        />
                      </label>
                      <div className="field-row">
                        <label>
                          {t('Type')}
                          <select
                            value={accountEditForm.accountType}
                            onChange={(event) =>
                              setAccountEditForm((current) => ({
                                ...current,
                                accountType: event.target.value as AccountType,
                              }))
                            }
                          >
                            {['broker', 'bank', 'cash', 'pension', 'other'].map((type) => (
                              <option key={type} value={type}>
                                {type}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {t('Currency')}
                          <input
                            value={accountEditForm.currency}
                            maxLength={3}
                            onChange={(event) =>
                              setAccountEditForm((current) => ({
                                ...current,
                                currency: event.target.value.toUpperCase(),
                              }))
                            }
                          />
                        </label>
                      </div>
                      <label>
                        {t('Institution (optional)')}
                        <input
                          value={accountEditForm.institution}
                          onChange={(event) =>
                            setAccountEditForm((current) => ({
                              ...current,
                              institution: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <div className="row-actions">
                        <button type="submit" className="button secondary" disabled={busy}>
                          {t('Save account')}
                        </button>
                        <button
                          type="button"
                          className="button ghost"
                          onClick={() => setEditingAccountId(null)}
                        >
                          {t('Cancel')}
                        </button>
                      </div>
                    </form>
                  ) : null}
                </li>
              ))}
              {accounts.length === 0 ? (
                <li className="muted small">{t('No accounts yet.')}</li>
              ) : null}
            </ul>

            <form className="stack-form" onSubmit={(event) => void handleCreateAccount(event)}>
              <label>
                {t('Account name')}
                <input
                  value={accountForm.name}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, name: event.target.value }))
                  }
                  placeholder={t('DEGIRO')}
                  required
                  disabled={!selectedId}
                />
              </label>
              <div className="field-row">
                <label>
                  {t('Type')}
                  <select
                    value={accountForm.accountType}
                    onChange={(event) =>
                      setAccountForm((current) => ({
                        ...current,
                        accountType: event.target.value as AccountType,
                      }))
                    }
                  >
                    {['broker', 'bank', 'cash', 'pension', 'other'].map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('Currency')}
                  <input
                    value={accountForm.currency}
                    maxLength={3}
                    onChange={(event) =>
                      setAccountForm((current) => ({
                        ...current,
                        currency: event.target.value.toUpperCase(),
                      }))
                    }
                  />
                </label>
              </div>
              <label>
                {t('Institution (optional)')}
                <input
                  value={accountForm.institution}
                  onChange={(event) =>
                    setAccountForm((current) => ({ ...current, institution: event.target.value }))
                  }
                />
              </label>
              <button type="submit" className="button secondary" disabled={busy || !selectedId}>
                {t('Add account')}
              </button>
            </form>
          </section>

          <section className="card" aria-labelledby="assets-title">
            <p className="eyebrow">{t('Catalog')}</p>
            <h2 id="assets-title">{t('Assets')}</h2>
            <p className="muted small">
              {t(
                'ISIN is unique when supplied. The catalog is global and extensible to pensions, deposits, physical gold and other wealth assets. Edit an asset here; record its value below as a total or unit valuation without creating a transaction.',
              )}
            </p>
            <ul className="compact-list scroll-list">
              {assets.map((asset) => (
                <li key={asset.id} className="static-row account-row">
                  <div>
                    <span>{asset.name}</span>
                    <span className="muted tiny account-meta">
                      {asset.assetType} · {asset.quoteCurrency}
                      {asset.isin ? ` · ${asset.isin}` : ''}
                      {asset.isManualValuation ? t('· manual valuation') : ''}
                    </span>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="button ghost tiny-button"
                      onClick={() =>
                        editingAssetId === asset.id
                          ? setEditingAssetId(null)
                          : handleEditAssetStart(asset)
                      }
                      disabled={busy}
                    >
                      {editingAssetId === asset.id ? t('Close') : t('Edit')}
                    </button>
                  </div>
                  {editingAssetId === asset.id ? (
                    <form
                      className="stack-form account-edit-form"
                      onSubmit={(event) => void handleUpdateAsset(event)}
                    >
                      <label>
                        {t('Asset name')}
                        <input
                          value={assetEditForm.name}
                          onChange={(event) =>
                            setAssetEditForm((current) => ({
                              ...current,
                              name: event.target.value,
                            }))
                          }
                          required
                        />
                      </label>
                      <label>
                        {t('Type')}
                        <select
                          value={assetEditForm.assetType}
                          onChange={(event) =>
                            setAssetEditForm((current) => ({
                              ...current,
                              assetType: event.target.value,
                            }))
                          }
                        >
                          {ASSET_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={assetEditForm.isManualValuation}
                          onChange={(event) =>
                            setAssetEditForm((current) => ({
                              ...current,
                              isManualValuation: event.target.checked,
                            }))
                          }
                        />
                        {t('Valued manually (no market price expected)')}
                      </label>
                      <div className="row-actions">
                        <button type="submit" className="button secondary" disabled={busy}>
                          {t('Save asset')}
                        </button>
                        <button
                          type="button"
                          className="button ghost"
                          onClick={() => setEditingAssetId(null)}
                        >
                          {t('Cancel')}
                        </button>
                      </div>
                    </form>
                  ) : null}
                </li>
              ))}
              {assets.length === 0 ? <li className="muted small">{t('No assets yet.')}</li> : null}
            </ul>

            <form className="stack-form" onSubmit={(event) => void handleCreateAsset(event)}>
              <label>
                {t('Asset name')}
                <input
                  value={assetForm.name}
                  onChange={(event) =>
                    setAssetForm((current) => ({ ...current, name: event.target.value }))
                  }
                  placeholder={t('iShares Core MSCI World')}
                  required
                />
              </label>
              <div className="field-row">
                <label>
                  {t('Type')}
                  <select
                    value={assetForm.assetType}
                    onChange={(event) =>
                      setAssetForm((current) => ({ ...current, assetType: event.target.value }))
                    }
                  >
                    {ASSET_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t('Quote currency')}
                  <input
                    value={assetForm.quoteCurrency}
                    maxLength={3}
                    onChange={(event) =>
                      setAssetForm((current) => ({
                        ...current,
                        quoteCurrency: event.target.value.toUpperCase(),
                      }))
                    }
                  />
                </label>
              </div>
              <div className="field-row">
                <label>
                  {t('Ticker')}
                  <input
                    value={assetForm.ticker}
                    onChange={(event) =>
                      setAssetForm((current) => ({ ...current, ticker: event.target.value }))
                    }
                  />
                </label>
                <label>
                  {t('ISIN')}
                  <input
                    value={assetForm.isin}
                    onChange={(event) =>
                      setAssetForm((current) => ({ ...current, isin: event.target.value }))
                    }
                  />
                </label>
              </div>
              <div className="field-row">
                <label>
                  {t('Market')}
                  <input
                    value={assetForm.market}
                    onChange={(event) =>
                      setAssetForm((current) => ({ ...current, market: event.target.value }))
                    }
                  />
                </label>
                <label>
                  {t('Country')}
                  <input
                    value={assetForm.country}
                    maxLength={2}
                    onChange={(event) =>
                      setAssetForm((current) => ({
                        ...current,
                        country: event.target.value.toUpperCase(),
                      }))
                    }
                  />
                </label>
              </div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={assetForm.isManualValuation}
                  onChange={(event) =>
                    setAssetForm((current) => ({
                      ...current,
                      isManualValuation: event.target.checked,
                    }))
                  }
                />
                {t('Valued manually (no market price expected)')}
              </label>
              <button type="submit" className="button secondary" disabled={busy}>
                {t('Add asset')}
              </button>
            </form>
          </section>

          <section className="card" aria-labelledby="valuation-title">
            <p className="eyebrow">{t('Valuation')}</p>
            <h2 id="valuation-title">{t('Manual valuations')}</h2>
            <p className="muted small">
              {t(
                'A valuation is a user assertion, not an observed market price. Unrealized results stay empty until one exists for the asset.',
              )}
            </p>
            <ul className="compact-list scroll-list">
              {valuations.slice(0, 8).map((valuation) => (
                <li key={valuation.id} className="static-row account-row">
                  <div>
                    <span>
                      {valuation.assetName ?? valuation.assetId} ·{' '}
                      {valuation.valuationKind === 'total'
                        ? displayMoney(valuation.totalValue, valuation.currency)
                        : displayMoney(valuation.unitPrice, valuation.currency)}
                    </span>
                    <span className="muted tiny account-meta">
                      {valuation.valuationKind === 'total' ? t('total') : t('unit')} ·{' '}
                      {formatDate(valuation.valuationDate)}
                      {valuation.valuationDate < staleValuationCutoff ? t('· outdated') : ''}
                    </span>
                  </div>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="button ghost tiny-button"
                      onClick={() => handleValuationEdit(valuation)}
                      disabled={busy}
                    >
                      {t('Edit')}
                    </button>
                  </div>
                </li>
              ))}
              {valuations.length === 0 ? (
                <li className="muted small">{t('No valuations recorded.')}</li>
              ) : null}
            </ul>

            <form className="stack-form" onSubmit={(event) => void handleValuation(event)}>
              <label>
                {t('Asset')}
                <select
                  value={valuationForm.assetId}
                  onChange={(event) =>
                    setValuationForm((current) => ({ ...current, assetId: event.target.value }))
                  }
                  required
                  disabled={!selectedId}
                >
                  <option value="">{t('Select an asset…')}</option>
                  {assets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.name} ({asset.quoteCurrency})
                    </option>
                  ))}
                </select>
              </label>
              <div className="field-row">
                <label>
                  {t('Date')}
                  <input
                    type="date"
                    value={valuationForm.valuationDate}
                    onChange={(event) =>
                      setValuationForm((current) => ({
                        ...current,
                        valuationDate: event.target.value,
                      }))
                    }
                    required
                  />
                </label>
                <label>
                  {t('Kind')}
                  <select
                    value={valuationForm.valuationKind}
                    onChange={(event) =>
                      setValuationForm((current) => ({
                        ...current,
                        valuationKind: event.target.value === 'total' ? 'total' : 'unit',
                      }))
                    }
                  >
                    <option value="unit">{t('Unit price')}</option>
                    <option value="total">{t('Total value')}</option>
                  </select>
                </label>
              </div>
              {valuationForm.valuationKind === 'unit' ? (
                <label>
                  {t('Unit price')}
                  <input
                    inputMode="decimal"
                    value={valuationForm.unitPrice}
                    onChange={(event) =>
                      setValuationForm((current) => ({
                        ...current,
                        unitPrice: event.target.value,
                      }))
                    }
                    required
                  />
                </label>
              ) : (
                <label>
                  {t('Total value')}
                  <input
                    inputMode="decimal"
                    value={valuationForm.totalValue}
                    onChange={(event) =>
                      setValuationForm((current) => ({
                        ...current,
                        totalValue: event.target.value,
                      }))
                    }
                    required
                  />
                </label>
              )}
              <label>
                {t('FX rate to')} {baseCurrency} {t('(only when the asset is not in')}{' '}
                {baseCurrency})
                <input
                  inputMode="decimal"
                  value={valuationForm.fxRateToBase}
                  onChange={(event) =>
                    setValuationForm((current) => ({
                      ...current,
                      fxRateToBase: event.target.value,
                    }))
                  }
                />
              </label>
              {valuationRates.length > 0 ? (
                <label>
                  {t('Use a saved FX rate')}
                  <select
                    value=""
                    onChange={(event) => {
                      const rate = valuationRates.find((entry) => entry.id === event.target.value);
                      if (rate) {
                        setValuationForm((current) => ({
                          ...current,
                          fxRateToBase: rate.rate,
                        }));
                      }
                    }}
                  >
                    <option value="">{t('Select a saved rate.')}</option>
                    {valuationRates.map((rate) => (
                      <option key={rate.id} value={rate.id}>
                        {rate.fromCurrency}/{rate.toCurrency} {rate.rate} (
                        {formatDate(rate.rateDate)})
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label>
                {t('Note')}
                <input
                  value={valuationForm.note}
                  onChange={(event) =>
                    setValuationForm((current) => ({ ...current, note: event.target.value }))
                  }
                />
              </label>
              <button
                type="submit"
                className="button secondary"
                disabled={busy || !selectedId || !valuationForm.assetId}
              >
                {t('Save valuation')}
              </button>
            </form>
          </section>
        </div>

        <MarketDataPanel
          key={selectedId}
          portfolioId={selectedId}
          disabled={!selectedId || archived}
          onApplied={async () => {
            if (selectedId) {
              await loadPortfolioData(selectedId);
            }
          }}
        />

        {netWorth ? (
          <section className="card card-wide section-gap" aria-labelledby="net-worth-title">
            <div className="card-heading">
              <div>
                <p className="eyebrow">{t('Derived projection')}</p>
                <h2 id="net-worth-title">{t('Global net worth')}</h2>
              </div>
              <span className="status-pill">
                {t('As of')} {formatDate(netWorth.asOf)}
              </span>
            </div>
            <p className="muted small">
              {t(
                'Listed positions, ledger cash and manually valued assets in one view. A position or balance is counted once; assets without a valuation are listed but never valued at zero. Conversions use the FX rate stored with each record.',
              )}
            </p>

            <div className="summary-grid">
              <div>
                <p className="muted tiny">{t('Total net worth')}</p>
                <p className="stat-value">
                  {displayMoney(netWorth.totalBaseValue, netWorth.baseCurrency)}
                </p>
                <p className="muted tiny">
                  {netWorth.pricedCount} {t('valued ·')} {netWorth.unpricedCount} {t('unpriced')}
                </p>
              </div>
              {netWorth.byCategory.map((group) => (
                <div key={group.key}>
                  <p className="muted tiny">{group.label}</p>
                  <p className="stat-value">
                    {displayMoney(group.baseValue, netWorth.baseCurrency)}
                  </p>
                  <p className="muted tiny">
                    {group.pricedCount} {t('valued ·')} {group.unpricedCount} {t('unpriced')}
                  </p>
                </div>
              ))}
            </div>

            {netWorth.warnings.length > 0 ? (
              <ul className="warning-list">
                {netWorth.warnings.map((warning) => (
                  <li key={warning}>{t(warning)}</li>
                ))}
              </ul>
            ) : null}

            <div className="summary-grid section-gap">
              <div>
                <h3>{t('By asset type')}</h3>
                <ul className="compact-list">
                  {netWorth.byAssetType.map((group) => (
                    <li key={group.key} className="static-row">
                      <span>{group.label}</span>
                      <span className="muted tiny">
                        {displayMoney(group.baseValue, netWorth.baseCurrency)}
                        {group.unpricedCount > 0
                          ? ` ${t('· {count} unpriced', { count: group.unpricedCount })}`
                          : ''}
                      </span>
                    </li>
                  ))}
                  {netWorth.byAssetType.length === 0 ? (
                    <li className="muted small">{t('Nothing recorded yet.')}</li>
                  ) : null}
                </ul>
              </div>
              <div>
                <h3>{t('By account / institution')}</h3>
                <ul className="compact-list">
                  {netWorth.byAccount.map((group) => (
                    <li key={group.key} className="static-row">
                      <span>{group.label}</span>
                      <span className="muted tiny">
                        {displayMoney(group.baseValue, netWorth.baseCurrency)}
                        {group.unpricedCount > 0
                          ? ` ${t('· {count} unpriced', { count: group.unpricedCount })}`
                          : ''}
                      </span>
                    </li>
                  ))}
                  {netWorth.byAccount.length === 0 ? (
                    <li className="muted small">{t('Nothing recorded yet.')}</li>
                  ) : null}
                </ul>
              </div>
              <div>
                <h3>{t('By currency')}</h3>
                <ul className="compact-list">
                  {netWorth.byCurrency.map((group) => (
                    <li key={group.key} className="static-row">
                      <span>{group.key}</span>
                      <span className="muted tiny">
                        {displayMoney(group.baseValue, netWorth.baseCurrency)}
                        {group.unpricedCount > 0
                          ? ` ${t('· {count} unpriced', { count: group.unpricedCount })}`
                          : ''}
                      </span>
                    </li>
                  ))}
                  {netWorth.byCurrency.length === 0 ? (
                    <li className="muted small">{t('Nothing recorded yet.')}</li>
                  ) : null}
                </ul>
              </div>
            </div>

            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('Asset / source')}</th>
                    <th>{t('Category')}</th>
                    <th>{t('Account')}</th>
                    <th className="numeric">{t('Value')}</th>
                    <th className="numeric">
                      {t('Value (')}
                      {netWorth.baseCurrency})
                    </th>
                    <th>{t('Valuation')}</th>
                  </tr>
                </thead>
                <tbody>
                  {netWorth.components.map((component) => (
                    <tr key={component.id}>
                      <td>
                        {component.assetName ?? t('Cash balance')}
                        {component.quantity ? (
                          <span className="muted tiny">
                            <br />
                            {displayQuantity(component.quantity)} {t('units')}
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {component.category === 'listed_investment'
                          ? t('Listed investment')
                          : component.category === 'cash_and_bank'
                            ? t('Cash & bank')
                            : t('Manually valued')}
                      </td>
                      <td>
                        {component.accountName ?? t('External / consolidated')}
                        {component.institution ? (
                          <span className="muted tiny">
                            <br />
                            {component.institution}
                          </span>
                        ) : null}
                      </td>
                      <td className="numeric">
                        {component.priced
                          ? displayMoney(component.value, component.currency)
                          : t('No valuation')}
                      </td>
                      <td className="numeric">
                        {component.priced
                          ? displayMoney(component.baseValue, netWorth.baseCurrency)
                          : '—'}
                      </td>
                      <td>
                        {component.priced
                          ? `${t(component.valuationKind ?? 'derived')}${
                              component.valuationDate
                                ? ` · ${formatDate(component.valuationDate)}`
                                : ''
                            }${component.stale ? ` ${t('· outdated')}` : ''}`
                          : (component.note ?? t('Unpriced'))}
                      </td>
                    </tr>
                  ))}
                  {netWorth.components.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="muted small">
                        {t('No positions, cash balances or manually valued assets recorded yet.')}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {netWorth ? (
          <PortfolioCharts
            netWorth={netWorth}
            evolution={evolution}
            baseCurrency={netWorth.baseCurrency}
          />
        ) : null}

        {selectedId ? (
          <WatchlistPanel
            key={`watchlists:${selectedId}`}
            portfolioId={selectedId}
            assets={assets}
            disabled={archived}
            onOpenAsset={openAsset}
          />
        ) : null}

        {selectedId ? (
          <ScreenerPanel
            key={`screener:${selectedId}`}
            portfolioId={selectedId}
            onOpenAsset={openAsset}
          />
        ) : null}

        <section className="card card-wide section-gap" aria-labelledby="fx-title">
          <div className="card-heading">
            <div>
              <p className="eyebrow">{t('Manual input')}</p>
              <h2 id="fx-title">{t('FX rates')}</h2>
            </div>
          </div>
          <p className="muted small">
            {t(
              'Reusable manual rates for future entries. Saving a new rate never rewrites the FX rate already stored on a transaction or valuation.',
            )}
          </p>
          <ul className="compact-list scroll-list">
            {fxRates.slice(0, 8).map((rate) => (
              <li key={rate.id} className="static-row">
                <span>
                  {rate.fromCurrency}/{rate.toCurrency} · {rate.rate}
                </span>
                <span className="muted tiny">{formatDate(rate.rateDate)}</span>
              </li>
            ))}
            {fxRates.length === 0 ? (
              <li className="muted small">{t('No FX rates recorded.')}</li>
            ) : null}
          </ul>
          <form className="stack-form" onSubmit={(event) => void handleFxRate(event)}>
            <div className="field-row">
              <label>
                {t('From')}
                <input
                  value={fxForm.fromCurrency}
                  maxLength={3}
                  onChange={(event) =>
                    setFxForm((current) => ({
                      ...current,
                      fromCurrency: event.target.value.toUpperCase(),
                    }))
                  }
                  required
                />
              </label>
              <label>
                {t('To')}
                <input
                  value={fxForm.toCurrency}
                  maxLength={3}
                  onChange={(event) =>
                    setFxForm((current) => ({
                      ...current,
                      toCurrency: event.target.value.toUpperCase(),
                    }))
                  }
                  required
                />
              </label>
              <label>
                {t('Rate')}
                <input
                  inputMode="decimal"
                  value={fxForm.rate}
                  onChange={(event) =>
                    setFxForm((current) => ({ ...current, rate: event.target.value }))
                  }
                  required
                />
              </label>
            </div>
            <div className="field-row">
              <label>
                {t('Date')}
                <input
                  type="date"
                  value={fxForm.rateDate}
                  onChange={(event) =>
                    setFxForm((current) => ({ ...current, rateDate: event.target.value }))
                  }
                  required
                />
              </label>
              <label>
                {t('Note')}
                <input
                  value={fxForm.note}
                  onChange={(event) =>
                    setFxForm((current) => ({ ...current, note: event.target.value }))
                  }
                />
              </label>
            </div>
            <button type="submit" className="button secondary" disabled={busy || !selectedId}>
              {t('Save FX rate')}
            </button>
          </form>
        </section>

        <section className="card card-wide section-gap" aria-labelledby="evolution-title">
          <div className="card-heading">
            <div>
              <p className="eyebrow">{t('Derived projection')}</p>
              <h2 id="evolution-title">{t('Valuation evolution')}</h2>
            </div>
          </div>
          <p className="muted small">
            {t(
              'Computed at valuation dates from the append-only ledger. Unpriced positions are counted but never assigned an invented market value.',
            )}
          </p>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('Date')}</th>
                  <th className="numeric">{t('Positions')}</th>
                  <th className="numeric">{t('Cash')}</th>
                  <th className="numeric">
                    {t('Total (')}
                    {baseCurrency})
                  </th>
                  <th className="numeric">{t('Priced / unpriced')}</th>
                </tr>
              </thead>
              <tbody>
                {evolution.map((point) => (
                  <tr key={point.date}>
                    <td>{formatDate(point.date)}</td>
                    <td className="numeric">
                      {displayMoney(point.positionsBaseValue, baseCurrency)}
                    </td>
                    <td className="numeric">{displayMoney(point.cashBaseValue, baseCurrency)}</td>
                    <td className="numeric">{displayMoney(point.totalBaseValue, baseCurrency)}</td>
                    <td className="numeric">
                      {point.pricedPositions} / {point.unpricedPositions}
                    </td>
                  </tr>
                ))}
                {evolution.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="muted small">
                      {t('No valuation dates yet.')}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card card-wide section-gap" aria-labelledby="exposure-title">
          <div className="card-heading">
            <div>
              <p className="eyebrow">{t('Derived projection')}</p>
              <h2 id="exposure-title">{t('Exposure breakdown')}</h2>
            </div>
          </div>
          <p className="muted small">
            {t(
              'Counts of held positions by asset class, currency and account. No monetary total is mixed across currencies.',
            )}
          </p>
          <div className="summary-grid">
            <div>
              <p className="muted tiny">{t('By asset class')}</p>
              <ul className="compact-list">
                {exposure.byClass.map(([label, count]) => (
                  <li key={label} className="static-row">
                    <span>{label}</span>
                    <span className="muted tiny">{count}</span>
                  </li>
                ))}
                {exposure.byClass.length === 0 ? (
                  <li className="muted small">{t('No positions.')}</li>
                ) : null}
              </ul>
            </div>
            <div>
              <p className="muted tiny">{t('By currency')}</p>
              <ul className="compact-list">
                {exposure.byCurrency.map(([label, count]) => (
                  <li key={label} className="static-row">
                    <span>{label}</span>
                    <span className="muted tiny">{count}</span>
                  </li>
                ))}
                {exposure.byCurrency.length === 0 ? (
                  <li className="muted small">{t('No positions.')}</li>
                ) : null}
              </ul>
            </div>
            <div>
              <p className="muted tiny">{t('By account')}</p>
              <ul className="compact-list">
                {exposure.byAccount.map(([label, count]) => (
                  <li key={label} className="static-row">
                    <span>{label}</span>
                    <span className="muted tiny">{count}</span>
                  </li>
                ))}
                {exposure.byAccount.length === 0 ? (
                  <li className="muted small">{t('No positions.')}</li>
                ) : null}
              </ul>
            </div>
          </div>
        </section>

        {dividends ? (
          <section className="card card-wide section-gap" aria-labelledby="dividend-title">
            <div className="card-heading">
              <div>
                <p className="eyebrow">{t('Derived from the ledger')}</p>
                <h2 id="dividend-title">{t('Dividend income')}</h2>
              </div>
              <span className="status-pill">{t('Cash basis')}</span>
            </div>
            <p className="muted small">
              {t(
                'Dividends are recognised when received. Gross and withholding come from the recorded components; net follows the actual cash effect, including append-only corrections. There are no forecasts, accruals or invented exchange rates.',
              )}
            </p>

            <div className="summary-grid">
              <div>
                <p className="muted tiny">{t('Gross dividends')}</p>
                <p className="stat-value">
                  {displayMoney(dividends.totals.grossAmount, dividends.baseCurrency)}
                </p>
                <p className="muted tiny">
                  {dividends.totals.count} {t('dividend')}
                  {dividends.totals.count === 1 ? '' : t('s')}
                </p>
              </div>
              <div>
                <p className="muted tiny">{t('Withholding, taxes & fees')}</p>
                <p className="stat-value">
                  {displayMoney(dividends.totals.deductions, dividends.baseCurrency)}
                </p>
                <p className="muted tiny">
                  {t('Withholding')}{' '}
                  {displayMoney(dividends.totals.withholdingTax, dividends.baseCurrency)}{' '}
                  {t('· taxes')} {displayMoney(dividends.totals.taxes, dividends.baseCurrency)}
                </p>
              </div>
              <div>
                <p className="muted tiny">{t('Net dividends received')}</p>
                <p className="stat-value">
                  {displayMoney(dividends.totals.netAmount, dividends.baseCurrency)}
                </p>
                <p className="muted tiny">
                  {dividends.totals.correctedCount > 0
                    ? `${dividends.totals.correctedCount} corrected · ${displayMoney(
                        dividends.totals.correctionAmount,
                        dividends.baseCurrency,
                      )} net delta`
                    : t('No corrections recorded')}
                </p>
              </div>
            </div>

            <div className="summary-grid">
              <div>
                <p className="muted tiny">{t('By year')}</p>
                <ul className="compact-list">
                  {dividends.byYear.map((group) => (
                    <li key={group.key} className="static-row">
                      <span>{group.label}</span>
                      <span className="muted tiny">
                        {t('net')} {displayMoney(group.totals.netAmount, dividends.baseCurrency)}
                      </span>
                    </li>
                  ))}
                  {dividends.byYear.length === 0 ? (
                    <li className="muted small">{t('No dividends recorded.')}</li>
                  ) : null}
                </ul>
              </div>
              <div>
                <p className="muted tiny">{t('By asset')}</p>
                <ul className="compact-list">
                  {dividends.byAsset.map((group) => (
                    <li key={group.key} className="static-row">
                      <span>{group.label}</span>
                      <span className="muted tiny">
                        {t('net')} {displayMoney(group.totals.netAmount, dividends.baseCurrency)}
                      </span>
                    </li>
                  ))}
                  {dividends.byAsset.length === 0 ? (
                    <li className="muted small">{t('No dividends recorded.')}</li>
                  ) : null}
                </ul>
              </div>
              <div>
                <p className="muted tiny">{t('By account')}</p>
                <ul className="compact-list">
                  {dividends.byAccount.map((group) => (
                    <li key={group.key} className="static-row">
                      <span>{group.label}</span>
                      <span className="muted tiny">
                        {t('net')} {displayMoney(group.totals.netAmount, dividends.baseCurrency)}
                      </span>
                    </li>
                  ))}
                  {dividends.byAccount.length === 0 ? (
                    <li className="muted small">{t('No dividends recorded.')}</li>
                  ) : null}
                </ul>
              </div>
            </div>

            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('Payment date')}</th>
                    <th>{t('Asset')}</th>
                    <th>{t('Account')}</th>
                    <th className="numeric">{t('Gross')}</th>
                    <th className="numeric">{t('Withholding')}</th>
                    <th className="numeric">{t('Taxes')}</th>
                    <th className="numeric">{t('Net')}</th>
                    <th className="numeric">
                      {t('Net (')}
                      {dividends.baseCurrency})
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {dividends.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        {formatDate(entry.tradeDate)}
                        {entry.settlementDate ? (
                          <span className="muted tiny">
                            {' '}
                            {t('· settles')} {formatDate(entry.settlementDate)}
                          </span>
                        ) : null}
                      </td>
                      <td>{entry.assetName ?? '—'}</td>
                      <td>{entry.accountName ?? '—'}</td>
                      <td className="numeric" title={entry.grossAmount}>
                        {displayMoney(entry.grossAmount, entry.currency)}
                      </td>
                      <td className="numeric" title={entry.withholdingTax}>
                        {displayMoney(entry.withholdingTax, entry.currency)}
                      </td>
                      <td className="numeric" title={entry.taxes}>
                        {displayMoney(entry.taxes, entry.currency)}
                      </td>
                      <td className="numeric" title={entry.correctedNetAmount}>
                        {displayMoney(entry.correctedNetAmount, entry.currency)}
                        {entry.correctionCount > 0 ? (
                          <span className="muted tiny">
                            <br />
                            {t('corrected')} {displayMoney(entry.correctionAmount, entry.currency)}
                          </span>
                        ) : null}
                      </td>
                      <td className="numeric" title={entry.baseCorrectedNetAmount}>
                        {displayMoney(entry.baseCorrectedNetAmount, dividends.baseCurrency)}
                      </td>
                    </tr>
                  ))}
                  {dividends.entries.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="muted small">
                        {t(
                          'No dividends recorded. Append a DIVIDEND transaction to start tracking dividend income.',
                        )}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        <section className="card card-wide section-gap" aria-labelledby="transaction-title">
          <div className="card-heading">
            <div>
              <p className="eyebrow">{t('Append-only ledger')}</p>
              <h2 id="transaction-title">{t('Record a transaction')}</h2>
            </div>
            {archived ? <span className="status-pill">{t('Portfolio archived')}</span> : null}
          </div>
          <p className="muted small">
            {t(
              'Buys and sells use the asset quote currency. A non-base currency requires a manual FX rate; the rate is preserved with the transaction. History is never edited in place.',
            )}
          </p>

          <form
            className="transaction-form"
            onSubmit={(event) => void handleCreateTransaction(event)}
          >
            <label>
              {t('Type')}
              <select
                value={txForm.type}
                onChange={(event) =>
                  setTxForm((current) => ({
                    ...current,
                    type: event.target.value as LedgerTransactionType,
                  }))
                }
              >
                {CREATABLE_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {txForm.type === 'DIVIDEND' ? t('Payment date (cash basis)') : t('Trade date')}
              <input
                type="date"
                value={txForm.tradeDate}
                onChange={(event) =>
                  setTxForm((current) => ({ ...current, tradeDate: event.target.value }))
                }
                required
              />
            </label>
            <label>
              {t('Settlement date (optional)')}
              <input
                type="date"
                value={txForm.settlementDate}
                onChange={(event) =>
                  setTxForm((current) => ({ ...current, settlementDate: event.target.value }))
                }
              />
            </label>
            <label>
              {t('Account')}
              <select
                value={txForm.accountId || activeAccounts[0]?.id || ''}
                onChange={(event) =>
                  setTxForm((current) => ({ ...current, accountId: event.target.value }))
                }
                required
                disabled={activeAccounts.length === 0}
              >
                {activeAccounts.length === 0 ? (
                  <option value="">{t('Add or restore an account first')}</option>
                ) : null}
                {activeAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name} ({account.currency})
                  </option>
                ))}
              </select>
            </label>

            {needsAsset ? (
              <label>
                {t('Asset')}
                <select
                  value={txForm.assetId}
                  onChange={(event) => handleAssetSelection(event.target.value)}
                  required
                >
                  <option value="">{t('Select an asset…')}</option>
                  {assets.map((asset) => (
                    <option key={asset.id} value={asset.id}>
                      {asset.name} ({asset.quoteCurrency})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {needsQuantity ? (
              <>
                <label>
                  {t('Quantity')}
                  <input
                    inputMode="decimal"
                    value={txForm.quantity}
                    onChange={(event) =>
                      setTxForm((current) => ({ ...current, quantity: event.target.value }))
                    }
                    required
                  />
                </label>
                <label>
                  {t('Unit price')}
                  <input
                    inputMode="decimal"
                    value={txForm.unitPrice}
                    onChange={(event) =>
                      setTxForm((current) => ({ ...current, unitPrice: event.target.value }))
                    }
                    required
                  />
                </label>
              </>
            ) : null}

            {needsGross ? (
              <label>
                {txForm.type === 'DIVIDEND'
                  ? t('Gross dividend')
                  : txForm.type === 'FX_CONVERSION'
                    ? t('Source amount')
                    : t('Gross amount')}
                <input
                  inputMode="decimal"
                  value={txForm.grossAmount}
                  onChange={(event) =>
                    setTxForm((current) => ({ ...current, grossAmount: event.target.value }))
                  }
                  required
                />
              </label>
            ) : null}

            <label>
              {t('Currency')}
              <input
                value={txForm.currency}
                maxLength={3}
                onChange={(event) =>
                  setTxForm((current) => ({
                    ...current,
                    currency: event.target.value.toUpperCase(),
                  }))
                }
                required
              />
            </label>

            <label>
              {t('FX rate to')} {baseCurrency}
              <input
                inputMode="decimal"
                value={txForm.fxRateToBase}
                onChange={(event) =>
                  setTxForm((current) => ({ ...current, fxRateToBase: event.target.value }))
                }
                placeholder={
                  txForm.currency === baseCurrency ? t('1 (not required)') : t('Required')
                }
              />
            </label>

            {transactionRates.length > 0 ? (
              <label>
                {t('Use a saved FX rate')}
                <select
                  value=""
                  onChange={(event) => {
                    const rate = transactionRates.find((entry) => entry.id === event.target.value);
                    if (rate) {
                      setTxForm((current) => ({ ...current, fxRateToBase: rate.rate }));
                    }
                  }}
                >
                  <option value="">{t('Select a saved rate.')}</option>
                  {transactionRates.map((rate) => (
                    <option key={rate.id} value={rate.id}>
                      {rate.fromCurrency}/{rate.toCurrency} {rate.rate} ({formatDate(rate.rateDate)}
                      )
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {txForm.type === 'DIVIDEND' ? (
              <>
                <label>
                  {t('Withholding tax')}
                  <input
                    inputMode="decimal"
                    value={txForm.withholdingTax}
                    onChange={(event) =>
                      setTxForm((current) => ({
                        ...current,
                        withholdingTax: event.target.value,
                      }))
                    }
                  />
                </label>
                <label>
                  {t('Other taxes')}
                  <input
                    inputMode="decimal"
                    value={txForm.taxes}
                    onChange={(event) =>
                      setTxForm((current) => ({ ...current, taxes: event.target.value }))
                    }
                  />
                </label>
              </>
            ) : null}

            {txForm.type === 'BUY' || txForm.type === 'SELL' ? (
              <>
                <label>
                  {t('Commission')}
                  <input
                    inputMode="decimal"
                    value={txForm.commission}
                    onChange={(event) =>
                      setTxForm((current) => ({ ...current, commission: event.target.value }))
                    }
                  />
                </label>
                <label>
                  {t('Taxes')}
                  <input
                    inputMode="decimal"
                    value={txForm.taxes}
                    onChange={(event) =>
                      setTxForm((current) => ({ ...current, taxes: event.target.value }))
                    }
                  />
                </label>
              </>
            ) : null}

            {txForm.type === 'FX_CONVERSION' ? (
              <>
                <label>
                  {t('Target currency')}
                  <input
                    value={txForm.fxTargetCurrency}
                    maxLength={3}
                    onChange={(event) =>
                      setTxForm((current) => ({
                        ...current,
                        fxTargetCurrency: event.target.value.toUpperCase(),
                      }))
                    }
                    required
                  />
                </label>
                <label>
                  {t('FX conversion rate')}
                  <input
                    inputMode="decimal"
                    value={txForm.fxRate}
                    onChange={(event) =>
                      setTxForm((current) => ({ ...current, fxRate: event.target.value }))
                    }
                    required
                  />
                </label>
              </>
            ) : null}

            <label className="span-2">
              {t('Note')}
              <input
                value={txForm.note}
                onChange={(event) =>
                  setTxForm((current) => ({ ...current, note: event.target.value }))
                }
                placeholder={t('Optional reference or explanation')}
              />
            </label>

            <button
              type="submit"
              className="button primary"
              disabled={busy || !selectedId || archived || accounts.length === 0}
            >
              {t('Append transaction')}
            </button>
          </form>
        </section>

        <CsvImportPanel
          key={selectedId}
          portfolioId={selectedId}
          accounts={activeAccounts}
          assets={assets}
          disabled={!selectedId || archived || activeAccounts.length === 0}
          onImported={async () => {
            if (!selectedId) {
              return;
            }
            await loadPortfolioData(selectedId);
            setHistoryOffset(0);
            setHistoryReload((value) => value + 1);
          }}
        />

        <section className="card card-wide section-gap" aria-labelledby="positions-title">
          <div className="card-heading">
            <div>
              <p className="eyebrow">{t('Derived from the ledger')}</p>
              <h2 id="positions-title">{t('Positions')}</h2>
            </div>
            <div className="segmented" role="group" aria-label={t('Position scope')}>
              <button
                type="button"
                className={positionScope === 'portfolio' ? 'active' : ''}
                onClick={() => setPositionScope('portfolio')}
              >
                {t('Consolidated')}
              </button>
              <button
                type="button"
                className={positionScope === 'account' ? 'active' : ''}
                onClick={() => setPositionScope('account')}
              >
                {t('By account')}
              </button>
            </div>
          </div>

          {heldPositions.length === 0 ? (
            <p className="muted small">
              {t('No open positions. Add an account, an asset and a buy transaction.')}
            </p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('Asset')}</th>
                    {positionScope === 'account' ? <th>{t('Account')}</th> : null}
                    <th className="numeric">{t('Quantity')}</th>
                    <th className="numeric">{t('Avg unit cost')}</th>
                    <th className="numeric">{t('Remaining FIFO cost')}</th>
                    <th className="numeric">{t('Realized')}</th>
                    <th className="numeric">{t('Unrealized')}</th>
                    <th>{t('Valuation')}</th>
                  </tr>
                </thead>
                <tbody>
                  {heldPositions.map((position) => (
                    <tr key={`${position.assetId}|${position.accountId ?? 'all'}`}>
                      <td>
                        <strong>{position.assetName ?? position.assetId}</strong>
                        {position.assetTicker ? (
                          <span className="muted tiny"> · {position.assetTicker}</span>
                        ) : null}
                      </td>
                      {positionScope === 'account' ? (
                        <td>{position.accountName ?? position.accountId ?? '—'}</td>
                      ) : null}
                      <td className="numeric">{displayQuantity(position.quantity)}</td>
                      <td className="numeric" title={position.averageUnitCost}>
                        {displayMoney(position.averageUnitCost, position.currency)}
                      </td>
                      <td className="numeric" title={position.remainingFifoCost}>
                        {displayMoney(position.remainingFifoCost, position.currency)}
                      </td>
                      <td className="numeric" title={position.realizedResult}>
                        {displayMoney(position.realizedResult, position.currency)}
                      </td>
                      <td className="numeric" title={position.unrealizedResult ?? undefined}>
                        {position.unrealizedResult === null
                          ? t('No valuation')
                          : displayMoney(position.unrealizedResult, position.currency)}
                      </td>
                      <td>
                        {position.valuation ? (
                          <span className="tiny">
                            {displayMoney(
                              position.valuation.unitPrice,
                              position.valuation.currency,
                            )}
                            <br />
                            <span className="muted">
                              {t('manual ·')} {formatDate(position.valuation.asOf)}
                            </span>
                          </span>
                        ) : (
                          <span className="muted tiny">{t('None')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {ledger && ledger.warnings.length > 0 ? (
            <ul className="warning-list">
              {ledger.warnings.map((warning) => (
                <li key={warning}>{t(warning)}</li>
              ))}
            </ul>
          ) : null}
        </section>

        <div className="grid section-gap">
          <section className="card" aria-labelledby="cash-title">
            <p className="eyebrow">{t('Derived balances')}</p>
            <h2 id="cash-title">{t('Cash by account and currency')}</h2>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('Account')}</th>
                    <th>{t('Currency')}</th>
                    <th className="numeric">{t('Balance')}</th>
                    <th className="numeric">{t('Base cost basis')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(ledger?.cash ?? []).map((bucket) => (
                    <tr key={`${bucket.accountId}|${bucket.currency}`}>
                      <td>{bucket.accountName ?? bucket.accountId}</td>
                      <td>{bucket.currency}</td>
                      <td
                        className={`numeric ${bucket.negative ? 'negative' : ''}`}
                        title={bucket.balance}
                      >
                        {displayMoney(bucket.balance, bucket.currency)}
                      </td>
                      <td className="numeric" title={bucket.baseCostBasis}>
                        {displayMoney(bucket.baseCostBasis, baseCurrency)}
                      </td>
                    </tr>
                  ))}
                  {(ledger?.cash ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="muted">
                        {t('No cash movements yet.')}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>

          <section className="card" aria-labelledby="lots-title">
            <p className="eyebrow">{t('FIFO detail')}</p>
            <h2 id="lots-title">{t('Open lots')}</h2>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('Acquired')}</th>
                    <th className="numeric">{t('Remaining')}</th>
                    <th className="numeric">{t('Unit cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {(ledger?.lots ?? [])
                    .filter((lot) => lot.quantityRemaining !== '0')
                    .map((lot) => (
                      <tr key={lot.id}>
                        <td>{formatDate(lot.acquiredDate)}</td>
                        <td className="numeric">{lot.quantityRemaining}</td>
                        <td className="numeric" title={lot.unitCost}>
                          {displayMoney(lot.unitCost, lot.currency)}
                        </td>
                      </tr>
                    ))}
                  {(ledger?.lots ?? []).filter((lot) => lot.quantityRemaining !== '0').length ===
                  0 ? (
                    <tr>
                      <td colSpan={3} className="muted">
                        {t('No open lots.')}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <section className="card card-wide section-gap" aria-labelledby="history-title">
          <div className="card-heading">
            <div>
              <p className="eyebrow">{t('Immutable history')}</p>
              <h2 id="history-title">{t('Transactions')}</h2>
            </div>
            <span className="status-pill">
              {historyLoading ? t('loading…') : t('{count} rows', { count: transactions.length })}
            </span>
          </div>

          <form className="history-filters" onSubmit={(event) => event.preventDefault()}>
            <label>
              {t('Asset')}
              <select
                value={historyFilters.assetId}
                onChange={(event) => {
                  setHistoryOffset(0);
                  setHistoryFilters((current) => ({ ...current, assetId: event.target.value }));
                }}
              >
                <option value="">{t('All assets')}</option>
                {assets.map((asset) => (
                  <option key={asset.id} value={asset.id}>
                    {asset.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Account')}
              <select
                value={historyFilters.accountId}
                onChange={(event) => {
                  setHistoryOffset(0);
                  setHistoryFilters((current) => ({ ...current, accountId: event.target.value }));
                }}
              >
                <option value="">{t('All accounts')}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                    {account.isArchived ? t('(archived)') : ''}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('Type')}
              <select
                value={historyFilters.type}
                onChange={(event) => {
                  setHistoryOffset(0);
                  setHistoryFilters((current) => ({ ...current, type: event.target.value }));
                }}
              >
                <option value="">{t('All types')}</option>
                {LEDGER_TRANSACTION_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t('From')}
              <input
                type="date"
                value={historyFilters.from}
                onChange={(event) => {
                  setHistoryOffset(0);
                  setHistoryFilters((current) => ({ ...current, from: event.target.value }));
                }}
              />
            </label>
            <label>
              {t('To')}
              <input
                type="date"
                value={historyFilters.to}
                onChange={(event) => {
                  setHistoryOffset(0);
                  setHistoryFilters((current) => ({ ...current, to: event.target.value }));
                }}
              />
            </label>
            <button
              type="button"
              className="button ghost tiny-button"
              onClick={() => {
                setHistoryOffset(0);
                setHistoryFilters(EMPTY_HISTORY_FILTERS);
              }}
            >
              {t('Reset filters')}
            </button>
          </form>

          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('Date')}</th>
                  <th>{t('Type')}</th>
                  <th>{t('Asset')}</th>
                  <th className="numeric">{t('Quantity')}</th>
                  <th className="numeric">{t('Unit price')}</th>
                  <th className="numeric">{t('Gross')}</th>
                  <th className="numeric">{t('Fees / tax')}</th>
                  <th className="numeric">{t('Cash effect')}</th>
                  <th>{t('Note')}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {transactions.map((transaction) => {
                  const asset = assets.find((entry) => entry.id === transaction.assetId);
                  return (
                    <HistoryRow
                      key={transaction.id}
                      transaction={transaction}
                      assetName={asset?.name ?? null}
                      busy={busy}
                      correctionOpen={correctionId === transaction.id}
                      onToggleCorrection={() =>
                        setCorrectionId((current) =>
                          current === transaction.id ? null : transaction.id,
                        )
                      }
                      onCorrect={(payload) => void handleCorrection(transaction.id, payload)}
                      onCancel={() => setCorrectionId(null)}
                    />
                  );
                })}
                {transactions.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="muted">
                      {t('No transactions recorded yet.')}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          <div className="pagination-bar">
            <button
              type="button"
              className="button ghost tiny-button"
              onClick={() =>
                setHistoryOffset((current) => Math.max(0, current - HISTORY_PAGE_SIZE))
              }
              disabled={historyOffset === 0 || historyLoading}
            >
              {t('Previous')}
            </button>
            <span className="muted small">
              {transactions.length === 0
                ? t('No rows')
                : t('Rows {from}–{to}', {
                    from: historyOffset + 1,
                    to: historyOffset + transactions.length,
                  })}
              {historyHasNext ? t('· more available') : ''}
            </span>
            <button
              type="button"
              className="button ghost tiny-button"
              onClick={() => setHistoryOffset((current) => current + HISTORY_PAGE_SIZE)}
              disabled={!historyHasNext || historyLoading}
            >
              {t('Next')}
            </button>
          </div>
        </section>

        <section className="card card-wide section-gap" aria-labelledby="backup-title">
          <div className="card-heading">
            <div>
              <p className="eyebrow">{t('Recovery')}</p>
              <h2 id="backup-title">{t('Backup codes')}</h2>
            </div>
            {backupCodes.status !== 'ready' ? (
              <button
                type="button"
                className="button secondary"
                onClick={() => void generateBackupCodes()}
                disabled={backupCodes.status === 'loading'}
              >
                {backupCodes.status === 'loading' ? t('Generating…') : t('Generate backup codes')}
              </button>
            ) : null}
          </div>

          <p className="muted small">
            {t(
              'Codes are stored only as SHA-256 hashes and can be issued once. If you lose your authenticator, a backup code is the only way back in without rotating the TOTP secret. Save them offline before closing this page.',
            )}
          </p>

          {backupCodes.status === 'error' ? (
            <p className="form-error" role="alert">
              {backupCodes.message}
            </p>
          ) : null}

          {backupCodes.status === 'ready' ? (
            <div className="backup-panel">
              <p className="warning-text">
                {t('Save these codes now. They will not be shown again.')}
              </p>
              <ol className="backup-code-list">
                {backupCodes.data.codes.map((code) => (
                  <li key={code}>
                    <code>{code}</code>
                  </li>
                ))}
              </ol>
              <p className="muted tiny">
                {t('Generated')} {formatDateTime(backupCodes.data.generatedAt)}
                {t('. Each code works once.')}
              </p>
            </div>
          ) : null}
        </section>
      </main>

      <footer className="footer">
        <span>
          {t('Append-only ledger · CSV import · optional market data · manual valuations')}
        </span>
      </footer>
    </div>
  );
}

interface HistoryRowProps {
  transaction: LedgerTransaction;
  assetName: string | null;
  busy: boolean;
  correctionOpen: boolean;
  onToggleCorrection: () => void;
  onCorrect: (payload: Record<string, unknown>) => void;
  onCancel: () => void;
}

/**
 * Mirrors the application-layer correction rules in the UI: only a BUY accepts a
 * negative quantity delta and only a SELL accepts a positive reversal delta.
 */
function quantitySignError(type: LedgerTransactionType, value: string): string | null {
  const trimmed = value.trim();
  if (trimmed === '') {
    return null;
  }
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed.replace(/^\+/u, '');
  if (/^0+(?:\.0*)?$/u.test(unsigned)) {
    return null;
  }
  if (type === 'BUY' && !negative) {
    return 'A buy correction quantity must be negative.';
  }
  if (type === 'SELL' && negative) {
    return 'A sale reversal quantity must be positive.';
  }
  return null;
}

function HistoryRow({
  transaction,
  assetName,
  busy,
  correctionOpen,
  onToggleCorrection,
  onCorrect,
  onCancel,
}: HistoryRowProps) {
  const { t } = useI18n();
  const [quantity, setQuantity] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [grossAmount, setGrossAmount] = useState('');
  const [cashEffect, setCashEffect] = useState('');
  const [note, setNote] = useState('');

  const quantityCorrectionSupported = transaction.type === 'BUY' || transaction.type === 'SELL';
  const signError = quantityCorrectionSupported
    ? quantitySignError(transaction.type, quantity)
    : null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (signError) {
      return;
    }
    const payload: Record<string, unknown> = {};
    if (quantityCorrectionSupported) {
      if (quantity.trim() !== '') payload.quantity = quantity.trim();
      if (unitPrice.trim() !== '') payload.unitPrice = unitPrice.trim();
      if (grossAmount.trim() !== '') payload.grossAmount = grossAmount.trim();
    }
    if (cashEffect.trim() !== '') payload.cashEffect = cashEffect.trim();
    if (note.trim() !== '') payload.note = note.trim();
    onCorrect(payload);
  };

  return (
    <>
      <tr className={transaction.type === 'ADJUSTMENT' ? 'adjustment-row' : ''}>
        <td>{formatDate(transaction.tradeDate)}</td>
        <td>
          <span className="type-badge">{transaction.type}</span>
          {transaction.correctionOf ? (
            <span className="muted tiny">
              {' '}
              {t('corrects')} {transaction.correctionOf.slice(-6)}
            </span>
          ) : null}
          {transaction.correctedBy ? (
            <span className="muted tiny">
              {' '}
              {t('· corrected by')} {transaction.correctedBy.slice(-6)}
            </span>
          ) : null}
        </td>
        <td>{assetName ?? '—'}</td>
        <td className="numeric">{displayQuantity(transaction.quantity)}</td>
        <td className="numeric">
          {transaction.unitPrice === null
            ? '—'
            : displayMoney(transaction.unitPrice, transaction.currency)}
        </td>
        <td className="numeric" title={transaction.grossAmount}>
          {displayMoney(transaction.grossAmount, transaction.currency)}
        </td>
        <td className="numeric tiny">
          {transaction.commission !== '0' ? (
            <span title={transaction.commission}>
              {t('fee')} {displayMoney(transaction.commission, transaction.currency)}
            </span>
          ) : null}
          {transaction.taxes !== '0' ? (
            <>
              <br />
              <span title={transaction.taxes}>
                {t('tax')} {displayMoney(transaction.taxes, transaction.currency)}
              </span>
            </>
          ) : null}
          {transaction.withholdingTax !== '0' ? (
            <>
              <br />
              <span title={transaction.withholdingTax}>
                {t('wh')} {displayMoney(transaction.withholdingTax, transaction.currency)}
              </span>
            </>
          ) : null}
          {transaction.commission === '0' &&
          transaction.taxes === '0' &&
          transaction.withholdingTax === '0'
            ? '—'
            : null}
        </td>
        <td className="numeric" title={transaction.cashEffect}>
          {displayMoney(transaction.cashEffect, transaction.currency)}
        </td>
        <td className="small">{transaction.note ?? '—'}</td>
        <td>
          {transaction.type !== 'ADJUSTMENT' ? (
            <button type="button" className="button ghost tiny-button" onClick={onToggleCorrection}>
              {correctionOpen ? t('Close') : t('Correct')}
            </button>
          ) : null}
        </td>
      </tr>
      {correctionOpen ? (
        <tr className="correction-row">
          <td colSpan={10}>
            <form className="correction-form" onSubmit={submit}>
              <p className="tiny muted">
                {t('Corrections are append-only ADJUSTMENT deltas referencing')} {transaction.id}
                {t('. They are technical corrections, not new trades.')}{' '}
                {transaction.type === 'BUY'
                  ? t(
                      'A buy correction accepts only a negative quantity delta: it reduces the corrected acquisition without recognizing a realized result.',
                    )
                  : transaction.type === 'SELL'
                    ? t(
                        'A sale reversal accepts only a positive quantity delta: it restores the original FIFO lots and is rejected when later disposals already changed FIFO history.',
                      )
                    : t(
                        'This transaction type supports cash-only corrections; quantity deltas are not allowed.',
                      )}{' '}
                {quantityCorrectionSupported
                  ? t(
                      'A quantity correction derives the cash effect automatically from the corrected amount; enter one only for a cash-only correction.',
                    )
                  : t('Enter the signed cash movement for this correction.')}
              </p>
              {quantityCorrectionSupported ? (
                <>
                  <label>
                    {t('Quantity delta')}
                    <input
                      inputMode="decimal"
                      value={quantity}
                      placeholder={
                        transaction.type === 'BUY' ? t('Negative, e.g. -2') : t('Positive, e.g. 2')
                      }
                      onChange={(event) => setQuantity(event.target.value)}
                    />
                  </label>
                  {signError ? <p className="form-error tiny">{t(signError)}</p> : null}
                  <label>
                    {t('Unit price')}
                    <input
                      inputMode="decimal"
                      value={unitPrice}
                      onChange={(event) => setUnitPrice(event.target.value)}
                    />
                  </label>
                  <label>
                    {t('Gross amount')}
                    <input
                      inputMode="decimal"
                      value={grossAmount}
                      onChange={(event) => setGrossAmount(event.target.value)}
                    />
                  </label>
                </>
              ) : null}
              <label>
                {t('Cash effect delta')}
                <input
                  inputMode="decimal"
                  value={cashEffect}
                  onChange={(event) => setCashEffect(event.target.value)}
                />
              </label>
              <label className="span-2">
                {t('Note')}
                <input value={note} onChange={(event) => setNote(event.target.value)} />
              </label>
              <div className="correction-actions">
                <button
                  type="submit"
                  className="button primary"
                  disabled={busy || signError !== null}
                >
                  {t('Record correction')}
                </button>
                <button type="button" className="button ghost" onClick={onCancel}>
                  {t('Cancel')}
                </button>
              </div>
            </form>
          </td>
        </tr>
      ) : null}
    </>
  );
}
