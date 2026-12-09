import { assertIsoDate } from '../domain/dates';
import { replayLedger } from '../domain/ledger/replay';
import { normaliseDecimal, parseDecimal, SCALES, type Decimal } from '../domain/money/decimal';
import type { Database } from '../infrastructure/db/client';
import {
  listAccounts,
  listAssets,
  listTransactionsForReplay,
  listValuations,
} from '../infrastructure/db/repositories/finance-repository';
import type { FinancialAccountRow } from '../infrastructure/db/schema';
import type {
  AssetType,
  NetWorthComponent,
  NetWorthGroup,
  NetWorthSummary,
  WealthCategory,
} from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { latestValuationsByAsset, toDomainTransaction } from './mappers';

const LISTED_ASSET_TYPES = new Set<AssetType>(['stock', 'etf', 'mutual_fund', 'bond']);
const CASH_ASSET_TYPES = new Set<AssetType>(['cash', 'deposit']);
const MANUAL_ASSET_TYPES = new Set<AssetType>([
  'pension',
  'deposit',
  'physical_gold',
  'real_estate',
  'other',
  'cash',
]);

const CATEGORY_ORDER: WealthCategory[] = ['listed_investment', 'cash_and_bank', 'manual_asset'];
const CATEGORY_LABELS: Record<WealthCategory, string> = {
  listed_investment: 'Listed investments',
  cash_and_bank: 'Cash & bank balances',
  manual_asset: 'Other manually valued assets',
};

const ASSET_TYPE_LABELS: Record<string, string> = {
  stock: 'Stocks',
  etf: 'ETFs',
  mutual_fund: 'Funds',
  bond: 'Bonds',
  cash: 'Cash',
  pension: 'Pensions',
  deposit: 'Deposits',
  physical_gold: 'Physical gold',
  real_estate: 'Real estate',
  other: 'Other assets',
};

const STALE_VALUATION_DAYS = 90;

function money(value: Decimal): string {
  return normaliseDecimal(value, SCALES.money);
}

function categoryForAssetType(assetType: AssetType | null): WealthCategory {
  if (!assetType) return 'manual_asset';
  if (LISTED_ASSET_TYPES.has(assetType)) return 'listed_investment';
  if (CASH_ASSET_TYPES.has(assetType)) return 'cash_and_bank';
  return 'manual_asset';
}

function isoToUtc(value: string): number {
  const [year, month, day] = value.split('-').map(Number);
  return Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

function isStale(date: string | null, effectiveDate: string): boolean {
  if (!date) return false;
  return isoToUtc(date) < isoToUtc(effectiveDate) - STALE_VALUATION_DAYS * 24 * 60 * 60 * 1000;
}

interface GroupAccumulator {
  key: string;
  label: string;
  base: Decimal;
  pricedCount: number;
  unpricedCount: number;
}

function emptyGroup(key: string, label: string): GroupAccumulator {
  return { key, label, base: parseDecimal('0'), pricedCount: 0, unpricedCount: 0 };
}

function addToGroup(
  groups: Map<string, GroupAccumulator>,
  key: string,
  label: string,
  component: NetWorthComponent,
): void {
  let group = groups.get(key);
  if (!group) {
    group = emptyGroup(key, label);
    groups.set(key, group);
  }
  if (component.priced && component.baseValue !== null) {
    group.base = group.base.plus(parseDecimal(component.baseValue));
    group.pricedCount += 1;
  } else {
    group.unpricedCount += 1;
  }
}

function serialiseGroups(
  groups: Map<string, GroupAccumulator>,
  compare?: (left: GroupAccumulator, right: GroupAccumulator) => number,
): NetWorthGroup[] {
  const values = [...groups.values()];
  if (compare) {
    values.sort(compare);
  }
  return values.map((group) => ({
    key: group.key,
    label: group.label,
    baseValue: money(group.base),
    pricedCount: group.pricedCount,
    unpricedCount: group.unpricedCount,
  }));
}

function accountGroup(component: NetWorthComponent): { key: string; label: string } {
  if (component.accountId) {
    const name = component.accountName ?? 'Unnamed account';
    return {
      key: component.accountId,
      label: component.institution ? `${name} · ${component.institution}` : name,
    };
  }
  if (component.source === 'valuation') {
    return { key: '__external__', label: 'External / no account' };
  }
  if (!component.priced) {
    return { key: '__unpriced__', label: 'Unpriced positions' };
  }
  return { key: '__consolidated__', label: 'Consolidated (asset-level)' };
}

function accountMeta(
  accountId: string | null,
  accounts: Map<string, FinancialAccountRow>,
): { accountName: string | null; institution: string | null } {
  if (!accountId) {
    return { accountName: null, institution: null };
  }
  const account = accounts.get(accountId);
  return { accountName: account?.name ?? null, institution: account?.institution ?? null };
}

/**
 * Global wealth is a read-only projection over the same ledger replay plus the
 * existing manual valuation model. It never persists a second wealth record.
 *
 * A ledger position is valued once, through its latest valuation. An asset-level
 * valuation is only picked up as an external asset when that asset has no ledger
 * position at all, so a holding cannot be counted both as a position and as a
 * manual valuation. Cash is always the derived ledger cash, never a copy of it.
 */
export async function getNetWorthSummary(
  db: Database,
  userId: string,
  portfolioId: string,
  asOf?: string,
): Promise<NetWorthSummary> {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  if (asOf) {
    assertIsoDate(asOf, 'as-of date');
  }
  const effectiveDate = asOf ?? new Date().toISOString().slice(0, 10);

  const rows = await listTransactionsForReplay(db, portfolioId, asOf);
  const assets = await listAssets(db);
  const accounts = await listAccounts(db, portfolioId);
  const valuations = await listValuations(db, portfolioId, asOf);
  const latestValuations = latestValuationsByAsset(valuations);
  const result = replayLedger(rows.map(toDomainTransaction), { valuations: latestValuations });

  const assetById = new Map(assets.map((asset) => [asset.id, asset]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const accountPositionsByAsset = new Map<string, typeof result.accountPositions>();
  for (const position of result.accountPositions) {
    if (!parseDecimal(position.quantity).isPositive()) {
      continue;
    }
    const list = accountPositionsByAsset.get(position.assetId) ?? [];
    list.push(position);
    accountPositionsByAsset.set(position.assetId, list);
  }

  const components: NetWorthComponent[] = [];
  const warnings = new Set(result.warnings);

  for (const position of result.positions) {
    if (!parseDecimal(position.quantity).isPositive()) {
      continue;
    }
    const asset = assetById.get(position.assetId);
    const assetType = (asset?.assetType as AssetType | undefined) ?? null;
    const category = categoryForAssetType(assetType);
    const unrealized = position.unrealizedResult;
    const baseUnrealized = position.baseUnrealizedResult;
    const priced = position.valuation !== null && unrealized !== null && baseUnrealized !== null;

    if (priced && position.valuation?.kind === 'unit') {
      const perAccount = accountPositionsByAsset.get(position.assetId) ?? [];
      const accountComponents = perAccount.flatMap((accountPosition) => {
        const accountUnrealized = accountPosition.unrealizedResult;
        const accountBaseUnrealized = accountPosition.baseUnrealizedResult;
        if (accountUnrealized === null || accountBaseUnrealized === null) {
          return [];
        }
        const meta = accountMeta(accountPosition.accountId, accountById);
        return [
          {
            id: `position:${position.assetId}:${accountPosition.accountId ?? 'portfolio'}`,
            source: 'position' as const,
            category,
            assetId: position.assetId,
            assetName: asset?.name ?? null,
            assetType,
            accountId: accountPosition.accountId,
            accountName: meta.accountName,
            institution: meta.institution,
            currency: position.currency,
            quantity: accountPosition.quantity,
            unitPrice: position.valuation?.unitPrice ?? null,
            valuationKind: position.valuation?.kind ?? null,
            valuationDate: position.valuation?.asOf ?? null,
            value: money(parseDecimal(accountPosition.remainingFifoCost).plus(accountUnrealized)),
            baseValue: money(
              parseDecimal(accountPosition.baseRemainingFifoCost).plus(accountBaseUnrealized),
            ),
            priced: true,
            stale: isStale(position.valuation?.asOf ?? null, effectiveDate),
            note: null,
          },
        ];
      });

      if (accountComponents.length > 0) {
        components.push(...accountComponents);
        continue;
      }
    }

    if (priced && unrealized !== null && baseUnrealized !== null) {
      components.push({
        id: `position:${position.assetId}`,
        source: 'position',
        category,
        assetId: position.assetId,
        assetName: asset?.name ?? null,
        assetType,
        accountId: null,
        accountName: 'Consolidated',
        institution: null,
        currency: position.currency,
        quantity: position.quantity,
        unitPrice: position.valuation?.unitPrice ?? null,
        valuationKind: position.valuation?.kind ?? null,
        valuationDate: position.valuation?.asOf ?? null,
        value: money(parseDecimal(position.remainingFifoCost).plus(unrealized)),
        baseValue: money(parseDecimal(position.baseRemainingFifoCost).plus(baseUnrealized)),
        priced: true,
        stale: isStale(position.valuation?.asOf ?? null, effectiveDate),
        note:
          position.valuation?.kind === 'total'
            ? 'Asset-level total value; not allocated across accounts.'
            : null,
      });
      continue;
    }

    components.push({
      id: `position:${position.assetId}:unpriced`,
      source: 'position',
      category,
      assetId: position.assetId,
      assetName: asset?.name ?? null,
      assetType,
      accountId: null,
      accountName: null,
      institution: null,
      currency: position.currency,
      quantity: position.quantity,
      unitPrice: null,
      valuationKind: null,
      valuationDate: null,
      value: null,
      baseValue: null,
      priced: false,
      stale: false,
      note: 'No current valuation recorded for this position.',
    });
  }

  for (const bucket of result.cash) {
    if (parseDecimal(bucket.balance).isZero()) {
      continue;
    }
    const meta = accountMeta(bucket.accountId, accountById);
    components.push({
      id: `cash:${bucket.accountId}:${bucket.currency}`,
      source: 'cash',
      category: 'cash_and_bank',
      assetId: null,
      assetName: null,
      assetType: 'cash',
      accountId: bucket.accountId,
      accountName: meta.accountName,
      institution: meta.institution,
      currency: bucket.currency,
      quantity: null,
      unitPrice: null,
      valuationKind: null,
      valuationDate: null,
      value: bucket.balance,
      baseValue: bucket.baseCostBasis,
      priced: true,
      stale: false,
      note: 'Derived from ledger cash movements; base value uses the stored historical FX cost basis.',
    });
  }

  const positionAssetIds = new Set(result.positions.map((position) => position.assetId));
  for (const asset of assets) {
    if (positionAssetIds.has(asset.id)) {
      continue;
    }
    const valuation = latestValuations[asset.id];
    if (!valuation) {
      // An external asset the user explicitly declared as manually valued should
      // still appear, unpriced, instead of being silently treated as zero.
      if (asset.isManualValuation || MANUAL_ASSET_TYPES.has(asset.assetType as AssetType)) {
        const assetType = asset.assetType as AssetType;
        components.push({
          id: `valuation:${asset.id}:unpriced`,
          source: 'valuation',
          category: categoryForAssetType(assetType),
          assetId: asset.id,
          assetName: asset.name,
          assetType,
          accountId: null,
          accountName: null,
          institution: null,
          currency: asset.quoteCurrency,
          quantity: null,
          unitPrice: null,
          valuationKind: null,
          valuationDate: null,
          value: null,
          baseValue: null,
          priced: false,
          stale: false,
          note: 'No current valuation recorded for this asset.',
        });
      }
      continue;
    }
    const assetType = asset.assetType as AssetType;
    const category = categoryForAssetType(assetType);

    if (valuation.kind === 'total') {
      if (!valuation.totalValue) {
        continue;
      }
      const total = parseDecimal(valuation.totalValue);
      components.push({
        id: `valuation:${asset.id}`,
        source: 'valuation',
        category,
        assetId: asset.id,
        assetName: asset.name,
        assetType,
        accountId: null,
        accountName: null,
        institution: null,
        currency: valuation.currency,
        quantity: null,
        unitPrice: null,
        valuationKind: 'total',
        valuationDate: valuation.asOf,
        value: money(total),
        baseValue: money(total.times(parseDecimal(valuation.fxRateToBase))),
        priced: true,
        stale: isStale(valuation.asOf, effectiveDate),
        note: 'Manual total value; no ledger transaction required.',
      });
      continue;
    }

    components.push({
      id: `valuation:${asset.id}`,
      source: 'valuation',
      category,
      assetId: asset.id,
      assetName: asset.name,
      assetType,
      accountId: null,
      accountName: null,
      institution: null,
      currency: valuation.currency,
      quantity: null,
      unitPrice: valuation.unitPrice,
      valuationKind: 'unit',
      valuationDate: valuation.asOf,
      value: null,
      baseValue: null,
      priced: false,
      stale: isStale(valuation.asOf, effectiveDate),
      note: 'A unit valuation needs a quantity; record a total value instead.',
    });
    warnings.add(
      `Asset "${asset.name}" has a unit valuation but no ledger quantity; record a total value.`,
    );
  }

  components.sort(
    (left, right) =>
      CATEGORY_ORDER.indexOf(left.category) - CATEGORY_ORDER.indexOf(right.category) ||
      (left.accountName ?? '').localeCompare(right.accountName ?? '') ||
      (left.assetName ?? '').localeCompare(right.assetName ?? '') ||
      left.id.localeCompare(right.id),
  );

  const byCategory = new Map<string, GroupAccumulator>();
  for (const category of CATEGORY_ORDER) {
    byCategory.set(category, emptyGroup(category, CATEGORY_LABELS[category]));
  }
  const byAssetType = new Map<string, GroupAccumulator>();
  const byAccount = new Map<string, GroupAccumulator>();
  const byCurrency = new Map<string, GroupAccumulator>();

  let totalBase = parseDecimal('0');
  let pricedCount = 0;
  let unpricedCount = 0;

  for (const component of components) {
    if (component.priced && component.baseValue !== null) {
      totalBase = totalBase.plus(parseDecimal(component.baseValue));
      pricedCount += 1;
    } else {
      unpricedCount += 1;
    }

    addToGroup(byCategory, component.category, CATEGORY_LABELS[component.category], component);
    const assetType = component.assetType ?? 'other';
    addToGroup(byAssetType, assetType, ASSET_TYPE_LABELS[assetType] ?? assetType, component);
    const account = accountGroup(component);
    addToGroup(byAccount, account.key, account.label, component);
    addToGroup(byCurrency, component.currency, component.currency, component);
  }

  return {
    baseCurrency: portfolio.baseCurrency,
    asOf: effectiveDate,
    totalBaseValue: money(totalBase),
    pricedCount,
    unpricedCount,
    byCategory: serialiseGroups(byCategory),
    byAssetType: serialiseGroups(byAssetType, (left, right) =>
      left.label.localeCompare(right.label),
    ),
    byAccount: serialiseGroups(byAccount, (left, right) => left.label.localeCompare(right.label)),
    byCurrency: serialiseGroups(byCurrency, (left, right) => left.key.localeCompare(right.key)),
    components,
    warnings: [...warnings],
  };
}
