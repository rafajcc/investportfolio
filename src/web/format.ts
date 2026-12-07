import { formatDecimal, SCALES } from '../domain/money/decimal';

/**
 * Dashboard money rendering. Uses the domain half-up formatter so the UI rounds
 * exactly like the ledger (1.005 becomes 1.01) and only adds grouping, sign and
 * currency decoration.
 */
export function displayMoney(value: string | null | undefined, currency: string): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  const formatted = formatDecimal(value, SCALES.displayMoney);
  const negative = formatted.startsWith('-');
  const unsigned = negative ? formatted.slice(1) : formatted;
  const [integer = '0', fraction = ''] = unsigned.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/gu, ',');
  const decimals = fraction.padEnd(SCALES.displayMoney, '0');
  return `${negative ? '−' : ''}${grouped}.${decimals} ${currency}`;
}
