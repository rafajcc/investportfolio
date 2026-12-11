import { useMemo, useState, type ChangeEvent } from 'react';
import {
  CSV_IMPORT_FIELDS,
  type Asset,
  type CsvImportField,
  type CsvImportPreview,
  type CsvImportResult,
  type FinancialAccount,
} from '../../shared/finance-contracts';
import { api } from '../api/client';
import { useI18n } from '../i18n';

const FIELD_LABELS: Record<CsvImportField, string> = {
  tradeDate: 'Trade date',
  settlementDate: 'Settlement date',
  type: 'Transaction type',
  asset: 'Asset',
  account: 'Account',
  quantity: 'Quantity',
  unitPrice: 'Unit price',
  grossAmount: 'Gross amount',
  commission: 'Commission',
  taxes: 'Taxes',
  withholdingTax: 'Withholding tax',
  currency: 'Currency',
  fxRateToBase: 'FX rate to base',
  fxRateDate: 'FX rate date',
  fxTargetCurrency: 'FX target currency',
  fxTargetAmount: 'FX target amount',
  fxRate: 'FX conversion rate',
  note: 'Note',
  externalRef: 'External reference',
};

const REQUIRED_FIELDS = new Set<CsvImportField>(['tradeDate', 'type']);

const MAX_FILE_BYTES = 2_000_000;

interface CsvImportPanelProps {
  portfolioId: string;
  accounts: FinancialAccount[];
  assets: Asset[];
  disabled: boolean;
  onImported: () => Promise<void> | void;
}

type MappingState = Partial<Record<CsvImportField, string>>;

export function CsvImportPanel({
  portfolioId,
  accounts,
  assets,
  disabled,
  onImported,
}: CsvImportPanelProps) {
  const { t } = useI18n();
  const [fileName, setFileName] = useState('');
  const [csvText, setCsvText] = useState('');
  const [delimiter, setDelimiter] = useState('');
  const [hasHeader, setHasHeader] = useState(true);
  const [mapping, setMapping] = useState<MappingState>({});
  const [defaultAccountId, setDefaultAccountId] = useState('');
  const [preview, setPreview] = useState<CsvImportPreview | null>(null);
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [result, setResult] = useState<CsvImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  const assetNames = useMemo(
    () => new Map(assets.map((asset) => [asset.id, asset.name])),
    [assets],
  );
  const accountNames = useMemo(
    () => new Map(accounts.map((account) => [account.id, account.name])),
    [accounts],
  );

  const body = (text: string, nextMapping: MappingState) => ({
    csvText: text,
    delimiter: delimiter || undefined,
    hasHeader,
    mapping: nextMapping,
    defaultAccountId: defaultAccountId || undefined,
  });

  const analyse = async (text: string, nextMapping: MappingState) => {
    const response = await api.previewCsvImport(portfolioId, body(text, nextMapping));
    if (!response.ok) {
      setError(response.error);
      return null;
    }
    setPreview(response.data);
    setMapping(response.data.mapping);
    setExcluded(new Set());
    return response.data;
  };

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }
    setError('');
    setStatus('');
    setResult(null);
    setPreview(null);
    setExcluded(new Set());

    if (file.size > MAX_FILE_BYTES) {
      setError(t('The CSV file is too large for a single import.'));
      return;
    }

    setBusy(true);
    const text = await file.text();
    setFileName(file.name);
    setCsvText(text);

    const initial = await analyse(text, {});
    if (initial && Object.keys(initial.suggestedMapping).length > 0) {
      const suggested = await api.previewCsvImport(
        portfolioId,
        body(text, initial.suggestedMapping),
      );
      if (suggested.ok) {
        setPreview(suggested.data);
        setMapping(suggested.data.mapping);
        setExcluded(new Set());
      } else {
        setError(suggested.error);
      }
    }
    setBusy(false);
  };

  const handleRefresh = async () => {
    if (!csvText) {
      setError(t('Select a CSV file first.'));
      return;
    }
    setBusy(true);
    setError('');
    setStatus('');
    await analyse(csvText, mapping);
    setBusy(false);
  };

  const handleMappingChange = (field: CsvImportField, header: string) => {
    setMapping((current) => {
      const next = { ...current };
      if (header) {
        next[field] = header;
      } else {
        delete next[field];
      }
      return next;
    });
  };

  const toggleExcluded = (rowNumber: number) => {
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(rowNumber)) {
        next.delete(rowNumber);
      } else {
        next.add(rowNumber);
      }
      return next;
    });
  };

  const handleImport = async () => {
    if (!csvText || !preview) {
      return;
    }
    setBusy(true);
    setError('');
    setStatus('');
    const response = await api.importCsv(portfolioId, {
      ...body(csvText, mapping),
      excludeRows: [...excluded],
    });
    if (!response.ok) {
      setBusy(false);
      setError(response.error);
      return;
    }

    setResult(response.data);
    if (response.data.imported > 0) {
      await onImported();
    }
    await analyse(csvText, mapping);
    setBusy(false);
    setStatus(t('Import finished. The preview now reflects the stored transactions.'));
  };

  const headers = preview?.headers ?? [];
  const rows = preview?.rows ?? [];

  return (
    <section className="card card-wide section-gap" aria-labelledby="csv-import-title">
      <div className="card-heading">
        <div>
          <p className="eyebrow">{t('Spreadsheet transfer')}</p>
          <h2 id="csv-import-title">{t('Import transactions from CSV')}</h2>
        </div>
      </div>
      <p className="muted small">
        {t(
          'Upload a UTF-8 CSV file, map its columns to the ledger fields and review every row before importing. Rows are imported through the normal transaction validation; existing FIFO and append-only rules are preserved. A stable external reference prevents importing the same row twice.',
        )}
      </p>

      <div className="transaction-form">
        <label className="span-2">
          {t('CSV file')}
          <input
            type="file"
            accept=".csv,text/csv,text/plain"
            onChange={(event) => void handleFile(event)}
            disabled={disabled || busy}
          />
        </label>
        <label>
          {t('Delimiter')}
          <select
            value={delimiter}
            onChange={(event) => setDelimiter(event.target.value)}
            disabled={disabled || busy}
          >
            <option value="">{t('Detect automatically')}</option>
            <option value=",">{t('Comma (,)')}</option>
            <option value=";">{t('Semicolon (;)')}</option>
            <option value={'\t'}>{t('Tab')}</option>
            <option value="|">{t('Pipe (|)')}</option>
          </select>
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={hasHeader}
            onChange={(event) => setHasHeader(event.target.checked)}
            disabled={disabled || busy}
          />
          {t('First row contains column names')}
        </label>
        <label>
          {t('Default account')}
          <select
            value={defaultAccountId}
            onChange={(event) => setDefaultAccountId(event.target.value)}
            disabled={disabled || busy}
          >
            <option value="">{t('Use the mapped account column')}</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} ({account.currency})
              </option>
            ))}
          </select>
        </label>
        <div className="field-row span-2">
          <button
            type="button"
            className="button secondary"
            onClick={() => void handleRefresh()}
            disabled={disabled || busy || !csvText}
          >
            {t('Refresh preview')}
          </button>
          <button
            type="button"
            className="button primary"
            onClick={() => void handleImport()}
            disabled={disabled || busy || !preview || rows.length === 0}
          >
            {t('Import rows')}
          </button>
        </div>
      </div>

      {fileName ? (
        <p className="muted small">
          {t('Selected file:')} {fileName}
        </p>
      ) : null}
      {error ? <p className="form-error">{t(error)}</p> : null}
      {status ? <p className="form-notice">{status}</p> : null}

      {result ? (
        <div className="form-notice">
          <strong>{t('Import summary.')}</strong> {t('Imported')} {result.imported}
          {t(', skipped')} {result.skippedDuplicates} {t('duplicate(s), rejected')}{' '}
          {result.rejected} {t('and excluded')} {result.excluded} {t('row(s).')}{' '}
          {result.rows.some((row) => row.status === 'rejected')
            ? t('Rejected rows were not stored.')
            : t('Every accepted row was stored.')}
        </div>
      ) : null}

      {preview ? (
        <>
          {preview.warnings.length > 0 ? (
            <ul className="warning-list">
              {preview.warnings.map((warning) => (
                <li key={warning}>{t(warning)}</li>
              ))}
            </ul>
          ) : null}

          <div className="transaction-form">
            {CSV_IMPORT_FIELDS.map((field) => (
              <label key={field}>
                {t(FIELD_LABELS[field])}
                {REQUIRED_FIELDS.has(field) ? ' *' : ''}
                <select
                  value={mapping[field] ?? ''}
                  onChange={(event) => handleMappingChange(field, event.target.value)}
                  disabled={disabled || busy}
                >
                  <option value="">{t('Not mapped')}</option>
                  {headers.map((header) => (
                    <option key={header} value={header}>
                      {header}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>

          <p className="muted small">
            {preview.rowCount} {t('data row(s):')} {preview.validCount} {t('ready,')}{' '}
            {preview.invalidCount} {t('invalid,')} {preview.duplicateCount}{' '}
            {t('duplicate(s). Invalid rows are never stored; fix the mapping or exclude them.')}
          </p>

          {rows.length > 0 ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{t('Status')}</th>
                    <th>{t('Date')}</th>
                    <th>{t('Type')}</th>
                    <th>{t('Asset')}</th>
                    <th>{t('Account')}</th>
                    <th className="numeric">{t('Quantity')}</th>
                    <th className="numeric">{t('Amount')}</th>
                    <th>{t('Currency')}</th>
                    <th>{t('Details')}</th>
                    <th>{t('Exclude')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const isExcluded = excluded.has(row.rowNumber);
                    const rowStatus = isExcluded
                      ? t('Excluded')
                      : !row.valid
                        ? t('Invalid')
                        : row.duplicate
                          ? t('Duplicate')
                          : t('Ready');
                    return (
                      <tr key={row.rowNumber}>
                        <td>{row.rowNumber}</td>
                        <td>{rowStatus}</td>
                        <td>{row.draft?.tradeDate ?? row.values.tradeDate ?? '—'}</td>
                        <td>{row.draft?.type ?? row.values.type ?? '—'}</td>
                        <td>
                          {(row.draft?.assetId && assetNames.get(row.draft.assetId)) ??
                            row.values.asset ??
                            '—'}
                        </td>
                        <td>
                          {(row.draft?.accountId && accountNames.get(row.draft.accountId)) ??
                            row.values.account ??
                            '—'}
                        </td>
                        <td className="numeric">{row.draft?.quantity ?? '—'}</td>
                        <td className="numeric">{row.draft?.grossAmount ?? '—'}</td>
                        <td>{row.draft?.currency ?? row.values.currency ?? '—'}</td>
                        <td>
                          {row.errors.length > 0 ? (
                            <span className="warning-text">{row.errors.join(' ')}</span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            checked={isExcluded}
                            onChange={() => toggleExcluded(row.rowNumber)}
                            disabled={disabled || busy}
                            aria-label={t('Exclude row {number}', { number: row.rowNumber })}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="muted small">
              {t('Map at least the transaction type and trade date columns to validate the rows.')}
            </p>
          )}
        </>
      ) : null}
    </section>
  );
}
