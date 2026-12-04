import { DomainError } from '../domain/errors';
import { newId } from '../domain/ids';
import { assertCurrency } from '../domain/money';
import type { Database } from '../infrastructure/db/client';
import {
  findAssetByIsin,
  getAsset,
  insertAsset,
  insertAudit,
  listAssets,
  updateAsset,
} from '../infrastructure/db/repositories/finance-repository';
import type { AssetType } from '../shared/finance-contracts';
import { ASSET_TYPES } from '../shared/finance-contracts';
import { toAsset } from './mappers';

export interface CreateAssetInput {
  name: string;
  assetType: AssetType;
  ticker?: string | null;
  isin?: string | null;
  market?: string | null;
  country?: string | null;
  quoteCurrency?: string;
  sector?: string | null;
  industry?: string | null;
  isManualValuation?: boolean;
  notes?: string | null;
}

export interface UpdateAssetInput {
  name?: string;
  assetType?: AssetType;
  ticker?: string | null;
  isin?: string | null;
  market?: string | null;
  country?: string | null;
  quoteCurrency?: string;
  sector?: string | null;
  industry?: string | null;
  isManualValuation?: boolean;
  isActive?: boolean;
  notes?: string | null;
}

function requireName(value: string | undefined): string {
  const name = value?.trim();
  if (!name) {
    throw new DomainError('VALIDATION_ERROR', 'Asset name is required.');
  }
  if (name.length > 160) {
    throw new DomainError('VALIDATION_ERROR', 'Asset name is too long.');
  }
  return name;
}

function assertAssetType(value: string): asserts value is AssetType {
  if (!(ASSET_TYPES as readonly string[]).includes(value)) {
    throw new DomainError('VALIDATION_ERROR', 'Unsupported asset type.');
  }
}

function optionalUpper(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text.toUpperCase() : null;
}

function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function normaliseIsin(value: string | null | undefined): string | null {
  const isin = optionalUpper(value);
  if (isin && !/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/u.test(isin)) {
    throw new DomainError('VALIDATION_ERROR', 'ISIN must be a 12-character identifier.');
  }
  return isin;
}

function normaliseCountry(value: string | null | undefined): string | null {
  const country = optionalUpper(value);
  if (country && !/^[A-Z]{2}$/u.test(country)) {
    throw new DomainError('VALIDATION_ERROR', 'Country must be a two-letter code.');
  }
  return country;
}

async function assertIsinAvailable(
  db: Database,
  isin: string | null,
  excludeAssetId?: string,
): Promise<void> {
  if (!isin) {
    return;
  }
  const existing = await findAssetByIsin(db, isin);
  if (existing && existing.id !== excludeAssetId) {
    throw new DomainError('CONFLICT', 'An asset with this ISIN already exists.');
  }
}

export async function getAssets(db: Database) {
  return (await listAssets(db)).map(toAsset);
}

export async function createAsset(
  db: Database,
  userId: string,
  input: CreateAssetInput,
  nowIso: string,
) {
  assertAssetType(input.assetType);
  const isin = normaliseIsin(input.isin);
  await assertIsinAvailable(db, isin);

  const row = await insertAsset(db, {
    id: newId(),
    name: requireName(input.name),
    assetType: input.assetType,
    ticker: optionalUpper(input.ticker),
    isin,
    market: optionalUpper(input.market),
    country: normaliseCountry(input.country),
    quoteCurrency: assertCurrency(
      (input.quoteCurrency ?? 'EUR').trim().toUpperCase(),
      'quote currency',
    ),
    sector: optionalText(input.sector),
    industry: optionalText(input.industry),
    isManualValuation: input.isManualValuation ?? false,
    isActive: true,
    notes: optionalText(input.notes),
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await insertAudit(db, {
    id: newId(),
    userId,
    action: 'asset.create',
    entityType: 'asset',
    entityId: row.id,
    metadata: null,
    createdAt: nowIso,
  });

  return toAsset(row);
}

export async function editAsset(
  db: Database,
  userId: string,
  assetId: string,
  input: UpdateAssetInput,
  nowIso: string,
) {
  const existing = await getAsset(db, assetId);
  if (!existing) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }

  const values: {
    name?: string;
    assetType?: AssetType;
    ticker?: string | null;
    isin?: string | null;
    market?: string | null;
    country?: string | null;
    quoteCurrency?: string;
    sector?: string | null;
    industry?: string | null;
    isManualValuation?: boolean;
    isActive?: boolean;
    notes?: string | null;
    updatedAt: string;
  } = { updatedAt: nowIso };

  if (input.name !== undefined) {
    values.name = requireName(input.name);
  }
  if (input.assetType !== undefined) {
    assertAssetType(input.assetType);
    values.assetType = input.assetType;
  }
  if (input.isin !== undefined) {
    values.isin = normaliseIsin(input.isin);
    await assertIsinAvailable(db, values.isin, assetId);
  }
  if (input.ticker !== undefined) {
    values.ticker = optionalUpper(input.ticker);
  }
  if (input.market !== undefined) {
    values.market = optionalUpper(input.market);
  }
  if (input.country !== undefined) {
    values.country = normaliseCountry(input.country);
  }
  if (input.quoteCurrency !== undefined) {
    values.quoteCurrency = assertCurrency(
      input.quoteCurrency.trim().toUpperCase(),
      'quote currency',
    );
  }
  if (input.sector !== undefined) {
    values.sector = optionalText(input.sector);
  }
  if (input.industry !== undefined) {
    values.industry = optionalText(input.industry);
  }
  if (input.isManualValuation !== undefined) {
    values.isManualValuation = input.isManualValuation;
  }
  if (input.isActive !== undefined) {
    values.isActive = input.isActive;
  }
  if (input.notes !== undefined) {
    values.notes = optionalText(input.notes);
  }

  const row = await updateAsset(db, assetId, values);
  if (!row) {
    throw new DomainError('NOT_FOUND', 'Asset not found.');
  }

  await insertAudit(db, {
    id: newId(),
    userId,
    action: 'asset.update',
    entityType: 'asset',
    entityId: assetId,
    metadata: null,
    createdAt: nowIso,
  });

  return toAsset(row);
}
