import { DomainError } from '../domain/errors';
import type { LedgerTransaction, TransactionType } from '../domain/ledger/types';
import { replayLedger } from '../domain/ledger/replay';
import { prepareTransaction, type TransactionInput } from '../domain/ledger/transaction';
import type { Database } from '../infrastructure/db/client';
import {
  getTransactionByExternalRef,
  listAccounts,
  listAssets,
  listTransactionsForReplay,
} from '../infrastructure/db/repositories/finance-repository';
import type { AssetRow, FinancialAccountRow } from '../infrastructure/db/schema';
import {
  CSV_IMPORT_FIELDS,
  type CsvColumnMapping,
  type CsvImportField,
  type CsvImportPreview,
  type CsvImportResult,
  type CsvImportRowResult,
  type CsvPreviewRow,
  type CsvTransactionDraft,
  type LedgerTransactionType,
} from '../shared/finance-contracts';
import { requireOwnedPortfolio } from './access';
import { toDomainTransaction } from './mappers';
import { createTransaction, type CreateTransactionInput } from './transaction-service';

type Delimiter = ',' | ';' | '\t' | '|';

const DELIMITERS: Delimiter[] = [',', ';', '\t', '|'];
const MAX_CSV_CHARACTERS = 2_000_000;
const MAX_IMPORT_ROWS = 2_000;
const SAMPLE_ROW_COUNT = 5;

const IMPORTABLE_TYPES = new Set<TransactionType>([
  'BUY',
  'SELL',
  'DIVIDEND',
  'DEPOSIT',
  'WITHDRAWAL',
  'FEE',
  'TAX',
  'FX_CONVERSION',
]);

const TYPE_ALIASES: Record<string, TransactionType> = {
  BUY: 'BUY',
  PURCHASE: 'BUY',
  BOUGHT: 'BUY',
  KAUF: 'BUY',
  COMPRA: 'BUY',
  SELL: 'SELL',
  SALE: 'SELL',
  SOLD: 'SELL',
  VERKAUF: 'SELL',
  VENTA: 'SELL',
  DIVIDEND: 'DIVIDEND',
  DIVIDENDE: 'DIVIDEND',
  DIVIDENDO: 'DIVIDEND',
  DEPOSIT: 'DEPOSIT',
  EINZAHLUNG: 'DEPOSIT',
  INGRESO: 'DEPOSIT',
  WITHDRAWAL: 'WITHDRAWAL',
  AUSZAHLUNG: 'WITHDRAWAL',
  RETIRADA: 'WITHDRAWAL',
  FEE: 'FEE',
  GEBUEHR: 'FEE',
  GEBÜHR: 'FEE',
  COMISION: 'FEE',
  COMISIÓN: 'FEE',
  TAX: 'TAX',
  STEUER: 'TAX',
  STEUERN: 'TAX',
  IMPUESTO: 'TAX',
  FX_CONVERSION: 'FX_CONVERSION',
  FX: 'FX_CONVERSION',
  CONVERSION: 'FX_CONVERSION',
  DIVISA: 'FX_CONVERSION',
};

const HEADER_ALIASES: Record<CsvImportField, string[]> = {
  tradeDate: ['date', 'trade date', 'tradedate', 'datum', 'fecha', 'data'],
  settlementDate: ['settlement date', 'settlementdate', 'settlement', 'valuta', 'value date'],
  type: ['type', 'transaction type', 'transactiontype', 'action', 'transaktionstyp', 'tipo'],
  asset: [
    'asset',
    'asset name',
    'security',
    'instrument',
    'symbol',
    'ticker',
    'isin',
    'wertpapier',
  ],
  account: ['account', 'account name', 'konto', 'depot', 'cuenta'],
  quantity: [
    'quantity',
    'qty',
    'shares',
    'units',
    'menge',
    'cantidad',
    'anzahl',
    'stück',
    'stueck',
  ],
  unitPrice: ['unit price', 'unitprice', 'price', 'price per unit', 'kurs', 'precio', 'preis'],
  grossAmount: ['gross amount', 'grossamount', 'gross', 'amount', 'betrag', 'importe', 'total'],
  commission: ['commission', 'fee', 'fees', 'gebühr', 'gebuehr', 'comision'],
  taxes: ['taxes', 'tax', 'steuern', 'impuestos'],
  withholdingTax: ['withholding tax', 'withholding', 'quellensteuer', 'retencion'],
  currency: ['currency', 'ccy', 'währung', 'waehrung', 'moneda', 'divisa'],
  fxRateToBase: ['fx rate', 'fxrate', 'exchange rate', 'wechselkurs', 'tipo de cambio'],
  fxRateDate: ['fx date', 'fx rate date', 'rate date'],
  fxTargetCurrency: ['target currency', 'to currency', 'zielwährung'],
  fxTargetAmount: ['target amount', 'to amount'],
  fxRate: ['fx conversion rate', 'conversion rate'],
  note: ['note', 'notes', 'description', 'memo', 'notiz', 'descripcion'],
  externalRef: [
    'external ref',
    'externalref',
    'reference',
    'ref',
    'transaction id',
    'order id',
    'id',
  ],
};

export interface CsvImportOptions {
  csvText: string;
  delimiter?: string;
  hasHeader?: boolean;
  mapping?: Record<string, string>;
  defaultAccountId?: string;
}

interface ParsedCsv {
  delimiter: Delimiter;
  headers: string[];
  dataRows: string[][];
}

interface DraftResult {
  draft: CsvTransactionDraft | null;
  values: Partial<Record<CsvImportField, string>>;
  errors: string[];
  asset: AssetRow | null;
  account: FinancialAccountRow | null;
  providedExternalRef: string | null;
}

function normaliseHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]+/gu, ' ').replace(/\s+/gu, ' ');
}

function detectDelimiter(text: string): Delimiter {
  const sample = text.slice(0, 20_000);
  let best: Delimiter = ',';
  let bestCount = -1;

  for (const delimiter of DELIMITERS) {
    let count = 0;
    let inQuotes = false;
    for (let index = 0; index < sample.length; index += 1) {
      const character = sample[index];
      if (character === '"') {
        if (inQuotes && sample[index + 1] === '"') {
          index += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && character === delimiter) {
        count += 1;
      } else if (!inQuotes && (character === '\n' || character === '\r') && count > 0) {
        break;
      }
    }
    if (count > bestCount) {
      bestCount = count;
      best = delimiter;
    }
  }

  return best;
}

function parseCsvRecords(text: string, delimiter: Delimiter): string[][] {
  const source = text.replace(/^\uFEFF/u, '');
  const records: string[][] = [];
  let record: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += character;
      }
      continue;
    }

    if (character === '"') {
      inQuotes = true;
    } else if (character === delimiter) {
      record.push(field.trim());
      field = '';
    } else if (character === '\n') {
      record.push(field.trim());
      field = '';
      records.push(record);
      record = [];
    } else if (character === '\r') {
      if (source[index + 1] === '\n') {
        // The following \n terminates the record.
        continue;
      }
      record.push(field.trim());
      field = '';
      records.push(record);
      record = [];
    } else {
      field += character;
    }
  }

  if (field !== '' || record.length > 0) {
    record.push(field.trim());
    records.push(record);
  }

  return records.filter((entry) => entry.some((value) => value !== ''));
}

function buildSuggestedMapping(headers: string[]): CsvColumnMapping {
  const mapping: CsvColumnMapping = {};
  const used = new Set<string>();
  for (const field of CSV_IMPORT_FIELDS) {
    const aliases = new Set(HEADER_ALIASES[field]);
    const header = headers.find(
      (candidate) => !used.has(candidate) && aliases.has(normaliseHeader(candidate)),
    );
    if (header) {
      mapping[field] = header;
      used.add(header);
    }
  }
  return mapping;
}

function parseCsv(text: string, delimiter: string | undefined, hasHeader: boolean): ParsedCsv {
  const chosen = DELIMITERS.includes(delimiter as Delimiter)
    ? (delimiter as Delimiter)
    : detectDelimiter(text);
  const records = parseCsvRecords(text, chosen);
  const first = records[0] ?? [];
  if (hasHeader) {
    return { delimiter: chosen, headers: first, dataRows: records.slice(1) };
  }
  return {
    delimiter: chosen,
    headers: first.map((_, index) => `Column ${index + 1}`),
    dataRows: records,
  };
}

function sanitiseMapping(headers: string[], mapping: Record<string, string>): CsvColumnMapping {
  const result: CsvColumnMapping = {};
  for (const field of CSV_IMPORT_FIELDS) {
    const header = mapping[field]?.trim();
    if (header && headers.includes(header)) {
      result[field] = header;
    }
  }
  return result;
}

interface ParsedDate {
  value: string | null;
  error: string | null;
}

function parseCsvDate(raw: string): ParsedDate {
  const text = raw.trim();
  if (!text) {
    return { value: null, error: null };
  }

  // Spreadsheet exports often append a time; the ledger only stores the date.
  const dateText = text.split(/[ T]/u)[0] ?? text;

  let year: number;
  let month: number;
  let day: number;
  const yearFirst = /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/u.exec(dateText);
  const dayFirst = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/u.exec(dateText);

  if (yearFirst) {
    year = Number(yearFirst[1]);
    month = Number(yearFirst[2]);
    day = Number(yearFirst[3]);
  } else if (dayFirst) {
    day = Number(dayFirst[1]);
    month = Number(dayFirst[2]);
    year = Number(dayFirst[3]);
  } else {
    return {
      value: null,
      error: 'Unrecognised date; use YYYY-MM-DD or DD/MM/YYYY.',
    };
  }

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { value: null, error: `Invalid date "${text}".` };
  }

  const pad = (value: number) => String(value).padStart(2, '0');
  return { value: `${year}-${pad(month)}-${pad(day)}`, error: null };
}

interface ParsedDecimal {
  value: string | null;
  error: string | null;
}

function parseCsvDecimal(raw: string): ParsedDecimal {
  let text = raw.trim();
  if (!text) {
    return { value: null, error: null };
  }

  text = text.replace(/[\s\u00A0\u202F']/gu, '');
  let negative = false;
  if (text.startsWith('(') && text.endsWith(')')) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith('-')) {
    negative = !negative;
    text = text.slice(1);
  } else if (text.startsWith('+')) {
    text = text.slice(1);
  }
  if (text.endsWith('-')) {
    negative = !negative;
    text = text.slice(0, -1);
  }

  const bare = text.replace(/[^\d.,]/gu, '');
  if (!bare || /[+-]/u.test(text)) {
    return { value: null, error: `Invalid number "${raw}".` };
  }
  if (!/^[\d.,]+$/u.test(text)) {
    return { value: null, error: `Invalid number "${raw}".` };
  }

  const commaCount = (bare.match(/,/gu) ?? []).length;
  const dotCount = (bare.match(/\./gu) ?? []).length;
  let decimalSeparator: ',' | '.' | null = null;

  if (commaCount > 0 && dotCount > 0) {
    decimalSeparator = bare.lastIndexOf(',') > bare.lastIndexOf('.') ? ',' : '.';
  } else if (commaCount > 0) {
    decimalSeparator = commaCount === 1 ? ',' : null;
  } else if (dotCount > 0) {
    decimalSeparator = dotCount === 1 ? '.' : null;
  }

  let integerPart = bare;
  let fractionPart = '';
  if (decimalSeparator) {
    const index = bare.lastIndexOf(decimalSeparator);
    integerPart = bare.slice(0, index);
    fractionPart = bare.slice(index + 1);
    if (!/^\d+$/u.test(fractionPart)) {
      return { value: null, error: `Invalid number "${raw}".` };
    }
  }
  integerPart = integerPart.replace(/[.,]/gu, '');
  if (integerPart === '') {
    integerPart = '0';
  }
  if (!/^\d+$/u.test(integerPart)) {
    return { value: null, error: `Invalid number "${raw}".` };
  }
  integerPart = integerPart.replace(/^0+(?=\d)/u, '');

  return {
    value: `${negative ? '-' : ''}${integerPart}${fractionPart ? `.${fractionPart}` : ''}`,
    error: null,
  };
}

function resolveAsset(value: string, assets: AssetRow[]): AssetRow | string {
  const text = value.trim();
  if (!text) {
    return 'An asset is required for this transaction type.';
  }
  const byId = assets.find((asset) => asset.id === text);
  if (byId) {
    return byId;
  }
  const needle = text.toLowerCase();
  const matches = assets.filter(
    (asset) =>
      asset.isin?.toLowerCase() === needle ||
      asset.ticker?.toLowerCase() === needle ||
      asset.name.toLowerCase() === needle,
  );
  if (matches.length === 0) {
    return `Unknown asset "${text}"; add it to the asset catalogue first.`;
  }
  if (matches.length > 1) {
    return `Asset "${text}" is ambiguous; use its id, ISIN or ticker.`;
  }
  return matches[0]!;
}

function resolveAccount(
  value: string,
  accounts: FinancialAccountRow[],
): FinancialAccountRow | string {
  const text = value.trim();
  if (!text) {
    return 'An account is required; choose a default account or map an account column.';
  }
  const byId = accounts.find((account) => account.id === text);
  if (byId) {
    return byId;
  }
  const needle = text.toLowerCase();
  const matches = accounts.filter(
    (account) =>
      account.name.toLowerCase() === needle || account.externalRef?.toLowerCase() === needle,
  );
  if (matches.length === 0) {
    return `Unknown account "${text}" in this portfolio.`;
  }
  if (matches.length > 1) {
    return `Account "${text}" is ambiguous; use its id.`;
  }
  return matches[0]!;
}

function hashSource(draft: CsvTransactionDraft, portfolioId: string, providedRef: string | null) {
  return JSON.stringify([
    portfolioId,
    draft.type,
    draft.tradeDate,
    draft.settlementDate,
    draft.accountId,
    draft.assetId,
    draft.quantity,
    draft.unitPrice,
    draft.grossAmount,
    draft.commission,
    draft.taxes,
    draft.withholdingTax,
    draft.currency,
    draft.fxRateToBase,
    draft.fxRateDate,
    draft.fxTargetCurrency,
    draft.fxTargetAmount,
    draft.fxRate,
    draft.note,
    providedRef,
  ]);
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function buildExternalRef(
  draft: CsvTransactionDraft,
  portfolioId: string,
  providedRef: string | null,
): Promise<string> {
  const hash = await sha256Hex(hashSource(draft, portfolioId, providedRef));
  if (!providedRef) {
    return `csv:${hash.slice(0, 24)}`;
  }
  const safe = providedRef.replace(/[^A-Za-z0-9._-]+/gu, '_').slice(0, 120);
  return `csv:${safe}:${hash.slice(0, 16)}`;
}

function rawValue(
  row: string[],
  headers: string[],
  mapping: CsvColumnMapping,
  field: CsvImportField,
): string | null {
  const header = mapping[field];
  if (!header) {
    return null;
  }
  const index = headers.indexOf(header);
  if (index < 0) {
    return null;
  }
  return row[index] ?? '';
}

function buildDraft(
  row: string[],
  headers: string[],
  mapping: CsvColumnMapping,
  assets: AssetRow[],
  accounts: FinancialAccountRow[],
  defaultAccountId: string | undefined,
  baseCurrency: string,
): DraftResult {
  const errors: string[] = [];
  const values: Partial<Record<CsvImportField, string>> = {};
  for (const field of CSV_IMPORT_FIELDS) {
    const value = rawValue(row, headers, mapping, field);
    if (value !== null) {
      values[field] = value;
    }
  }

  const typeText = (rawValue(row, headers, mapping, 'type') ?? '').trim().toUpperCase();
  const resolvedType = TYPE_ALIASES[typeText] ?? null;
  if (!typeText) {
    errors.push('Transaction type is required.');
  } else if (typeText === 'ADJUSTMENT') {
    errors.push('ADJUSTMENT rows are not supported; use the correction workflow instead.');
  } else if (!resolvedType || !IMPORTABLE_TYPES.has(resolvedType)) {
    errors.push(
      `Unsupported transaction type "${typeText}". Use BUY, SELL, DIVIDEND, DEPOSIT, WITHDRAWAL, FEE, TAX or FX_CONVERSION.`,
    );
  }

  const dateResult = parseCsvDate(rawValue(row, headers, mapping, 'tradeDate') ?? '');
  if (dateResult.error) {
    errors.push(dateResult.error);
  } else if (!dateResult.value) {
    errors.push('Trade date is required.');
  }

  const settlementResult = parseCsvDate(rawValue(row, headers, mapping, 'settlementDate') ?? '');
  if (settlementResult.error) {
    errors.push(settlementResult.error);
  }

  const fxDateResult = parseCsvDate(rawValue(row, headers, mapping, 'fxRateDate') ?? '');
  if (fxDateResult.error) {
    errors.push(fxDateResult.error);
  }

  const accountText =
    (rawValue(row, headers, mapping, 'account') ?? '').trim() || (defaultAccountId ?? '');
  const accountResult = resolveAccount(accountText, accounts);
  let account: FinancialAccountRow | null = null;
  if (typeof accountResult === 'string') {
    errors.push(accountResult);
  } else {
    account = accountResult;
    if (account.isArchived) {
      errors.push(`Account "${account.name}" is archived.`);
    }
  }

  const assetText = (rawValue(row, headers, mapping, 'asset') ?? '').trim();
  const assetRequired = resolvedType === 'BUY' || resolvedType === 'SELL';
  let asset: AssetRow | null = null;
  if (assetRequired || assetText) {
    const assetResult = resolveAsset(assetText, assets);
    if (typeof assetResult === 'string') {
      errors.push(assetResult);
    } else {
      asset = assetResult;
    }
  }

  const numericFields: Array<{
    field: CsvImportField;
    target:
      | 'quantity'
      | 'unitPrice'
      | 'grossAmount'
      | 'commission'
      | 'taxes'
      | 'withholdingTax'
      | 'fxRateToBase'
      | 'fxRate'
      | 'fxTargetAmount';
  }> = [
    { field: 'quantity', target: 'quantity' },
    { field: 'unitPrice', target: 'unitPrice' },
    { field: 'grossAmount', target: 'grossAmount' },
    { field: 'commission', target: 'commission' },
    { field: 'taxes', target: 'taxes' },
    { field: 'withholdingTax', target: 'withholdingTax' },
    { field: 'fxRateToBase', target: 'fxRateToBase' },
    { field: 'fxRate', target: 'fxRate' },
    { field: 'fxTargetAmount', target: 'fxTargetAmount' },
  ];

  const numeric: Partial<Record<(typeof numericFields)[number]['target'], string | null>> = {};
  for (const entry of numericFields) {
    const parsed = parseCsvDecimal(rawValue(row, headers, mapping, entry.field) ?? '');
    if (parsed.error) {
      errors.push(parsed.error);
    } else {
      numeric[entry.target] = parsed.value;
    }
  }

  const currencyText =
    (rawValue(row, headers, mapping, 'currency') ?? '').trim().toUpperCase() ||
    asset?.quoteCurrency ||
    account?.currency ||
    baseCurrency;

  const fxTargetCurrency =
    (rawValue(row, headers, mapping, 'fxTargetCurrency') ?? '').trim().toUpperCase() || null;

  if (errors.length > 0 || !dateResult.value) {
    return {
      draft: null,
      values,
      errors,
      asset,
      account,
      providedExternalRef: null,
    };
  }

  const draft: CsvTransactionDraft = {
    type: resolvedType as LedgerTransactionType,
    tradeDate: dateResult.value,
    settlementDate: settlementResult.value,
    accountId: account!.id,
    assetId: asset?.id ?? null,
    quantity: numeric.quantity ?? null,
    unitPrice: numeric.unitPrice ?? null,
    grossAmount: numeric.grossAmount ?? null,
    commission: numeric.commission ?? null,
    taxes: numeric.taxes ?? null,
    withholdingTax: numeric.withholdingTax ?? null,
    currency: currencyText,
    fxRateToBase: numeric.fxRateToBase ?? null,
    fxRateDate: fxDateResult.value,
    fxTargetCurrency,
    fxTargetAmount: numeric.fxTargetAmount ?? null,
    fxRate: numeric.fxRate ?? null,
    note: (rawValue(row, headers, mapping, 'note') ?? '').trim() || null,
    externalRef: null,
  };

  return {
    draft,
    values,
    errors,
    asset,
    account,
    providedExternalRef: (rawValue(row, headers, mapping, 'externalRef') ?? '').trim() || null,
  };
}

function draftToInput(draft: CsvTransactionDraft): TransactionInput {
  return {
    type: draft.type,
    quantity: draft.quantity,
    unitPrice: draft.unitPrice,
    grossAmount: draft.grossAmount,
    commission: draft.commission,
    taxes: draft.taxes,
    withholdingTax: draft.withholdingTax,
    currency: draft.currency,
    fxRateToBase: draft.fxRateToBase,
    fxRateDate: draft.fxRateDate,
    fxTargetCurrency: draft.fxTargetCurrency,
    fxTargetAmount: draft.fxTargetAmount,
    fxRate: draft.fxRate,
    settlementDate: draft.settlementDate,
    note: draft.note,
    externalRef: draft.externalRef,
    correctionOf: null,
  };
}

function candidateTransaction(
  draft: CsvTransactionDraft,
  prepared: ReturnType<typeof prepareTransaction>,
  portfolioId: string,
  baseCurrency: string,
  rowNumber: number,
): LedgerTransaction {
  return {
    id: `csv-preview-${rowNumber}`,
    portfolioId,
    accountId: draft.accountId,
    assetId: draft.assetId,
    type: prepared.type,
    tradeDate: draft.tradeDate,
    settlementDate: prepared.settlementDate,
    quantity: prepared.quantity,
    unitPrice: prepared.unitPrice,
    grossAmount: prepared.grossAmount,
    commission: prepared.commission,
    taxes: prepared.taxes,
    withholdingTax: prepared.withholdingTax,
    cashEffect: prepared.cashEffect,
    currency: prepared.currency,
    fxRateToBase: prepared.fxRateToBase,
    fxRateDate: prepared.fxRateDate,
    fxTargetCurrency: prepared.fxTargetCurrency,
    fxTargetAmount: prepared.fxTargetAmount,
    fxRate: prepared.fxRate,
    baseCurrency,
    note: prepared.note,
    externalRef: prepared.externalRef,
    correctionOf: prepared.correctionOf,
    createdAt: '1970-01-01T00:00:00.000Z',
  };
}

interface Analysis {
  delimiter: Delimiter;
  hasHeader: boolean;
  headers: string[];
  sampleRows: string[][];
  suggestedMapping: CsvColumnMapping;
  mapping: CsvColumnMapping;
  warnings: string[];
  rows: CsvPreviewRow[];
  dataRowCount: number;
}

async function analyseCsv(
  db: Database,
  userId: string,
  portfolioId: string,
  options: CsvImportOptions,
): Promise<Analysis> {
  if (options.csvText.length > MAX_CSV_CHARACTERS) {
    throw new DomainError('VALIDATION_ERROR', 'CSV file is too large for a single import.');
  }

  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const hasHeader = options.hasHeader ?? true;
  const parsed = parseCsv(options.csvText, options.delimiter, hasHeader);
  if (parsed.dataRows.length > MAX_IMPORT_ROWS) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `CSV contains more than ${MAX_IMPORT_ROWS} data rows; split the file into smaller imports.`,
    );
  }

  const suggestedMapping = buildSuggestedMapping(parsed.headers);
  const requestedMapping = options.mapping ?? {};
  const mapping = sanitiseMapping(parsed.headers, requestedMapping);
  const warnings: string[] = [];

  for (const field of CSV_IMPORT_FIELDS) {
    const header = requestedMapping[field]?.trim();
    if (header && !parsed.headers.includes(header)) {
      warnings.push(`Mapped column "${header}" was not found; treated as unmapped.`);
    }
  }

  if (parsed.dataRows.length === 0) {
    warnings.push('The CSV has no data rows.');
  }

  const sampleRows = parsed.dataRows.slice(0, SAMPLE_ROW_COUNT);
  const hasMapping = Object.keys(mapping).length > 0;
  if (!hasMapping) {
    return {
      delimiter: parsed.delimiter,
      hasHeader,
      headers: parsed.headers,
      sampleRows,
      suggestedMapping,
      mapping,
      warnings,
      rows: [],
      dataRowCount: parsed.dataRows.length,
    };
  }

  const assets = await listAssets(db);
  const accounts = await listAccounts(db, portfolioId);
  const existingRows = await listTransactionsForReplay(db, portfolioId);
  const existing = existingRows.map(toDomainTransaction);
  const knownRefs = new Set(
    existingRows.map((row) => row.externalRef).filter((ref): ref is string => Boolean(ref)),
  );
  const accepted: LedgerTransaction[] = [];
  const acceptedRefs = new Set<string>();
  const rows: CsvPreviewRow[] = [];

  for (let index = 0; index < parsed.dataRows.length; index += 1) {
    const rowNumber = index + 1;
    const raw = parsed.dataRows[index] ?? [];
    const built = buildDraft(
      raw,
      parsed.headers,
      mapping,
      assets,
      accounts,
      options.defaultAccountId,
      portfolio.baseCurrency,
    );
    const errors = [...built.errors];
    let valid = false;
    let duplicate = false;
    let finalDraft = built.draft;

    if (finalDraft) {
      try {
        const prepared = prepareTransaction(draftToInput(finalDraft), {
          tradeDate: finalDraft.tradeDate,
          baseCurrency: portfolio.baseCurrency,
        });
        if (
          (prepared.type === 'BUY' || prepared.type === 'SELL') &&
          built.asset &&
          prepared.currency !== built.asset.quoteCurrency
        ) {
          errors.push('Asset transactions must use the asset quote currency.');
        }

        if (errors.length === 0) {
          const externalRef = await buildExternalRef(
            finalDraft,
            portfolioId,
            built.providedExternalRef,
          );
          finalDraft = { ...finalDraft, externalRef };
          const candidate = candidateTransaction(
            finalDraft,
            prepared,
            portfolioId,
            portfolio.baseCurrency,
            rowNumber,
          );

          duplicate = knownRefs.has(externalRef) || acceptedRefs.has(externalRef);
          if (!duplicate) {
            replayLedger([...existing, ...accepted, candidate]);
            accepted.push(candidate);
            acceptedRefs.add(externalRef);
          }
          valid = true;
        }
      } catch (error) {
        errors.push(
          error instanceof DomainError
            ? error.message
            : error instanceof Error
              ? error.message
              : 'Invalid row.',
        );
      }
    }

    rows.push({
      rowNumber,
      values: built.values,
      draft: finalDraft,
      valid,
      duplicate,
      errors,
    });
  }

  return {
    delimiter: parsed.delimiter,
    hasHeader,
    headers: parsed.headers,
    sampleRows,
    suggestedMapping,
    mapping,
    warnings,
    rows,
    dataRowCount: parsed.dataRows.length,
  };
}

export async function previewCsvImport(
  db: Database,
  userId: string,
  portfolioId: string,
  options: CsvImportOptions,
): Promise<CsvImportPreview> {
  const analysis = await analyseCsv(db, userId, portfolioId, options);
  const validCount = analysis.rows.filter((row) => row.valid && !row.duplicate).length;
  const duplicateCount = analysis.rows.filter((row) => row.valid && row.duplicate).length;
  const invalidCount = analysis.rows.filter((row) => !row.valid).length;

  return {
    delimiter: analysis.delimiter,
    hasHeader: analysis.hasHeader,
    headers: analysis.headers,
    sampleRows: analysis.sampleRows,
    suggestedMapping: analysis.suggestedMapping,
    mapping: analysis.mapping,
    rowCount: analysis.dataRowCount,
    validCount,
    invalidCount,
    duplicateCount,
    rows: analysis.rows,
    warnings: analysis.warnings,
  };
}

export async function importCsvTransactions(
  db: Database,
  userId: string,
  portfolioId: string,
  options: CsvImportOptions,
  excludeRows: number[] = [],
  nowIso: string,
): Promise<CsvImportResult> {
  const analysis = await analyseCsv(db, userId, portfolioId, options);
  const excluded = new Set(excludeRows);
  const results: CsvImportRowResult[] = [];
  let imported = 0;
  let skippedDuplicates = 0;
  let rejected = 0;
  let excludedCount = 0;

  for (const row of analysis.rows) {
    if (excluded.has(row.rowNumber)) {
      excludedCount += 1;
      results.push({
        rowNumber: row.rowNumber,
        status: 'excluded',
        message: 'Excluded by the user.',
        transactionId: null,
      });
      continue;
    }

    if (!row.valid || !row.draft) {
      rejected += 1;
      results.push({
        rowNumber: row.rowNumber,
        status: 'rejected',
        message: row.errors.join(' ') || 'Invalid row.',
        transactionId: null,
      });
      continue;
    }

    if (row.duplicate) {
      skippedDuplicates += 1;
      results.push({
        rowNumber: row.rowNumber,
        status: 'duplicate',
        message: 'A transaction with the same external reference and values already exists.',
        transactionId: null,
      });
      continue;
    }

    const existing = await getTransactionByExternalRef(
      db,
      portfolioId,
      row.draft.externalRef ?? '',
    );
    if (existing) {
      skippedDuplicates += 1;
      results.push({
        rowNumber: row.rowNumber,
        status: 'duplicate',
        message: 'A transaction with the same external reference and values already exists.',
        transactionId: existing.id,
      });
      continue;
    }

    try {
      const created = await createTransaction(
        db,
        userId,
        portfolioId,
        row.draft as CreateTransactionInput,
        nowIso,
      );
      imported += 1;
      results.push({
        rowNumber: row.rowNumber,
        status: 'imported',
        message: null,
        transactionId: created.id,
      });
    } catch (error) {
      if (!(error instanceof DomainError)) {
        throw error;
      }
      rejected += 1;
      results.push({
        rowNumber: row.rowNumber,
        status: 'rejected',
        message: error.message,
        transactionId: null,
      });
    }
  }

  return {
    imported,
    skippedDuplicates,
    rejected,
    excluded: excludedCount,
    rows: results,
  };
}
