import type { DashboardSummary } from '../../shared/finance-contracts';
import { displayMoney } from '../format';
import { formatPercent } from '../market-format';
import { useI18n } from '../i18n';

interface DashboardOverviewProps {
  summary: DashboardSummary;
  onOpenAsset: (assetId: string) => void;
}

function signedMoney(value: string, currency: string): string {
  return displayMoney(value, currency);
}

function percent(value: string | null): string {
  return formatPercent(value);
}

/**
 * Headline performance and recent movements. Every figure is labelled with what
 * it covers; unpriced or unquoted positions are counted, never assumed flat.
 */
export function DashboardOverview({ summary, onOpenAsset }: DashboardOverviewProps) {
  const { t } = useI18n();
  const { performance, dividends } = summary;
  const daily = performance.daily;
  const overall = performance.overall;

  return (
    <section className="card card-wide section-gap" aria-labelledby="overview-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t('Phase 5 · Application view')}</p>
          <h2 id="overview-title">{t('Portfolio overview')}</h2>
        </div>
        <span className="status-pill">
          {t('As of')} {summary.asOf}
        </span>
      </div>

      <div className="summary-grid">
        <div>
          <p className="muted tiny">{t('Total portfolio value')}</p>
          <p className="stat-value">{displayMoney(summary.totalBaseValue, summary.baseCurrency)}</p>
          <p className="muted tiny">
            {summary.pricedCount} {t('valued ·')} {summary.unpricedCount} {t('unpriced')}
          </p>
        </div>
        <div>
          <p className="muted tiny">{t('Daily market movement')}</p>
          <p
            className={`stat-value ${Number(daily.changeBase) < 0 ? 'negative' : Number(daily.changeBase) > 0 ? 'positive' : ''}`}
          >
            {signedMoney(daily.changeBase, summary.baseCurrency)}
          </p>
          <p className="muted tiny">
            {percent(daily.changePercent)} {t('of covered holdings ·')} {daily.coveredPositions}{' '}
            {t('priced')}
            {daily.missingPositions > 0
              ? ` ${t('· {count} missing', { count: daily.missingPositions })}`
              : ''}
          </p>
        </div>
        <div>
          <p className="muted tiny">{t('Overall result')}</p>
          <p
            className={`stat-value ${Number(overall.totalBase) < 0 ? 'negative' : Number(overall.totalBase) > 0 ? 'positive' : ''}`}
          >
            {signedMoney(overall.totalBase, summary.baseCurrency)}
          </p>
          <p className="muted tiny">
            {signedMoney(overall.unrealizedBase, summary.baseCurrency)} {t('unrealised ·')}{' '}
            {signedMoney(overall.realizedBase, summary.baseCurrency)} {t('realised')}
          </p>
        </div>
        <div>
          <p className="muted tiny">{t('Dividend income (net)')}</p>
          <p className="stat-value">{displayMoney(dividends.netAmount, summary.baseCurrency)}</p>
          <p className="muted tiny">
            {dividends.count} {t('payment')}
            {dividends.count === 1 ? '' : t('s')}
            {dividends.correctedCount > 0
              ? ` ${t('· {count} corrected', { count: dividends.correctedCount })}`
              : ''}
          </p>
        </div>
      </div>

      <div className="note-grid">
        <p className="muted tiny">{overall.note}</p>
        <p className="muted tiny">{daily.note}</p>
      </div>

      {summary.warnings.length > 0 ? (
        <ul className="warning-list">
          {summary.warnings.map((warning) => (
            <li key={warning}>{t(warning)}</li>
          ))}
        </ul>
      ) : null}

      <div className="section-gap">
        <h3>{t('Recent market movements')}</h3>
        {summary.movements.length === 0 ? (
          <p className="muted small">
            {t(
              'No cached quotes yet. Refresh market data to see recent movements. The dashboard remains usable without a provider.',
            )}
          </p>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t('Asset')}</th>
                  <th className="numeric">{t('Price')}</th>
                  <th className="numeric">{t('Change')}</th>
                  <th className="numeric">{t('Change %')}</th>
                  <th>{t('Quality')}</th>
                  <th>{t('Observed')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.movements.map((movement) => (
                  <tr key={movement.assetId}>
                    <td>
                      <button
                        type="button"
                        className="link-button left-link"
                        onClick={() => onOpenAsset(movement.assetId)}
                      >
                        {movement.assetName}
                      </button>
                      {movement.ticker ? (
                        <span className="muted tiny"> · {movement.ticker}</span>
                      ) : null}
                    </td>
                    <td className="numeric">{displayMoney(movement.price, movement.currency)}</td>
                    <td
                      className={`numeric ${Number(movement.change ?? '0') < 0 ? 'negative' : Number(movement.change ?? '0') > 0 ? 'positive' : ''}`}
                    >
                      {movement.change === null
                        ? '—'
                        : displayMoney(movement.change, movement.currency)}
                    </td>
                    <td
                      className={`numeric ${Number(movement.changePercent ?? '0') < 0 ? 'negative' : Number(movement.changePercent ?? '0') > 0 ? 'positive' : ''}`}
                    >
                      {percent(movement.changePercent)}
                    </td>
                    <td>
                      <span className={`type-badge quality-${movement.quality}`}>
                        {movement.quality}
                      </span>
                    </td>
                    <td className="tiny">{movement.asOf.replace('T', ' ').slice(0, 16)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
