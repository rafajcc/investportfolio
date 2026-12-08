import { assertIsoDate } from '../domain/dates';
import { DomainError } from '../domain/errors';
import { newId } from '../domain/ids';
import { assertCurrency } from '../domain/money';
import { normaliseInputDecimal, parseDecimal, SCALES } from '../domain/money/decimal';
import type { Database } from '../infrastructure/db/client';
import {
  getFxRate,
  insertFxRate,
  listFxRates,
  updateFxRate,
} from '../infrastructure/db/repositories/finance-repository';
import type { NewAuditLogRow } from '../infrastructure/db/schema';
import type { FxRate } from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { toFxRate } from './mappers';

export interface UpsertFxRateInput {
  fromCurrency: string;
  toCurrency: string;
  rate: string;
  rateDate: string;
  note?: string | null;
}

function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

/**
 * Manual FX rates are reusable user input, never a market feed. Stored rate
 * values are decimal text. Historical transactions keep the rate they recorded;
 * changing a rate here affects only future entries that reuse it.
 */
export async function upsertFxRate(
  db: Database,
  userId: string,
  portfolioId: string,
  input: UpsertFxRateInput,
  nowIso: string,
): Promise<FxRate> {
  await requireOwnedPortfolio(db, portfolioId, userId);

  const fromCurrency = assertCurrency(input.fromCurrency.trim().toUpperCase(), 'source currency');
  const toCurrency = assertCurrency(input.toCurrency.trim().toUpperCase(), 'target currency');
  if (fromCurrency === toCurrency) {
    throw new DomainError('VALIDATION_ERROR', 'FX currencies must be different.');
  }
  const rateDate = assertIsoDate(input.rateDate, 'rate date');
  const rate = normaliseInputDecimal(input.rate, SCALES.fx, 'FX rate');
  if (!parseDecimal(rate).isPositive()) {
    throw new DomainError('VALIDATION_ERROR', 'FX rate must be positive.');
  }

  const existing = await getFxRate(db, portfolioId, fromCurrency, toCurrency, rateDate);
  const rowId = existing?.id ?? newId();
  const audit: NewAuditLogRow = {
    id: newId(),
    userId,
    action: existing ? 'fx_rate.update' : 'fx_rate.create',
    entityType: 'fx_rate',
    entityId: rowId,
    metadata: JSON.stringify({ portfolioId, fromCurrency, toCurrency, rateDate }),
    createdAt: nowIso,
  };
  const value = {
    rate,
    note: optionalText(input.note),
    source: 'manual',
    updatedAt: nowIso,
  };

  const row = existing
    ? await updateFxRate(db, existing.id, value, audit)
    : await insertFxRate(
        db,
        {
          id: rowId,
          portfolioId,
          fromCurrency,
          toCurrency,
          rateDate,
          ...value,
          createdAt: nowIso,
        },
        audit,
      );
  if (!row) throw new DomainError('NOT_FOUND', 'FX rate not found.');

  return toFxRate(row);
}

export async function getFxRates(
  db: Database,
  userId: string,
  portfolioId: string,
  filters: { fromCurrency?: string; toCurrency?: string } = {},
): Promise<FxRate[]> {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const rows = await listFxRates(db, portfolioId, filters);
  return rows.map(toFxRate);
}
