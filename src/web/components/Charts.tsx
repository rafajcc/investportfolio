import type { ReactNode } from 'react';
import { useI18n } from '../i18n';
import { localizeDecimal } from '../market-format';

interface LinePoint {
  label: string;
  value: number;
}

interface LineChartProps {
  points: LinePoint[];
  height?: number;
  formatValue?: (value: number) => string;
  emptyMessage?: string;
  ariaLabel: string;
}

/**
 * Minimal dependency-free line chart. It plots only the points it is given, so a
 * caller can never imply data that does not exist.
 */
export function LineChart({
  points,
  height = 200,
  formatValue = (value) => String(value),
  emptyMessage,
  ariaLabel,
}: LineChartProps) {
  const { t } = useI18n();
  const usable = points.filter((point) => Number.isFinite(point.value));
  if (usable.length < 2) {
    return <p className="muted small chart-empty">{emptyMessage ?? t('No data to chart yet.')}</p>;
  }

  const width = 640;
  const paddingX = 28;
  const paddingY = 26;
  const values = usable.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const lower = span === 0 ? min - 1 : min;
  const upper = span === 0 ? max + 1 : max;
  const plotWidth = width - paddingX * 2;
  const plotHeight = height - paddingY * 2;

  const coordinates = usable.map((point, index) => {
    const x = paddingX + (index / (usable.length - 1)) * plotWidth;
    const y = paddingY + (1 - (point.value - lower) / (upper - lower)) * plotHeight;
    return { x, y };
  });
  const line = coordinates.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
  const area = `${paddingX},${height - paddingY} ${line} ${width - paddingX},${height - paddingY}`;
  const last = coordinates[coordinates.length - 1]!;
  const firstLabel = usable[0]!.label;
  const lastLabel = usable[usable.length - 1]!.label;

  return (
    <figure className="chart-figure">
      <svg
        className="chart-svg"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={ariaLabel}
        preserveAspectRatio="none"
      >
        <line
          x1={paddingX}
          x2={width - paddingX}
          y1={paddingY + plotHeight}
          y2={paddingY + plotHeight}
          className="chart-axis"
        />
        <line
          x1={paddingX}
          x2={width - paddingX}
          y1={paddingY}
          y2={paddingY}
          className="chart-axis"
        />
        <polygon points={area} className="chart-area" />
        <polyline points={line} className="chart-line" />
        <circle cx={last.x} cy={last.y} r="3.5" className="chart-dot" />
        <text x={paddingX} y={paddingY - 8} className="chart-text">
          {formatValue(upper)}
        </text>
        <text x={paddingX} y={paddingY + plotHeight + 16} className="chart-text">
          {formatValue(lower)}
        </text>
      </svg>
      <figcaption className="chart-caption">
        <span>{firstLabel}</span>
        <span className="muted tiny">
          {t('Latest')} {formatValue(usable[usable.length - 1]!.value)}
        </span>
        <span>{lastLabel}</span>
      </figcaption>
    </figure>
  );
}

interface BarItem {
  key: string;
  label: string;
  value: number;
  display: string;
  note?: ReactNode;
}

interface AllocationBarsProps {
  items: BarItem[];
  emptyMessage?: string;
}

/** Horizontal allocation bars using the value share of each group. */
export function AllocationBars({ items, emptyMessage }: AllocationBarsProps) {
  const { t } = useI18n();
  const positive = items.filter((item) => Number.isFinite(item.value) && item.value > 0);
  if (positive.length === 0) {
    return <p className="muted small chart-empty">{emptyMessage ?? t('Nothing to show yet.')}</p>;
  }
  const total = positive.reduce((sum, item) => sum + item.value, 0);

  return (
    <ul className="bar-list">
      {positive.map((item) => {
        const percent = total > 0 ? (item.value / total) * 100 : 0;
        return (
          <li key={item.key} className="bar-item">
            <div className="bar-label">
              <span>
                {item.label}
                {item.note ? <span className="muted tiny"> {item.note}</span> : null}
              </span>
              <span className="muted tiny">
                {item.display} · {localizeDecimal(percent.toFixed(1))}%
              </span>
            </div>
            <div className="bar-track" aria-hidden="true">
              <div className="bar-fill" style={{ width: `${Math.max(percent, 0.5)}%` }} />
            </div>
          </li>
        );
      })}
    </ul>
  );
}
