import type {
  NetWorthGroup,
  NetWorthSummary,
  PortfolioEvolutionPoint,
} from '../../shared/finance-contracts';
import { displayMoney } from '../format';
import { AllocationBars, LineChart } from './Charts';

interface PortfolioChartsProps {
  netWorth: NetWorthSummary;
  evolution: PortfolioEvolutionPoint[];
  baseCurrency: string;
}

function barItems(groups: NetWorthGroup[], currency: string) {
  return groups.map((group) => ({
    key: group.key,
    label: group.label,
    value: Number(group.baseValue),
    display: displayMoney(group.baseValue, currency),
    note: group.unpricedCount > 0 ? <span>· {group.unpricedCount} unpriced</span> : undefined,
  }));
}

/**
 * Simple charts built from existing derived projections. The evolution line uses
 * only recorded valuation dates; no missing date is interpolated or invented.
 */
export function PortfolioCharts({ netWorth, evolution, baseCurrency }: PortfolioChartsProps) {
  const evolutionPoints = evolution.map((point) => ({
    label: point.date,
    value: Number(point.totalBaseValue),
  }));

  return (
    <section className="card card-wide section-gap" aria-labelledby="charts-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">Derived projection</p>
          <h2 id="charts-title">Portfolio charts</h2>
        </div>
        <span className="status-pill">Base {baseCurrency}</span>
      </div>
      <p className="muted small">
        Charts reuse the same ledger, valuation and net-worth calculations as the tables. Missing
        values stay missing; no historical point is manufactured.
      </p>

      <div className="chart-grid section-gap">
        <div className="chart-block chart-block-wide">
          <h3>Portfolio value evolution</h3>
          <p className="muted tiny">
            Total at each recorded valuation date. Unpriced positions are excluded from the value.
          </p>
          <LineChart
            ariaLabel="Portfolio value evolution"
            points={evolutionPoints}
            formatValue={(value) => `${Math.round(value).toLocaleString('en-US')} ${baseCurrency}`}
            emptyMessage="Record at least two valuations to see an evolution line."
          />
        </div>

        <div className="chart-block">
          <h3>Asset allocation</h3>
          <p className="muted tiny">Share of priced net worth by wealth category.</p>
          <AllocationBars
            items={barItems(netWorth.byCategory, baseCurrency)}
            emptyMessage="No priced assets yet."
          />
        </div>

        <div className="chart-block">
          <h3>Distribution by asset class</h3>
          <p className="muted tiny">Priced value grouped by detailed asset type.</p>
          <AllocationBars
            items={barItems(netWorth.byAssetType, baseCurrency)}
            emptyMessage="No priced assets yet."
          />
        </div>

        <div className="chart-block">
          <h3>Distribution by account</h3>
          <p className="muted tiny">
            Priced value grouped by financial account or external source.
          </p>
          <AllocationBars
            items={barItems(netWorth.byAccount, baseCurrency)}
            emptyMessage="No priced components yet."
          />
        </div>

        <div className="chart-block">
          <h3>Distribution by currency</h3>
          <p className="muted tiny">
            Base-converted value grouped by the currency the component was recorded in.
          </p>
          <AllocationBars
            items={barItems(netWorth.byCurrency, baseCurrency)}
            emptyMessage="No priced components yet."
          />
        </div>
      </div>
    </section>
  );
}
