import { DomainError } from '../domain/errors';
import { MAX_TRANSACTIONS_INLINE } from '../domain/ledger/limits';
import { normaliseDecimal, parseDecimal, SCALES, type Decimal } from '../domain/money/decimal';
import type { Database } from '../infrastructure/db/client';
import {
  listAccounts,
  listAssets,
  listDividendCorrections,
  listDividendTransactions,
} from '../infrastructure/db/repositories/finance-repository';
import type { TransactionRow } from '../infrastructure/db/schema';
import type {
  DividendBreakdownGroup,
  DividendEntry,
  DividendSummary,
  DividendTotals,
} from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';

interface WorkingTotals {
  gross: Decimal;
  withholding: Decimal;
  taxes: Decimal;
  commission: Decimal;
  correction: Decimal;
  net: Decimal;
  count: number;
  correctedCount: number;
}

interface WorkingGroup {
  key: string;
  label: string;
  totals: WorkingTotals;
}

function zero(): Decimal {
  return parseDecimal('0');
}

function emptyTotals(): WorkingTotals {
  return {
    gross: zero(),
    withholding: zero(),
    taxes: zero(),
    commission: zero(),
    correction: zero(),
    net: zero(),
    count: 0,
    correctedCount: 0,
  };
}

function money(value: Decimal): string {
  return normaliseDecimal(value, SCALES.money);
}

function baseAmount(row: TransactionRow, value: string): Decimal {
  return parseDecimal(value).times(parseDecimal(row.fxRateToBase));
}

function serialiseTotals(totals: WorkingTotals): DividendTotals {
  return {
    grossAmount: money(totals.gross),
    withholdingTax: money(totals.withholding),
    taxes: money(totals.taxes),
    commission: money(totals.commission),
    deductions: money(totals.withholding.plus(totals.taxes).plus(totals.commission)),
    correctionAmount: money(totals.correction),
    netAmount: money(totals.net),
    count: totals.count,
    correctedCount: totals.correctedCount,
  };
}

function accumulate(totals: WorkingTotals, entry: DividendEntry): void {
  totals.gross = totals.gross.plus(parseDecimal(entry.baseGrossAmount));
  totals.withholding = totals.withholding.plus(parseDecimal(entry.baseWithholdingTax));
  totals.taxes = totals.taxes.plus(parseDecimal(entry.baseTaxes));
  totals.commission = totals.commission.plus(parseDecimal(entry.baseCommission));
  totals.correction = totals.correction.plus(parseDecimal(entry.baseCorrectionAmount));
  // Net is the actual cash received: recorded net plus append-only corrections.
  totals.net = totals.net
    .plus(parseDecimal(entry.baseNetAmount))
    .plus(parseDecimal(entry.baseCorrectionAmount));
  totals.count += 1;
  if (entry.correctionCount > 0) {
    totals.correctedCount += 1;
  }
}

function groupAdd(
  groups: Map<string, WorkingGroup>,
  key: string,
  label: string,
  entry: DividendEntry,
): void {
  let group = groups.get(key);
  if (!group) {
    group = { key, label, totals: emptyTotals() };
    groups.set(key, group);
  }
  accumulate(group.totals, entry);
}

function serialiseGroups(
  groups: Map<string, WorkingGroup>,
  order: 'label' | 'year-desc',
): DividendBreakdownGroup[] {
  const values = [...groups.values()];
  values.sort((left, right) =>
    order === 'year-desc'
      ? right.key.localeCompare(left.key)
      : left.label.localeCompare(right.label),
  );
  return values.map((group) => ({
    key: group.key,
    label: group.label,
    totals: serialiseTotals(group.totals),
  }));
}

/**
 * Dividend reporting is a read-only projection over the append-only ledger. It
 * never creates a second dividend ledger and never invents a split for a
 * cash-only correction: gross and deductions come from recorded components,
 * while net is the actual cash received including every correction.
 */
export async function getDividendSummary(
  db: Database,
  userId: string,
  portfolioId: string,
): Promise<DividendSummary> {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const dividends = await listDividendTransactions(db, portfolioId);
  if (dividends.length > MAX_TRANSACTIONS_INLINE) {
    throw new DomainError(
      'LIMIT_EXCEEDED',
      `A dividend summary is limited to ${MAX_TRANSACTIONS_INLINE} dividend transactions.`,
    );
  }

  const corrections = await listDividendCorrections(
    db,
    portfolioId,
    dividends.map((row) => row.id),
  );
  if (corrections.length > MAX_TRANSACTIONS_INLINE) {
    throw new DomainError(
      'LIMIT_EXCEEDED',
      `A dividend summary is limited to ${MAX_TRANSACTIONS_INLINE} correction rows.`,
    );
  }

  const assets = await listAssets(db);
  const accounts = await listAccounts(db, portfolioId);
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const correctionsByDividend = new Map<string, TransactionRow[]>();
  for (const correction of corrections) {
    if (!correction.correctionOf) continue;
    const list = correctionsByDividend.get(correction.correctionOf) ?? [];
    list.push(correction);
    correctionsByDividend.set(correction.correctionOf, list);
  }

  const ordered = [...dividends].sort(
    (left, right) =>
      right.tradeDate.localeCompare(left.tradeDate) ||
      right.createdAt.localeCompare(left.createdAt) ||
      right.id.localeCompare(left.id),
  );

  const entries: DividendEntry[] = ordered.map((row) => {
    const correctionRows = correctionsByDividend.get(row.id) ?? [];
    const rate = parseDecimal(row.fxRateToBase);
    const net = parseDecimal(row.cashEffect);
    const correction = correctionRows.reduce(
      (sum, entry) => sum.plus(parseDecimal(entry.cashEffect)),
      zero(),
    );
    const baseNet = net.times(rate);
    const baseCorrection = correctionRows.reduce(
      (sum, entry) =>
        sum.plus(parseDecimal(entry.cashEffect).times(parseDecimal(entry.fxRateToBase))),
      zero(),
    );
    const asset = row.assetId ? assetById.get(row.assetId) : undefined;

    return {
      id: row.id,
      tradeDate: row.tradeDate,
      settlementDate: row.settlementDate,
      assetId: row.assetId,
      assetName: asset?.name ?? null,
      accountId: row.accountId,
      accountName: accountById.get(row.accountId)?.name ?? null,
      currency: row.currency,
      grossAmount: row.grossAmount,
      withholdingTax: row.withholdingTax,
      taxes: row.taxes,
      commission: row.commission,
      netAmount: row.cashEffect,
      fxRateToBase: row.fxRateToBase,
      baseGrossAmount: money(baseAmount(row, row.grossAmount)),
      baseWithholdingTax: money(baseAmount(row, row.withholdingTax)),
      baseTaxes: money(baseAmount(row, row.taxes)),
      baseCommission: money(baseAmount(row, row.commission)),
      baseNetAmount: money(baseNet),
      correctionCount: correctionRows.length,
      correctionAmount: money(correction),
      baseCorrectionAmount: money(baseCorrection),
      correctedNetAmount: money(net.plus(correction)),
      baseCorrectedNetAmount: money(baseNet.plus(baseCorrection)),
      note: row.note,
    };
  });

  const totals = emptyTotals();
  const byYear = new Map<string, WorkingGroup>();
  const byAsset = new Map<string, WorkingGroup>();
  const byAccount = new Map<string, WorkingGroup>();

  for (const entry of entries) {
    accumulate(totals, entry);
    const year = entry.tradeDate.slice(0, 4);
    groupAdd(byYear, year, year, entry);
    groupAdd(byAsset, entry.assetId ?? 'unassigned', entry.assetName ?? 'Unassigned asset', entry);
    groupAdd(byAccount, entry.accountId, entry.accountName ?? 'Unnamed account', entry);
  }

  return {
    baseCurrency: portfolio.baseCurrency,
    totals: serialiseTotals(totals),
    byYear: serialiseGroups(byYear, 'year-desc'),
    byAsset: serialiseGroups(byAsset, 'label'),
    byAccount: serialiseGroups(byAccount, 'label'),
    entries,
  };
}
