import type {
  NetWorthGroup,
  NetWorthSummary,
  PortfolioEvolutionPoint,
} from '../../shared/finance-contracts';
import { displayMoney } from '../format';
import { useI18n, type Translate } from '../i18n';
import { AllocationBars, LineChart } from './Charts';

interface PortfolioChartsProps {
  netWorth: NetWorthSummary;
  evolution: PortfolioEvolutionPoint[];
  baseCurrency: string;
}

function barItems(groups: NetWorthGroup[], currency: string, t: Translate) {
  return groups.map((group) => ({
    key: group.key,
    label: group.label,
    value: Number(group.baseValue),
    display: displayMoney(group.baseValue, currency),
    note:
      group.unpricedCount > 0 ? (
        <span>
          · {group.unpricedCount} {t('unpriced')}
        </span>
      ) : undefined,
  }));
}

/**
 * Simple charts built from existing derived projections. The evolution line uses
 * only recorded valuation dates; no missing date is interpolated or invented.
 */
export function PortfolioCharts({ netWorth, evolution, baseCurrency }: PortfolioChartsProps) {
  const { t, locale } = useI18n();
  const evolutionPoints = evolution.map((point) => ({
    label: point.date,
    value: Number(point.totalBaseValue),
  }));

  return (
    <section className="card card-wide section-gap" aria-labelledby="charts-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t('Derived projection')}</p>
          <h2 id="charts-title">{t('Portfolio charts')}</h2>
        </div>
        <span className="status-pill">
          {t('Base')} {baseCurrency}
        </span>
      </div>
      <p className="muted small">
        {t(
          'Charts reuse the same ledger, valuation and net-worth calculations as the tables. Missing values stay missing; no historical point is manufactured.',
        )}
      </p>

      <div className="chart-grid section-gap">
        <div className="chart-block chart-block-wide">
          <h3>{t('Portfolio value evolution')}</h3>
          <p className="muted tiny">
            {t(
              'Total at each recorded valuation date. Unpriced positions are excluded from the value.',
            )}
          </p>
          <LineChart
            ariaLabel={t('Portfolio value evolution')}
            points={evolutionPoints}
            formatValue={(value) => `${Math.round(value).toLocaleString(locale)} ${baseCurrency}`}
            emptyMessage={t('Record at least two valuations to see an evolution line.')}
          />
        </div>

        <div className="chart-block">
          <h3>{t('Asset allocation')}</h3>
          <p className="muted tiny">{t('Share of priced net worth by wealth category.')}</p>
          <AllocationBars
            items={barItems(netWorth.byCategory, baseCurrency, t)}
            emptyMessage={t('No priced assets yet.')}
          />
        </div>

        <div className="chart-block">
          <h3>{t('Distribution by asset class')}</h3>
          <p className="muted tiny">{t('Priced value grouped by detailed asset type.')}</p>
          <AllocationBars
            items={barItems(netWorth.byAssetType, baseCurrency, t)}
            emptyMessage={t('No priced assets yet.')}
          />
        </div>

        <div className="chart-block">
          <h3>{t('Distribution by account')}</h3>
          <p className="muted tiny">
            {t('Priced value grouped by financial account or external source.')}
          </p>
          <AllocationBars
            items={barItems(netWorth.byAccount, baseCurrency, t)}
            emptyMessage={t('No priced components yet.')}
          />
        </div>

        <div className="chart-block">
          <h3>{t('Distribution by currency')}</h3>
          <p className="muted tiny">
            {t('Base-converted value grouped by the currency the component was recorded in.')}
          </p>
          <AllocationBars
            items={barItems(netWorth.byCurrency, baseCurrency, t)}
            emptyMessage={t('No priced components yet.')}
          />
        </div>
      </div>
    </section>
  );
}
