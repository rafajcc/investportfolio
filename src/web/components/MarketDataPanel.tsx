import { useCallback, useEffect, useState } from 'react';
import type {
  MarketAssetView,
  MarketDataOverview,
  MarketDataQuality,
  MarketFundamental,
  MarketHistoryResult,
  MarketQuote,
} from '../../shared/finance-contracts';
import { api } from '../api/client';

interface MarketDataPanelProps {
  portfolioId: string;
  disabled: boolean;
  onApplied: () => Promise<void> | void;
}

const QUALITY_LABELS: Record<MarketDataQuality, string> = {
  live: 'Live',
  delayed: 'Delayed',
  last_available: 'Last available',
  stale: 'Stale',
  unavailable: 'Unavailable',
};

function formatTimestamp(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) {
    return value;
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toISOString().replace('T', ' ').slice(0, 16);
}

function percent(value: string | null): string {
  return value === null ? '—' : `${value}%`;
}

function range(fundamentals: MarketFundamental | null, quote: MarketQuote | null): string {
  const low = fundamentals?.week52Low ?? quote?.week52Low ?? null;
  const high = fundamentals?.week52High ?? quote?.week52High ?? null;
  if (low === null && high === null) {
    return '—';
  }
  return `${low ?? '—'} – ${high ?? '—'}`;
}

function AssetRowView({
  view,
  disabled,
  busy,
  onApply,
}: {
  view: MarketAssetView;
  disabled: boolean;
  busy: boolean;
  onApply: (view: MarketAssetView) => void;
}) {
  const { quote, fundamentals } = view;
  const canApply = Boolean(quote) && !disabled && !busy;
  return (
    <tr>
      <td>
        <strong>{view.assetName}</strong>
        <div className="muted tiny">
          {view.ticker ?? 'No ticker'}
          {view.isin ? ` · ${view.isin}` : ''}
        </div>
      </td>
      <td className="numeric">
        {quote ? `${quote.price} ${quote.currency}` : '—'}
        {quote?.changePercent ? (
          <div className="muted tiny">{percent(quote.changePercent)}</div>
        ) : null}
      </td>
      <td>
        {quote ? QUALITY_LABELS[quote.quality] : 'Unavailable'}
        {quote ? <div className="muted tiny">{formatTimestamp(quote.asOf)}</div> : null}
      </td>
      <td>{range(fundamentals, quote)}</td>
      <td className="numeric">{fundamentals?.peRatio ?? '—'}</td>
      <td>
        {view.missingReason ? (
          <span className="muted small">{view.missingReason}</span>
        ) : (
          <button
            type="button"
            className="button secondary"
            disabled={!canApply}
            onClick={() => onApply(view)}
          >
            Apply as valuation
          </button>
        )}
      </td>
    </tr>
  );
}

export function MarketDataPanel({ portfolioId, disabled, onApplied }: MarketDataPanelProps) {
  const [overview, setOverview] = useState<MarketDataOverview | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [applying, setApplying] = useState('');
  const [historyAssetId, setHistoryAssetId] = useState('');
  const [history, setHistory] = useState<MarketHistoryResult | null>(null);
  const [historyBusy, setHistoryBusy] = useState(false);

  const load = useCallback(async () => {
    const response = await api.marketData(portfolioId);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setOverview(response.data);
  }, [portfolioId]);

  useEffect(() => {
    void load();
  }, [load]);

  const runRefresh = async (
    label: string,
    action: () => Promise<
      { ok: true; data: { warnings: string[] } } | { ok: false; error: string }
    >,
    success: (data: { warnings: string[] }) => string,
  ) => {
    setError('');
    setStatus('');
    setBusy(label);
    const response = await action();
    setBusy('');
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setStatus(success(response.data));
    await load();
  };

  const refreshQuotes = () =>
    runRefresh(
      'quotes',
      () => api.refreshMarketData(portfolioId),
      (data) =>
        `Quotes refreshed. ${data.warnings.length > 0 ? data.warnings.join(' ') : 'Cached prices updated.'}`,
    );

  const refreshFx = () =>
    runRefresh(
      'fx',
      () => api.refreshMarketFx(portfolioId),
      (data) =>
        `Market FX refreshed. ${data.warnings.length > 0 ? data.warnings.join(' ') : 'Rates updated.'}`,
    );

  const refreshDividends = () =>
    runRefresh(
      'dividends',
      () => api.refreshMarketDividends(portfolioId),
      (data) =>
        `Announced dividends refreshed. ${data.warnings.length > 0 ? data.warnings.join(' ') : 'These are not received cash.'}`,
    );

  const applyQuote = async (view: MarketAssetView) => {
    if (!view.quote) {
      return;
    }
    setError('');
    setStatus('');
    setApplying(view.assetId);
    let response = await api.applyMarketQuote(portfolioId, { assetId: view.assetId });
    if (!response.ok && response.code === 'CONFLICT') {
      const confirmed = window.confirm(
        'A manual valuation already exists for this date. Replace it with the market price?',
      );
      if (!confirmed) {
        setApplying('');
        return;
      }
      response = await api.applyMarketQuote(portfolioId, {
        assetId: view.assetId,
        allowManualOverwrite: true,
      });
    }
    setApplying('');
    if (!response.ok) {
      setError(response.error);
      return;
    }
    const warnings = response.data.warnings;
    setStatus(
      `Created a ${response.data.valuation.source} valuation for ${view.assetName} at ${response.data.quote.price} ${response.data.quote.currency}.${
        warnings.length > 0 ? ` ${warnings.join(' ')}` : ''
      }`,
    );
    await onApplied();
    await load();
  };

  const loadHistory = async (refresh: boolean) => {
    if (!historyAssetId) {
      return;
    }
    setError('');
    setHistory(null);
    setHistoryBusy(true);
    const response = await api.marketHistory(portfolioId, historyAssetId, { refresh });
    setHistoryBusy(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setHistory(response.data);
  };

  if (!overview) {
    return (
      <section className="card card-wide section-gap" aria-labelledby="market-data-title">
        <div className="card-heading">
          <div>
            <p className="eyebrow">Optional feed</p>
            <h2 id="market-data-title">Market data</h2>
          </div>
        </div>
        {error ? <p className="form-error">{error}</p> : <p className="muted small">Loading…</p>}
      </section>
    );
  }

  const announcedDividends = overview.assets
    .flatMap((view) =>
      view.dividends.map((dividend) => ({ ...dividend, assetName: view.assetName })),
    )
    .sort((left, right) => (right.exDate ?? '').localeCompare(left.exDate ?? ''));

  return (
    <section className="card card-wide section-gap" aria-labelledby="market-data-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">Optional feed</p>
          <h2 id="market-data-title">Market data</h2>
        </div>
        <div className="field-row">
          <button
            type="button"
            className="button secondary"
            onClick={() => void refreshQuotes()}
            disabled={disabled || busy !== ''}
          >
            {busy === 'quotes' ? 'Refreshing…' : 'Refresh quotes'}
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => void refreshFx()}
            disabled={disabled || busy !== ''}
          >
            {busy === 'fx' ? 'Refreshing…' : 'Refresh FX'}
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => void refreshDividends()}
            disabled={disabled || busy !== ''}
          >
            {busy === 'dividends' ? 'Refreshing…' : 'Refresh dividends'}
          </button>
        </div>
      </div>
      <p className="muted small">
        Market data is informational. Refreshing only updates the local cache; it never changes the
        ledger or replaces a manual valuation automatically. Applying a quote is a deliberate action
        that creates a <em>market</em> valuation.
      </p>

      {error ? <p className="form-error">{error}</p> : null}
      {status ? <p className="form-notice">{status}</p> : null}
      {overview.warnings.length > 0 ? (
        <ul className="warning-list">
          {overview.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      ) : null}

      <table>
        <thead>
          <tr>
            <th>Provider</th>
            <th>Status</th>
            <th>Supports</th>
            <th>Licence</th>
          </tr>
        </thead>
        <tbody>
          {overview.providers.map((provider) => (
            <tr key={provider.id}>
              <td>{provider.id}</td>
              <td>
                {provider.configured ? 'Configured' : 'Not configured'}
                <div className="muted tiny">{provider.note}</div>
              </td>
              <td>
                {[
                  provider.quotes ? 'quotes' : null,
                  provider.history ? 'history' : null,
                  provider.fundamentals ? 'fundamentals' : null,
                  provider.fx ? 'FX' : null,
                  provider.dividends ? 'dividends' : null,
                ]
                  .filter(Boolean)
                  .join(', ') || '—'}
              </td>
              <td className="muted small">{provider.licence}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <table>
        <thead>
          <tr>
            <th>Asset</th>
            <th className="numeric">Price</th>
            <th>Quality · as of</th>
            <th>52-week range</th>
            <th className="numeric">P/E</th>
            <th>Valuation</th>
          </tr>
        </thead>
        <tbody>
          {overview.assets.map((view) => (
            <AssetRowView
              key={view.assetId}
              view={view}
              disabled={disabled}
              busy={applying === view.assetId}
              onApply={(assetView) => void applyQuote(assetView)}
            />
          ))}
          {overview.assets.length === 0 ? (
            <tr>
              <td colSpan={6} className="muted small">
                No active assets. Add an asset with a ticker to enable market data.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>

      <div>
        <h3>Price history</h3>
        <p className="muted small">
          Cached bars are returned first; fetching is an explicit action and uses the history
          provider&apos;s quota.
        </p>
        <div className="field-row">
          <select
            value={historyAssetId}
            onChange={(event) => {
              setHistoryAssetId(event.target.value);
              setHistory(null);
            }}
            disabled={disabled || historyBusy}
          >
            <option value="">Select an asset</option>
            {overview.assets
              .filter((view) => view.ticker)
              .map((view) => (
                <option key={view.assetId} value={view.assetId}>
                  {view.assetName} ({view.ticker})
                </option>
              ))}
          </select>
          <button
            type="button"
            className="button secondary"
            onClick={() => void loadHistory(false)}
            disabled={disabled || historyBusy || !historyAssetId}
          >
            Cached history
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => void loadHistory(true)}
            disabled={disabled || historyBusy || !historyAssetId}
          >
            Fetch history
          </button>
        </div>
        {history ? (
          <>
            {history.warnings.length > 0 ? (
              <ul className="warning-list">
                {history.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : null}
            {history.bars.length > 0 ? (
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th className="numeric">Open</th>
                    <th className="numeric">High</th>
                    <th className="numeric">Low</th>
                    <th className="numeric">Close</th>
                    <th>Currency</th>
                  </tr>
                </thead>
                <tbody>
                  {history.bars
                    .slice(-12)
                    .reverse()
                    .map((bar) => (
                      <tr key={`${bar.source}-${bar.priceDate}`}>
                        <td>{bar.priceDate}</td>
                        <td className="numeric">{bar.open ?? '—'}</td>
                        <td className="numeric">{bar.high ?? '—'}</td>
                        <td className="numeric">{bar.low ?? '—'}</td>
                        <td className="numeric">{bar.close}</td>
                        <td>{bar.currency}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            ) : (
              <p className="muted small">
                No cached bars for the last year. Fetch history to load them.
              </p>
            )}
          </>
        ) : null}
      </div>

      {announcedDividends.length > 0 ? (
        <div>
          <h3>Announced dividends</h3>
          <p className="muted small">
            These are market announcements, not received cash. Received dividends continue to come
            from DIVIDEND transactions in the ledger.
          </p>
          <ul className="compact-list">
            {announcedDividends.slice(0, 10).map((dividend) => (
              <li key={dividend.id} className="static-row">
                <span>
                  {dividend.assetName} · {dividend.amount} {dividend.currency} · {dividend.status}
                </span>
                <span className="muted tiny">
                  Ex {dividend.exDate ?? '—'} · Pay {dividend.payDate ?? '—'} · {dividend.source}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {overview.fxRates.length > 0 ? (
        <div>
          <h3>Observed FX rates</h3>
          <ul className="compact-list">
            {overview.fxRates.slice(0, 8).map((rate) => (
              <li key={rate.id} className="static-row">
                <span>
                  {rate.fromCurrency}/{rate.toCurrency} · {rate.rate}
                </span>
                <span className="muted tiny">
                  {rate.rateDate} · {rate.source} · {QUALITY_LABELS[rate.quality]}
                </span>
              </li>
            ))}
          </ul>
          <p className="muted small">
            Manual FX rates take precedence when a quote is applied. Market rates never rewrite a
            transaction&apos;s historical FX.
          </p>
        </div>
      ) : null}
    </section>
  );
}
