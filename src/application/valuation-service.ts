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
import type { AssetValuation } from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { toValuation } from './mappers';

export interface UpsertValuationInput {
  assetId: string;
  valuationDate: string;
  unitPrice: string;
  currency?: string;
  fxRateToBase?: string | null;
  note?: string | null;
}

function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

/**
 * Manual valuation entry. Phase 1 has no price provider, so this is the only
 * source of unrealized results; the stored FX rate preserves the historical
 * base-currency value. Re-entering the same asset/date updates the assertion.
 */
export async function upsertValuation(
  db: Database,
  userId: string,
  portfolioId: string,
  input: UpsertValuationInput,
  nowIso: string,
): Promise<AssetValuation> {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const asset = await getAsset(db, input.assetId);
  if (!asset) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }

  const valuationDate = assertIsoDate(input.valuationDate, 'valuation date');
  const currency = assertCurrency(
    (input.currency ?? asset.quoteCurrency).trim().toUpperCase(),
    'valuation currency',
  );
  if (currency !== asset.quoteCurrency) {
    throw new DomainError('CURRENCY_MISMATCH', 'A valuation must use the asset quote currency.');
  }

  const unitPrice = normaliseInputDecimal(
    input.unitPrice,
    SCALES.unitPrice,
    'valuation unit price',
  );
  if (!parseDecimal(unitPrice).isPositive()) {
    throw new DomainError('VALIDATION_ERROR', 'Valuation unit price must be positive.');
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
  const rowId = existing?.id ?? newId();
  const audit: NewAuditLogRow = {
    id: newId(),
    userId,
    action: existing ? 'valuation.update' : 'valuation.create',
    entityType: 'asset_valuation',
    entityId: rowId,
    metadata: JSON.stringify({ portfolioId, assetId: asset.id }),
    createdAt: nowIso,
  };

  const row = existing
    ? await updateValuation(
        db,
        existing.id,
        {
          unitPrice,
          currency,
          fxRateToBase,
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
          unitPrice,
          currency,
          fxRateToBase,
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
