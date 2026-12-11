import { useCallback, useEffect, useState } from 'react';
import { normaliseDecimal, parseDecimal, SCALES } from '../../domain/money/decimal';
import type { AssetDetail } from '../../shared/finance-contracts';
import { api } from '../api/client';
import { displayMoney } from '../format';
import {
  formatPercent,
  formatPrice,
  formatTimestamp,
  priceRange,
  QUALITY_LABELS,
} from '../market-format';
import { LineChart } from './Charts';
import { useI18n } from '../i18n';

interface AssetDetailPanelProps {
  portfolioId: string;
  assetId: string;
  onClose: () => void;
}

const ASSET_TYPE_LABELS: Record<string, string> = {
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

function signedClass(value: string | null): string {
  if (value === null) {
    return '';
  }
  if (value.startsWith('-')) {
    return 'negative';
  }
  return Number(value) > 0 ? 'positive' : '';
}

/**
 * Read-only asset detail view. It reuses the portfolio's ledger replay and the
 * cached market data; refreshing history or applying a quote stays an explicit
 * action in the market-data panel.
 */
export function AssetDetailPanel({ portfolioId, assetId, onClose }: AssetDetailPanelProps) {
  const { t, locale } = useI18n();
  const [detail, setDetail] = useState<AssetDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [historyBusy, setHistoryBusy] = useState(false);

  const load = useCallback(async () => {
    setStatus('loading');
    const result = await api.assetDetail(portfolioId, assetId);
    if (!result.ok) {
      setError(result.error);
      setStatus('error');
      return;
    }
    setDetail(result.data);
    setError('');
    setStatus('ready');
  }, [assetId, portfolioId]);

  useEffect(() => {
    setDetail(null);
    void load();
  }, [load]);

  const fetchHistory = async () => {
    setHistoryBusy(true);
    const result = await api.marketHistory(portfolioId, assetId, { refresh: true });
    setHistoryBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await load();
  };

  if (status === 'loading' && !detail) {
    return (
      <section className="card card-wide section-gap" aria-busy="true">
        <p className="muted small">{t('Loading asset detail…')}</p>
      </section>
    );
  }

  if (!detail) {
    return (
      <section className="card card-wide section-gap">
        <div className="card-heading">
          <h2>{t('Asset detail')}</h2>
          <button type="button" className="button ghost tiny-button" onClick={onClose}>
            {t('Close')}
          </button>
        </div>
        <p className="form-error" role="alert">
          {error || t('Asset detail could not be loaded.')}
        </p>
      </section>
    );
  }

  const { asset, quote, fundamentals, dividends, position, accountPositions } = detail;
  const history = detail.history.bars
    .slice()
    .sort((left, right) => left.priceDate.localeCompare(right.priceDate));
  const chartPoints = history.map((bar) => ({ label: bar.priceDate, value: Number(bar.close) }));
  const historyCurrency = history[history.length - 1]?.currency ?? asset.quoteCurrency;
  const week52Low = quote?.week52Low ?? fundamentals?.week52Low ?? null;
  const week52High = quote?.week52High ?? fundamentals?.week52High ?? null;

  return (
    <section className="card card-wide section-gap" aria-labelledby="asset-detail-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">
            {t(ASSET_TYPE_LABELS[asset.assetType] ?? asset.assetType)}
            {asset.market ? ` · ${asset.market}` : ''}
          </p>
          <h2 id="asset-detail-title">{asset.name}</h2>
          <p className="muted tiny">
            {asset.ticker ?? t('No ticker')}
            {asset.isin ? ` · ${asset.isin}` : ''} · {asset.quoteCurrency}
            {asset.isManualValuation ? t('· manual valuation') : ''}
          </p>
        </div>
        <button type="button" className="button ghost tiny-button" onClick={onClose}>
          {t('Close')}
        </button>
      </div>

      {error ? (
        <p className="form-error" role="alert">
          {t(error)}
        </p>
      ) : null}

      <div className="summary-grid">
        <div>
          <p className="muted tiny">{t('Latest quote')}</p>
          <p className="stat-value">
            {quote ? formatPrice(quote.price, quote.currency) : t('Unavailable')}
          </p>
          <p className="muted tiny">
            {quote
              ? `${t(QUALITY_LABELS[quote.quality])} · ${formatTimestamp(quote.asOf)}`
              : t('No cached quote. Refresh market data to load one.')}
          </p>
        </div>
        <div>
          <p className="muted tiny">{t('Price variation')}</p>
          <p className={`stat-value ${signedClass(quote?.change ?? null)}`}>
            {quote?.change === null || quote?.change === undefined
              ? '—'
              : formatPrice(quote.change, quote.currency)}
          </p>
          <p className="muted tiny">
            {quote ? formatPercent(quote.changePercent) : '—'} {t('vs previous close')}
          </p>
        </div>
        <div>
          <p className="muted tiny">{t('P/E ratio')}</p>
          <p className="stat-value">{fundamentals?.peRatio ?? '—'}</p>
          <p className="muted tiny">
            {fundamentals
              ? t('Fundamentals as of {date}', { date: formatTimestamp(fundamentals.asOf) })
              : t('Not provided by the configured provider.')}
          </p>
        </div>
        <div>
          <p className="muted tiny">{t('52-week range')}</p>
          <p className="stat-value">{priceRange(fundamentals, quote)}</p>
          <p className="muted tiny">
            {(week52Low ?? week52High)
              ? t('Latest {price} {currency}', {
                  price: quote?.price ?? '—',
                  currency: quote?.currency ?? asset.quoteCurrency,
                })
              : t('Not provided by the configured provider.')}
          </p>
        </div>
      </div>

      <div className="section-gap">
        <div className="card-heading">
          <h3>{t('Price history')}</h3>
          <button
            type="button"
            className="button secondary tiny-button"
            disabled={historyBusy}
            onClick={() => void fetchHistory()}
          >
            {historyBusy ? t('Fetching…') : t('Fetch history')}
          </button>
        </div>
        <p className="muted tiny">
          {t(
            'Cached daily closes for the last year. Only stored points are charted; missing days are not interpolated.',
          )}
        </p>
        <LineChart
          ariaLabel={t('Price history for {name}', { name: asset.name })}
          points={chartPoints}
          formatValue={(value) => `${value.toLocaleString(locale)} ${historyCurrency}`}
          emptyMessage={t(
            'No cached price history yet. Use “Fetch history” to load it explicitly.',
          )}
        />
        {detail.history.warnings.map((warning) => (
          <p key={warning} className="muted tiny">
            {warning}
          </p>
        ))}
      </div>

      <div className="grid section-gap">
        <section className="card" aria-labelledby="asset-position-title">
          <h3 id="asset-position-title">{t('Your position')}</h3>
          {position ? (
            <div className="summary-grid">
              <div>
                <p className="muted tiny">{t('Quantity')}</p>
                <p className="stat-value">{position.quantity}</p>
              </div>
              <div>
                <p className="muted tiny">{t('Average acquisition cost')}</p>
                <p className="stat-value">
                  {formatPrice(position.averageUnitCost, position.currency)}
                </p>
              </div>
              <div>
                <p className="muted tiny">{t('Current valuation')}</p>
                <p className="stat-value">
                  {position.valuation && position.baseUnrealizedResult !== null
                    ? displayMoney(
                        normaliseDecimal(
                          parseDecimal(position.baseRemainingFifoCost).plus(
                            parseDecimal(position.baseUnrealizedResult),
                          ),
                          SCALES.money,
                        ),
                        detail.baseCurrency,
                      )
                    : t('Unavailable')}
                </p>
              </div>
            </div>
          ) : (
            <p className="muted small">
              {t(
                'You do not currently hold this asset in this portfolio. There is no position, cost basis or valuation to show.',
              )}
            </p>
          )}
          <p className="muted tiny">
            {t('Values in the portfolio base currency')} {detail.baseCurrency}
            {t('; the ledger stays the source of truth.')}
          </p>
        </section>

        <section className="card" aria-labelledby="asset-dividends-title">
          <h3 id="asset-dividends-title">{t('Announced dividends')}</h3>
          {dividends.length === 0 ? (
            <p className="muted small">
              {t(
                'No announced dividends cached. Provider dividend coverage is limited; received dividends remain ledger transactions.',
              )}
            </p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t('Ex date')}</th>
                    <th>{t('Pay date')}</th>
                    <th className="numeric">{t('Amount')}</th>
                    <th>{t('Status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {dividends.map((dividend) => (
                    <tr key={dividend.id}>
                      <td>{dividend.exDate ?? '—'}</td>
                      <td>{dividend.payDate ?? '—'}</td>
                      <td className="numeric">{formatPrice(dividend.amount, dividend.currency)}</td>
                      <td>{dividend.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {accountPositions.length > 0 ? (
        <div className="section-gap">
          <h3>{t('Account breakdown')}</h3>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('Account')}</th>
                  <th className="numeric">{t('Quantity')}</th>
                  <th className="numeric">{t('Avg cost')}</th>
                  <th className="numeric">{t('Remaining cost')}</th>
                  <th className="numeric">{t('Unrealised')}</th>
                  <th>{t('Valuation')}</th>
                </tr>
              </thead>
              <tbody>
                {accountPositions.map((entry) => (
                  <tr key={entry.accountId}>
                    <td>
                      {entry.accountName ?? entry.institution ?? t('Unknown account')}
                      <div className="muted tiny">{entry.currency}</div>
                    </td>
                    <td className="numeric">{entry.quantity}</td>
                    <td className="numeric">
                      {formatPrice(entry.averageUnitCost, entry.currency)}
                    </td>
                    <td className="numeric">
                      {formatPrice(entry.remainingFifoCost, entry.currency)}
                    </td>
                    <td className={`numeric ${signedClass(entry.baseUnrealizedResult)}`}>
                      {entry.baseUnrealizedResult === null
                        ? '—'
                        : displayMoney(entry.baseUnrealizedResult, detail.baseCurrency)}
                    </td>
                    <td className="tiny">
                      {entry.valuation
                        ? `${entry.valuation.source} · ${entry.valuation.asOf}`
                        : t('Unavailable')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {detail.warnings.length > 0 ? (
        <ul className="warning-list">
          {detail.warnings.map((warning) => (
            <li key={warning}>{t(warning)}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
