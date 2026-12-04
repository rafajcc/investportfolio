import { DomainError } from '../domain/errors';
import type { Database } from '../infrastructure/db/client';
import { getAccount, getPortfolio } from '../infrastructure/db/repositories/finance-repository';
import type { FinancialAccountRow, PortfolioRow } from '../infrastructure/db/schema';

export async function requireOwnedPortfolio(
  db: Database,
  portfolioId: string,
  userId: string,
): Promise<PortfolioRow> {
  const portfolio = await getPortfolio(db, portfolioId);
  if (!portfolio || portfolio.ownerUserId !== userId) {
    throw new DomainError('NOT_FOUND', 'Portfolio not found.');
  }
  return portfolio;
}

export async function requirePortfolioAccount(
  db: Database,
  portfolioId: string,
  accountId: string,
): Promise<FinancialAccountRow> {
  const account = await getAccount(db, accountId);
  if (!account || account.portfolioId !== portfolioId) {
    throw new DomainError('NOT_FOUND', 'Financial account not found in this portfolio.');
  }
  return account;
}
