import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ASSET_TYPES, type AssetType, type ScreenerResult } from '../../shared/finance-contracts';
import { api } from '../api/client';
import {
  formatPercent,
  formatPrice,
  formatTimestamp,
  priceRange,
  QUALITY_LABELS,
} from '../market-format';

interface ScreenerPanelProps {
  portfolioId: string;
  onOpenAsset: (assetId: string) => void;
}

interface ScreenerFormState {
  assetType: AssetType | '';
  market: string;
  currency: string;
  query: string;
  peMin: string;
  peMax: string;
  changePercentMin: string;
  changePercentMax: string;
  week52PositionMin: string;
  week52PositionMax: string;
}

const EMPTY_FORM: ScreenerFormState = {
  assetType: '',
  market: '',
  currency: '',
  query: '',
  peMin: '',
  peMax: '',
  changePercentMin: '',
  changePercentMax: '',
  week52PositionMin: '',
  week52PositionMax: '',
};

const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  stock: 'Stock',
  etf: 'ETF',
  mutual_fund: 'Mutual fund',
  bond: 'Bond',
  cash: 'Cash',
  pension: 'Pension',
  deposit: 'Deposit',
  physical_gold: 'Physical gold',
  real_estate: 'Real estate',
  other: 'Other',
};

function toFilters(form: ScreenerFormState) {
  const filters: Record<string, string> = {};
  if (form.assetType) filters.assetType = form.assetType;
  for (const key of [
    'market',
    'currency',
    'query',
    'peMin',
    'peMax',
    'changePercentMin',
    'changePercentMax',
    'week52PositionMin',
    'week52PositionMax',
  ] as const) {
    const value = form[key].trim();
    if (value !== '') {
      filters[key] = value;
    }
  }
  return filters;
}

/**
 * Read-only screener over the cached catalogue and market data. Missing
 * fundamentals stay missing: they are excluded by numeric filters and shown as
 * unavailable, never treated as zero.
 */
export function ScreenerPanel({ portfolioId, onOpenAsset }: ScreenerPanelProps) {
  const [form, setForm] = useState<ScreenerFormState>(EMPTY_FORM);
  const [result, setResult] = useState<ScreenerResult | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = useCallback(
    async (next: ScreenerFormState) => {
      setBusy(true);
      const response = await api.screener(portfolioId, toFilters(next));
      setBusy(false);
      if (!response.ok) {
        setError(response.error);
        setStatus('error');
        return;
      }
      setError('');
      setResult(response.data);
      setStatus('ready');
    },
    [portfolioId],
  );

  useEffect(() => {
    setForm(EMPTY_FORM);
    setResult(null);
    void run(EMPTY_FORM);
  }, [run]);

  const update = <K extends keyof ScreenerFormState>(key: K, value: ScreenerFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void run(form);
  };

  const handleReset = () => {
    setForm(EMPTY_FORM);
    void run(EMPTY_FORM);
  };

  return (
    <section className="card card-wide section-gap" aria-labelledby="screener-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">Cached data only</p>
          <h2 id="screener-title">Asset screener</h2>
        </div>
        {result ? (
          <span className="status-pill">
            {result.total} match{result.total === 1 ? '' : 'es'} · as of{' '}
            {formatTimestamp(result.asOf)}
          </span>
        ) : null}
      </div>
      <p className="muted small">
        Filters use the asset catalogue plus cached quotes and fundamentals. No provider is called
        here, and a missing value never counts as zero.
      </p>

      <form className="screener-filters section-gap" onSubmit={handleSubmit}>
        <label>
          <span className="muted tiny">Asset type</span>
          <select
            value={form.assetType}
            onChange={(event) => update('assetType', event.target.value as AssetType | '')}
          >
            <option value="">Any</option>
            {ASSET_TYPES.map((type) => (
              <option key={type} value={type}>
                {ASSET_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="muted tiny">Search</span>
          <input
            type="text"
            placeholder="Name, ticker, ISIN…"
            value={form.query}
            onChange={(event) => update('query', event.target.value)}
          />
        </label>
        <label>
          <span className="muted tiny">Market</span>
          <input
            type="text"
            placeholder="e.g. XETRA"
            value={form.market}
            onChange={(event) => update('market', event.target.value)}
          />
        </label>
        <label>
          <span className="muted tiny">Currency</span>
          <input
            type="text"
            placeholder="e.g. EUR"
            maxLength={8}
            value={form.currency}
            onChange={(event) => update('currency', event.target.value)}
          />
        </label>
        <label>
          <span className="muted tiny">P/E min</span>
          <input
            type="text"
            inputMode="decimal"
            value={form.peMin}
            onChange={(event) => update('peMin', event.target.value)}
          />
        </label>
        <label>
          <span className="muted tiny">P/E max</span>
          <input
            type="text"
            inputMode="decimal"
            value={form.peMax}
            onChange={(event) => update('peMax', event.target.value)}
          />
        </label>
        <label>
          <span className="muted tiny">Change % min</span>
          <input
            type="text"
            inputMode="decimal"
            value={form.changePercentMin}
            onChange={(event) => update('changePercentMin', event.target.value)}
          />
        </label>
        <label>
          <span className="muted tiny">Change % max</span>
          <input
            type="text"
            inputMode="decimal"
            value={form.changePercentMax}
            onChange={(event) => update('changePercentMax', event.target.value)}
          />
        </label>
        <label>
          <span className="muted tiny">52w position min</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0–100"
            value={form.week52PositionMin}
            onChange={(event) => update('week52PositionMin', event.target.value)}
          />
        </label>
        <label>
          <span className="muted tiny">52w position max</span>
          <input
            type="text"
            inputMode="decimal"
            placeholder="0–100"
            value={form.week52PositionMax}
            onChange={(event) => update('week52PositionMax', event.target.value)}
          />
        </label>
        <div className="screener-actions">
          <button type="submit" className="button primary" disabled={busy}>
            {busy ? 'Filtering…' : 'Apply filters'}
          </button>
          <button type="button" className="button ghost" disabled={busy} onClick={handleReset}>
            Reset
          </button>
        </div>
      </form>

      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}

      {result?.warnings.map((warning) => (
        <p key={warning} className="muted tiny">
          {warning}
        </p>
      ))}

      {status === 'loading' && !result ? (
        <p className="muted small">Loading assets…</p>
      ) : result && result.assets.length === 0 ? (
        <p className="muted small">
          No asset matched these filters. Loosen or clear a filter to see more results.
        </p>
      ) : result ? (
        <div className="table-scroll section-gap">
          <table>
            <thead>
              <tr>
                <th>Asset</th>
                <th>Type</th>
                <th>Market</th>
                <th>Currency</th>
                <th className="numeric">Price</th>
                <th className="numeric">Change %</th>
                <th className="numeric">P/E</th>
                <th>52-week range</th>
                <th className="numeric">52w position</th>
                <th>Data</th>
              </tr>
            </thead>
            <tbody>
              {result.assets.map((asset) => (
                <tr key={asset.assetId}>
                  <td>
                    <button
                      type="button"
                      className="link-button left-link"
                      onClick={() => onOpenAsset(asset.assetId)}
                    >
                      {asset.name}
                    </button>
                    <div className="muted tiny">
                      {asset.ticker ?? 'No ticker'}
                      {asset.isin ? ` · ${asset.isin}` : ''}
                    </div>
                  </td>
                  <td>{ASSET_TYPE_LABELS[asset.assetType] ?? asset.assetType}</td>
                  <td>{asset.market ?? '—'}</td>
                  <td>{asset.quoteCurrency}</td>
                  <td className="numeric">
                    {asset.quote ? formatPrice(asset.quote.price, asset.quote.currency) : '—'}
                  </td>
                  <td
                    className={`numeric ${
                      asset.priceChangePercent?.startsWith('-') ? 'negative' : ''
                    }`}
                  >
                    {formatPercent(asset.priceChangePercent)}
                  </td>
                  <td className="numeric">{asset.peRatio ?? '—'}</td>
                  <td>{priceRange(asset.fundamentals, asset.quote)}</td>
                  <td className="numeric">
                    {asset.week52Position === null ? '—' : `${asset.week52Position}%`}
                  </td>
                  <td className="tiny">
                    {asset.quote
                      ? QUALITY_LABELS[asset.quote.quality]
                      : (asset.missingReason ?? '—')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
