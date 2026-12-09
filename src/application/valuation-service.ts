import { assertIsoDate } from '../domain/dates';
import { DomainError } from '../domain/errors';
import { newId } from '../domain/ids';
import { assertCurrency } from '../domain/money';
import { normaliseInputDecimal, parseDecimal, SCALES } from '../domain/money/decimal';
import type { Database } from '../infrastructure/db/client';
import {
  getAsset,
  getValuation,
  insertValuation,
  listAssets,
  listValuations,
  updateValuation,
} from '../infrastructure/db/repositories/finance-repository';
import type { NewAuditLogRow } from '../infrastructure/db/schema';
import type { AssetValuation, ValuationKind, ValuationSource } from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { toValuation } from './mappers';

export interface UpsertValuationInput {
  assetId: string;
  valuationDate: string;
  valuationKind?: ValuationKind;
  unitPrice?: string | null;
  totalValue?: string | null;
  currency?: string;
  fxRateToBase?: string | null;
  note?: string | null;
}

export interface UpsertValuationOptions {
  /** Internal provenance. The public manual endpoint always uses `manual`. */
  source?: ValuationSource;
  /** Required before a market quote may replace a manual assertion on the same date. */
  allowManualOverwrite?: boolean;
}

function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

/**
 * Manual valuation entry. Phase 1 has no price provider, so this is the only
 * source of unrealized results; the stored FX rate preserves the historical
 * base-currency value. Re-entering the same asset/date updates the assertion.
 *
 * Phase 2.2: supports unit price (quantity × price) and total value (asset-level
 * assertion for non-listed assets). Total valuations are never allocated across
 * accounts; they apply only to consolidated positions.
 */
export async function upsertValuation(
  db: Database,
  userId: string,
  portfolioId: string,
  input: UpsertValuationInput,
  nowIso: string,
  options: UpsertValuationOptions = {},
): Promise<AssetValuation> {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const asset = await getAsset(db, input.assetId);
  if (!asset) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }

  const source: ValuationSource = options.source ?? 'manual';

  const valuationDate = assertIsoDate(input.valuationDate, 'valuation date');
  const currency = assertCurrency(
    (input.currency ?? asset.quoteCurrency).trim().toUpperCase(),
    'valuation currency',
  );
  if (currency !== asset.quoteCurrency) {
    throw new DomainError('CURRENCY_MISMATCH', 'A valuation must use the asset quote currency.');
  }

  const valuationKind: ValuationKind = input.valuationKind ?? (input.totalValue ? 'total' : 'unit');
  let unitPrice: string | null = null;
  let totalValue: string | null = null;
  if (valuationKind === 'unit') {
    if (input.unitPrice === undefined || input.unitPrice === null || input.unitPrice === '') {
      throw new DomainError('VALIDATION_ERROR', 'Valuation unit price is required.');
    }
    unitPrice = normaliseInputDecimal(input.unitPrice, SCALES.unitPrice, 'valuation unit price');
    if (!parseDecimal(unitPrice).isPositive()) {
      throw new DomainError('VALIDATION_ERROR', 'Valuation unit price must be positive.');
    }
    if (input.totalValue !== undefined && input.totalValue !== null && input.totalValue !== '') {
      throw new DomainError('VALIDATION_ERROR', 'Total value is not allowed for a unit valuation.');
    }
  } else {
    if (input.totalValue === undefined || input.totalValue === null || input.totalValue === '') {
      throw new DomainError('VALIDATION_ERROR', 'Total value is required for a total valuation.');
    }
    totalValue = normaliseInputDecimal(input.totalValue, SCALES.money, 'valuation total value');
    if (!parseDecimal(totalValue).isPositive()) {
      throw new DomainError('VALIDATION_ERROR', 'Valuation total value must be positive.');
    }
    if (input.unitPrice !== undefined && input.unitPrice !== null && input.unitPrice !== '') {
      throw new DomainError('VALIDATION_ERROR', 'Unit price is not allowed for a total valuation.');
    }
  }

  const fxText = optionalText(input.fxRateToBase);
  if (currency === portfolio.baseCurrency && fxText) {
    const suppliedFx = parseDecimal(normaliseInputDecimal(fxText, SCALES.fx, 'FX rate to base'));
    if (!suppliedFx.equals(1)) {
      throw new DomainError(
        'VALIDATION_ERROR',
        'FX rate to base must be 1 when the valuation is already in the base currency.',
      );
    }
  }
  const fxRateToBase =
    currency === portfolio.baseCurrency
      ? '1'
      : fxText
        ? normaliseInputDecimal(fxText, SCALES.fx, 'FX rate to base')
        : null;
  if (fxRateToBase === null) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'A manual FX rate to the portfolio base currency is required.',
    );
  }
  if (!parseDecimal(fxRateToBase).isPositive()) {
    throw new DomainError('VALIDATION_ERROR', 'FX rate to base must be positive.');
  }

  const existing = await getValuation(db, portfolioId, asset.id, valuationDate);
  if (
    existing &&
    source === 'market' &&
    existing.source === 'manual' &&
    !options.allowManualOverwrite
  ) {
    throw new DomainError(
      'CONFLICT',
      'A manual valuation already exists for this date. Confirm overwriting it before applying a market price.',
    );
  }
  const rowId = existing?.id ?? newId();
  const audit: NewAuditLogRow = {
    id: newId(),
    userId,
    action: existing ? 'valuation.update' : 'valuation.create',
    entityType: 'asset_valuation',
    entityId: rowId,
    metadata: JSON.stringify({ portfolioId, assetId: asset.id, valuationKind, source }),
    createdAt: nowIso,
  };

  const row = existing
    ? await updateValuation(
        db,
        existing.id,
        {
          valuationKind,
          unitPrice,
          totalValue,
          currency,
          fxRateToBase,
          source,
          note: optionalText(input.note),
          updatedAt: nowIso,
        },
        audit,
      )
    : await insertValuation(
        db,
        {
          id: rowId,
          portfolioId,
          assetId: asset.id,
          valuationDate,
          valuationKind,
          unitPrice,
          totalValue,
          currency,
          fxRateToBase,
          source,
          note: optionalText(input.note),
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        audit,
      );

  if (!row) {
    throw new DomainError('NOT_FOUND', 'Valuation not found.');
  }

  return toValuation(row, asset.name);
}

export async function getValuations(
  db: Database,
  userId: string,
  portfolioId: string,
  asOf?: string,
): Promise<AssetValuation[]> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  if (asOf) {
    assertIsoDate(asOf, 'as-of date');
  }

  const rows = await listValuations(db, portfolioId, asOf);
  const names = new Map((await listAssets(db)).map((asset) => [asset.id, asset.name]));
  return rows.map((row) => toValuation(row, names.get(row.assetId) ?? null));
}
