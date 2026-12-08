import { DomainError } from '../domain/errors';
import { newId } from '../domain/ids';
import { assertCurrency } from '../domain/money';
import type { Database } from '../infrastructure/db/client';
import {
  countAccountTransactions,
  countPortfolioLedgerRows,
  insertAccount,
  insertAudit,
  insertPortfolio,
  listAccounts,
  listPortfolios,
  updateAccount,
  updateAccountIfNoTransactions,
  updatePortfolio,
  updatePortfolioBaseCurrencyIfEmpty,
} from '../infrastructure/db/repositories/finance-repository';
import type { FinancialAccountRow } from '../infrastructure/db/schema';
import type { AccountType } from '../shared/finance-contracts';
import { ACCOUNT_TYPES } from '../shared/finance-contracts';
import { requireOwnedPortfolio, requirePortfolioAccount } from './access';
import { toAccount, toPortfolio } from './mappers';

export interface CreatePortfolioInput {
  name: string;
  baseCurrency?: string;
  fiscalYearStart?: string;
}

export interface UpdatePortfolioInput {
  name?: string;
  baseCurrency?: string;
  fiscalYearStart?: string;
  isArchived?: boolean;
}

export interface CreateAccountInput {
  name: string;
  institution?: string | null;
  accountType?: AccountType;
  currency?: string;
  externalRef?: string | null;
}

export interface UpdateAccountInput {
  name?: string;
  institution?: string | null;
  accountType?: AccountType;
  currency?: string;
  externalRef?: string | null;
  isArchived?: boolean;
}

function requireName(value: string | undefined, field: string): string {
  const name = value?.trim();
  if (!name) {
    throw new DomainError('VALIDATION_ERROR', `${field} is required.`);
  }
  return name;
}

function requireFiscalYearStart(value: string): string {
  if (!/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/u.test(value)) {
    throw new DomainError('VALIDATION_ERROR', 'Fiscal year start must use MM-DD.');
  }
  return value;
}

function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

export async function getPortfolios(db: Database, userId: string) {
  return (await listPortfolios(db, userId)).map(toPortfolio);
}

export async function createPortfolio(
  db: Database,
  userId: string,
  input: CreatePortfolioInput,
  nowIso: string,
) {
  const row = await insertPortfolio(db, {
    id: newId(),
    ownerUserId: userId,
    name: requireName(input.name, 'Portfolio name'),
    baseCurrency: assertCurrency(
      (input.baseCurrency ?? 'EUR').trim().toUpperCase(),
      'base currency',
    ),
    fiscalYearStart: requireFiscalYearStart(input.fiscalYearStart ?? '01-01'),
    isArchived: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await insertAudit(db, {
    id: newId(),
    userId,
    action: 'portfolio.create',
    entityType: 'portfolio',
    entityId: row.id,
    metadata: null,
    createdAt: nowIso,
  });

  return toPortfolio(row);
}

export async function editPortfolio(
  db: Database,
  userId: string,
  portfolioId: string,
  input: UpdatePortfolioInput,
  nowIso: string,
) {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const values: {
    name?: string;
    baseCurrency?: string;
    fiscalYearStart?: string;
    isArchived?: boolean;
    updatedAt: string;
  } = { updatedAt: nowIso };

  if (input.name !== undefined) {
    values.name = requireName(input.name, 'Portfolio name');
  }
  if (input.baseCurrency !== undefined) {
    const nextBaseCurrency = assertCurrency(
      input.baseCurrency.trim().toUpperCase(),
      'base currency',
    );
    if (nextBaseCurrency !== portfolio.baseCurrency) {
      // The emptiness check and the change are one conditional UPDATE, so a
      // concurrent transaction or valuation cannot be bypassed by a stale read.
      const updated = await updatePortfolioBaseCurrencyIfEmpty(
        db,
        portfolioId,
        nextBaseCurrency,
        nowIso,
      );
      if (!updated) {
        const ledger = await countPortfolioLedgerRows(db, portfolioId);
        throw new DomainError(
          'CONFLICT',
          'The base currency cannot be changed once transactions or valuations exist; historical rows preserve their original base currency.',
          ledger,
        );
      }
    } else {
      values.baseCurrency = nextBaseCurrency;
    }
  }
  if (input.fiscalYearStart !== undefined) {
    values.fiscalYearStart = requireFiscalYearStart(input.fiscalYearStart);
  }
  if (input.isArchived !== undefined) {
    values.isArchived = input.isArchived;
  }

  const row = await updatePortfolio(db, portfolioId, values);
  if (!row) {
    throw new DomainError('NOT_FOUND', 'Portfolio not found.');
  }

  await insertAudit(db, {
    id: newId(),
    userId,
    action: 'portfolio.update',
    entityType: 'portfolio',
    entityId: portfolioId,
    metadata: null,
    createdAt: nowIso,
  });

  return toPortfolio(row);
}

export async function getAccounts(db: Database, userId: string, portfolioId: string) {
  await requireOwnedPortfolio(db, portfolioId, userId);
  return (await listAccounts(db, portfolioId)).map(toAccount);
}

export async function createAccount(
  db: Database,
  userId: string,
  portfolioId: string,
  input: CreateAccountInput,
  nowIso: string,
) {
  const portfolio = await requireOwnedPortfolio(db, portfolioId, userId);
  const accountType = input.accountType ?? 'broker';
  if (!(ACCOUNT_TYPES as readonly string[]).includes(accountType)) {
    throw new DomainError('VALIDATION_ERROR', 'Unsupported financial account type.');
  }

  const currency = assertCurrency(
    (input.currency ?? portfolio.baseCurrency).trim().toUpperCase(),
    'account currency',
  );

  const row = await insertAccount(db, {
    id: newId(),
    portfolioId,
    name: requireName(input.name, 'Account name'),
    institution: optionalText(input.institution),
    accountType,
    currency,
    externalRef: optionalText(input.externalRef),
    isArchived: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  await insertAudit(db, {
    id: newId(),
    userId,
    action: 'account.create',
    entityType: 'financial_account',
    entityId: row.id,
    metadata: JSON.stringify({ portfolioId }),
    createdAt: nowIso,
  });

  return toAccount(row);
}

/**
 * Edits account metadata and archive state. The currency is part of the
 * historical cash identity, so it can only change while the account has no
 * ledger rows; archiving is always allowed and keeps existing history visible.
 */
export async function editAccount(
  db: Database,
  userId: string,
  portfolioId: string,
  accountId: string,
  input: UpdateAccountInput,
  nowIso: string,
) {
  await requireOwnedPortfolio(db, portfolioId, userId);
  const account = await requirePortfolioAccount(db, portfolioId, accountId);

  const values: {
    name?: string;
    institution?: string | null;
    accountType?: AccountType;
    currency?: string;
    externalRef?: string | null;
    isArchived?: boolean;
    updatedAt: string;
  } = { updatedAt: nowIso };

  if (input.name !== undefined) {
    values.name = requireName(input.name, 'Account name');
  }
  if (input.institution !== undefined) {
    values.institution = optionalText(input.institution);
  }
  if (input.accountType !== undefined) {
    if (!(ACCOUNT_TYPES as readonly string[]).includes(input.accountType)) {
      throw new DomainError('VALIDATION_ERROR', 'Unsupported financial account type.');
    }
    values.accountType = input.accountType;
  }
  if (input.externalRef !== undefined) {
    values.externalRef = optionalText(input.externalRef);
  }
  if (input.currency !== undefined) {
    const currency = assertCurrency(input.currency.trim().toUpperCase(), 'account currency');
    if (currency !== account.currency) {
      values.currency = currency;
      // The currency is part of the historical cash identity: change it only
      // while the account is empty, in one conditional statement.
      const row = await updateAccountIfNoTransactions(db, accountId, values);
      if (!row) {
        const ledgerRows = await countAccountTransactions(db, accountId);
        if (ledgerRows > 0) {
          throw new DomainError(
            'CONFLICT',
            'The account currency cannot be changed once transactions exist; historical rows keep the currency they were recorded with.',
            { accountId, transactions: ledgerRows },
          );
        }
        throw new DomainError('NOT_FOUND', 'Financial account not found.');
      }
      await auditAccountUpdate(db, userId, portfolioId, row, nowIso);
      return toAccount(row);
    }
  }
  if (input.isArchived !== undefined) {
    values.isArchived = input.isArchived;
  }

  const row = await updateAccount(db, accountId, values);
  if (!row) {
    throw new DomainError('NOT_FOUND', 'Financial account not found.');
  }

  await auditAccountUpdate(db, userId, portfolioId, row, nowIso);

  return toAccount(row);
}

async function auditAccountUpdate(
  db: Database,
  userId: string,
  portfolioId: string,
  row: FinancialAccountRow,
  nowIso: string,
): Promise<void> {
  await insertAudit(db, {
    id: newId(),
    userId,
    action: 'account.update',
    entityType: 'financial_account',
    entityId: row.id,
    metadata: JSON.stringify({ portfolioId, isArchived: row.isArchived }),
    createdAt: nowIso,
  });
}
