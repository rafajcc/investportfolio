import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { editPortfolio } from '../../src/application/portfolio-service';
import { createTransaction } from '../../src/application/transaction-service';
import { getValuations, upsertValuation } from '../../src/application/valuation-service';
import { DomainError } from '../../src/domain/errors';
import { createDb } from '../../src/infrastructure/db/client';
import { apiFetch, loginWithTotp } from '../helpers/api';

/**
 * Phase 1 audit API fixtures. These tests specify expected behaviour and do
 * not modify production code. Failing cases document confirmed defects.
 */

let cookie = '';

beforeEach(async () => {
  cookie = await loginWithTotp();
});

async function api(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('Cookie', cookie);
  return apiFetch(path, { ...init, headers });
}

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await api(path, {
    method: 'POST',
    body: JSON.stringify(body),
  });
  expect(response.status).toBeLessThan(300);
  return (await response.json()) as T;
}

interface Portfolio {
  id: string;
  baseCurrency: string;
}

interface Account {
  id: string;
}

interface Asset {
  id: string;
}

interface Transaction {
  id: string;
  type: string;
  quantity: string | null;
  grossAmount: string;
  cashEffect: string;
  fxRateToBase: string;
  correctionOf: string | null;
}

interface Ledger {
  positions: Array<{
    assetId: string;
    quantity: string;
    remainingFifoCost: string;
    baseRemainingFifoCost: string;
    realizedResult: string;
  }>;
  cash: Array<{ currency: string; balance: string }>;
}

async function createPortfolio(name: string, baseCurrency = 'EUR'): Promise<Portfolio> {
  return post('/api/portfolios', { name, baseCurrency });
}

async function createAccount(portfolioId: string): Promise<Account> {
  return post(`/api/portfolios/${portfolioId}/accounts`, {
    name: 'Audit broker',
    accountType: 'broker',
    currency: 'EUR',
  });
}

async function createAsset(name: string, quoteCurrency = 'EUR'): Promise<Asset> {
  return post('/api/assets', { name, assetType: 'stock', quoteCurrency });
}

async function addTransaction(
  portfolioId: string,
  accountId: string,
  body: Record<string, unknown>,
): Promise<Transaction> {
  return post(`/api/portfolios/${portfolioId}/transactions`, { accountId, ...body });
}

async function getLedger(portfolioId: string): Promise<Ledger> {
  const response = await api(`/api/portfolios/${portfolioId}/ledger`);
  expect(response.status).toBe(200);
  return (await response.json()) as Ledger;
}

async function getTransactions(portfolioId: string): Promise<Transaction[]> {
  const response = await api(`/api/portfolios/${portfolioId}/transactions`);
  expect(response.status).toBe(200);
  return (await response.json()) as Transaction[];
}

interface BoundStatement {
  all(): Promise<unknown>;
  raw(): Promise<unknown>;
  run(): Promise<unknown>;
}

interface PreparedStatement {
  bind(...params: unknown[]): BoundStatement;
}

/** D1 statements use private fields, so every proxied method must keep its original receiver. */
function bindMethods<T extends object>(
  target: T,
  overrides: Record<string, (...args: unknown[]) => unknown> = {},
): T {
  return new Proxy(target, {
    get(original, property, receiver) {
      if (typeof property === 'string' && property in overrides) {
        return overrides[property];
      }
      const value = Reflect.get(original, property, receiver);
      return typeof value === 'function' ? value.bind(original) : value;
    },
  });
}

/**
 * Forces two createTransaction calls to interleave after both have validated
 * against the same pre-sale ledger but before either insert lands.
 */
function delayedTransactionReads(d1: D1Database, gate: Promise<void>) {
  let waiting = 0;
  let signalBoth: () => void = () => undefined;
  const bothWaiting = new Promise<void>((resolve) => {
    signalBoth = resolve;
  });

  const wrapped = bindMethods(d1, {
    prepare: (queryText: unknown) => {
      const query = String(queryText);
      const statement = d1.prepare(query) as unknown as PreparedStatement;
      if (!/from\s+"transactions"/iu.test(query)) {
        return statement;
      }

      waiting += 1;
      if (waiting === 2) {
        signalBoth();
      }

      return bindMethods(statement, {
        bind: (...params: unknown[]) => {
          const bound = statement.bind(...params);
          return bindMethods(bound, {
            all: async () => {
              await gate;
              return bound.all();
            },
            raw: async () => {
              await gate;
              return bound.raw();
            },
          });
        },
      });
    },
  });

  return { db: createDb(wrapped as unknown as D1Database), bothWaiting };
}

/**
 * Runs `insert` immediately before the conditional base-currency UPDATE executes.
 * This deterministically places a ledger write between the service's read of the
 * portfolio and the update, exercising the atomic NOT EXISTS guard.
 */
function insertBeforeBaseCurrencyUpdate(
  d1: D1Database,
  insert: (database: D1Database) => Promise<unknown>,
) {
  let triggered = false;
  const wrapped = bindMethods(d1, {
    prepare: (queryText: unknown) => {
      const query = String(queryText);
      const statement = d1.prepare(query) as unknown as PreparedStatement;
      if (triggered || !/update\s+"portfolios"/iu.test(query) || !/not\s+exists/iu.test(query)) {
        return statement;
      }
      triggered = true;
      return bindMethods(statement, {
        bind: (...params: unknown[]) => {
          const bound = statement.bind(...params);
          return bindMethods(bound, {
            all: async () => {
              await insert(d1);
              return bound.all();
            },
            raw: async () => {
              await insert(d1);
              return bound.raw();
            },
            run: async () => {
              await insert(d1);
              return bound.run();
            },
          });
        },
      });
    },
  });

  return { db: createDb(wrapped as unknown as D1Database), wasTriggered: () => triggered };
}

/**
 * Fails the audit insert while preparing the guarded transaction batch. With the
 * financial row and the audit event in one D1 batch, the whole write must roll
 * back; with a separate audit call, the transaction would already be committed.
 */
function failAuditInsert(d1: D1Database) {
  let triggered = false;
  const wrapped = bindMethods(d1, {
    prepare: (queryText: unknown) => {
      const query = String(queryText);
      if (!triggered && /insert\s+into\s+"audit_log"/iu.test(query)) {
        triggered = true;
        throw new Error('simulated audit write failure');
      }
      return d1.prepare(query) as unknown as PreparedStatement;
    },
  });

  return { db: createDb(wrapped as unknown as D1Database), wasTriggered: () => triggered };
}

describe('Phase 1 audit — base currency changes', () => {
  it('keeps historical base values in the portfolio base currency after a change', async () => {
    const portfolio = await createPortfolio('Base currency audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Foreign stock', 'USD');

    await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      grossAmount: '1000',
    });
    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'USD',
      fxRateToBase: '0.9',
      assetId: asset.id,
      quantity: '4',
      unitPrice: '100',
    });

    const before = await getLedger(portfolio.id);
    expect(before.positions[0]!.baseRemainingFifoCost).toBe('360');

    const patch = await api(`/api/portfolios/${portfolio.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ baseCurrency: 'USD' }),
    });
    expect([200, 409]).toContain(patch.status);

    if (patch.status === 200) {
      const after = await getLedger(portfolio.id);
      // 360 EUR at the recorded 0.9 EUR/USD rate is 400 USD. The historical
      // rate to the new base is absent, so a safe implementation must either
      // convert the base figures or refuse the change.
      expect(after.positions[0]!.baseRemainingFifoCost).toBe('400');
    } else {
      expect(((await patch.json()) as { error: { code: string } }).error.code).toBe('CONFLICT');
    }
  });

  it('does not mix old-base and new-base values for later transactions', async () => {
    const portfolio = await createPortfolio('Mixed base audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Mixed currency stock', 'USD');

    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'USD',
      fxRateToBase: '0.9',
      assetId: asset.id,
      quantity: '4',
      unitPrice: '100',
    });

    const patch = await api(`/api/portfolios/${portfolio.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ baseCurrency: 'USD' }),
    });

    if (patch.status === 200) {
      const fresh = await addTransaction(portfolio.id, account.id, {
        type: 'BUY',
        tradeDate: '2026-01-03',
        currency: 'USD',
        assetId: asset.id,
        quantity: '1',
        unitPrice: '100',
      });
      expect(fresh.fxRateToBase).toBe('1');

      const mixed = await getLedger(portfolio.id);
      // 4 old units are 400 USD after conversion; the new unit is 100 USD.
      expect(mixed.positions[0]!.baseRemainingFifoCost).toBe('500');
    } else {
      expect([409, 422]).toContain(patch.status);
    }
  });
});

describe('Phase 1 audit — concurrent sales', () => {
  it('allows only one of two simultaneous sales of the whole position', async () => {
    const portfolio = await createPortfolio('Concurrency audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Scarce stock');

    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const sale = {
      accountId: account.id,
      type: 'SELL',
      tradeDate: '2026-01-04',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '130',
    };

    const [first, second] = await Promise.all([
      api(`/api/portfolios/${portfolio.id}/transactions`, {
        method: 'POST',
        body: JSON.stringify(sale),
      }),
      api(`/api/portfolios/${portfolio.id}/transactions`, {
        method: 'POST',
        body: JSON.stringify(sale),
      }),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 422]);
    expect(
      (await getTransactions(portfolio.id)).filter((entry) => entry.type === 'SELL'),
    ).toHaveLength(1);
    expect((await getLedger(portfolio.id)).positions[0]!.quantity).toBe('0');
  });

  it('rejects interleaved validations before either sale is inserted', async () => {
    const portfolio = await createPortfolio('Interleaved audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Interleaved stock');

    await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-01',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const testEnv = env as unknown as { DB: D1Database };
    const owner = (await testEnv.DB.prepare('SELECT owner_user_id FROM portfolios WHERE id = ?')
      .bind(portfolio.id)
      .first()) as { owner_user_id: string } | null;
    expect(owner).not.toBeNull();

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { db, bothWaiting } = delayedTransactionReads(testEnv.DB, gate);
    const sale = {
      type: 'SELL' as const,
      tradeDate: '2026-01-04',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '130',
    };

    const pending = [
      createTransaction(
        db,
        owner!.owner_user_id,
        portfolio.id,
        { ...sale, accountId: account.id },
        '2026-01-04T00:00:00.000Z',
      ),
      createTransaction(
        db,
        owner!.owner_user_id,
        portfolio.id,
        { ...sale, accountId: account.id },
        '2026-01-04T00:00:00.000Z',
      ),
    ];

    await bothWaiting;
    release();
    const results = await Promise.allSettled(pending);

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const ledgerResponse = await api(`/api/portfolios/${portfolio.id}/ledger`);
    expect(ledgerResponse.status).toBe(200);
  });
});

describe('Phase 1 audit — correction accounting through the API', () => {
  it('does not report a realized loss for a negative quantity correction', async () => {
    const portfolio = await createPortfolio('API correction audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Corrected stock');

    const original = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const correction = await post<Transaction>(
      `/api/portfolios/${portfolio.id}/transactions/${original.id}/corrections`,
      { quantity: '-2', unitPrice: '100', cashEffect: '200' },
    );
    expect(correction.type).toBe('ADJUSTMENT');
    expect(correction.correctionOf).toBe(original.id);

    const ledger = await getLedger(portfolio.id);
    expect(ledger.positions[0]!.quantity).toBe('8');
    expect(ledger.positions[0]!.remainingFifoCost).toBe('800');
    expect(ledger.positions[0]!.realizedResult).toBe('0');
  });
});

describe('Phase 1 second audit — correction eligibility through the API', () => {
  it('rejects a quantity correction of a dividend', async () => {
    const portfolio = await createPortfolio('Correction eligibility audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Dividend stock');

    const dividend = await addTransaction(portfolio.id, account.id, {
      type: 'DIVIDEND',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      grossAmount: '100',
    });

    const response = await api(
      `/api/portfolios/${portfolio.id}/transactions/${dividend.id}/corrections`,
      {
        method: 'POST',
        body: JSON.stringify({ quantity: '-1', unitPrice: '1', cashEffect: '1' }),
      },
    );

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_CORRECTION',
    );
  });

  it('rejects a positive quantity correction of a buy', async () => {
    const portfolio = await createPortfolio('Positive buy correction audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Positive buy stock');

    const buy = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const response = await api(
      `/api/portfolios/${portfolio.id}/transactions/${buy.id}/corrections`,
      {
        method: 'POST',
        body: JSON.stringify({ quantity: '1', unitPrice: '100', cashEffect: '-100' }),
      },
    );

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_CORRECTION',
    );
  });
});

describe('Phase 1 second audit — correction validation cannot be bypassed', () => {
  it('rejects generic ADJUSTMENT creation that targets another account and asset', async () => {
    const portfolio = await createPortfolio('Generic adjustment audit');
    const firstAccount = await createAccount(portfolio.id);
    const secondAccount = await post<Account>(`/api/portfolios/${portfolio.id}/accounts`, {
      name: 'Other broker',
      accountType: 'broker',
      currency: 'EUR',
    });
    const originalAsset = await createAsset('Original asset');
    const otherAsset = await createAsset('Other asset', 'USD');

    const buy = await addTransaction(portfolio.id, firstAccount.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: originalAsset.id,
      quantity: '4',
      unitPrice: '100',
    });

    const response = await api(`/api/portfolios/${portfolio.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        type: 'ADJUSTMENT',
        tradeDate: '2026-01-03',
        accountId: secondAccount.id,
        assetId: otherAsset.id,
        currency: 'EUR',
        quantity: '4',
        unitPrice: '100',
        cashEffect: '-400',
        correctionOf: buy.id,
      }),
    });

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_CORRECTION',
    );
  });

  it('rejects a correction dated before the original transaction', async () => {
    const portfolio = await createPortfolio('Correction date audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Correction date stock');

    const buy = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });

    const response = await api(
      `/api/portfolios/${portfolio.id}/transactions/${buy.id}/corrections`,
      {
        method: 'POST',
        body: JSON.stringify({
          tradeDate: '2026-01-01',
          quantity: '-1',
          unitPrice: '100',
          cashEffect: '100',
        }),
      },
    );

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_CORRECTION',
    );
  });

  it('rejects a correction whose original is itself an adjustment', async () => {
    const portfolio = await createPortfolio('Nested correction audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Nested correction stock');

    const buy = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10',
      unitPrice: '100',
    });
    const correction = await post<Transaction>(
      `/api/portfolios/${portfolio.id}/transactions/${buy.id}/corrections`,
      { quantity: '-2', unitPrice: '100', cashEffect: '200' },
    );

    const response = await api(
      `/api/portfolios/${portfolio.id}/transactions/${correction.id}/corrections`,
      {
        method: 'POST',
        body: JSON.stringify({ quantity: '-1', unitPrice: '100', cashEffect: '100' }),
      },
    );

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_CORRECTION',
    );
  });
});

describe('Phase 1 second audit — atomic base-currency lock', () => {
  it('refuses the base-currency change when a transaction lands after the read', async () => {
    const portfolio = await createPortfolio('Atomic base currency audit');
    const account = await createAccount(portfolio.id);

    const testEnv = env as unknown as { DB: D1Database };
    const owner = (await testEnv.DB.prepare('SELECT owner_user_id FROM portfolios WHERE id = ?')
      .bind(portfolio.id)
      .first()) as { owner_user_id: string } | null;
    expect(owner).not.toBeNull();

    const { db, wasTriggered } = insertBeforeBaseCurrencyUpdate(testEnv.DB, async (database) => {
      await database
        .prepare(
          `INSERT INTO transactions (
             id, portfolio_id, account_id, type, trade_date, gross_amount, commission, taxes,
             withholding_tax, cash_effect, currency, fx_rate_to_base, fx_rate_date, base_currency,
             created_at
           ) VALUES (?, ?, ?, 'DEPOSIT', '2026-01-01', '1', '0', '0', '0', '1', 'EUR', '1',
             '2026-01-01', 'EUR', '2026-01-01T00:00:00.000Z')`,
        )
        .bind('01RACETX00000000000000001', portfolio.id, account.id)
        .run();
    });

    let error: unknown;
    try {
      await editPortfolio(
        db,
        owner!.owner_user_id,
        portfolio.id,
        { baseCurrency: 'USD' },
        '2026-01-10T00:00:00.000Z',
      );
    } catch (caught) {
      error = caught;
    }

    expect(wasTriggered()).toBe(true);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError | undefined)?.code).toBe('CONFLICT');

    const response = await api(`/api/portfolios/${portfolio.id}`);
    expect(response.status).toBe(200);
    const detail = (await response.json()) as { portfolio: { baseCurrency: string } };
    expect(detail.portfolio.baseCurrency).toBe('EUR');
  });
});

describe('Phase 1 second audit — correction cash coherence through the API', () => {
  it('rejects a quantity correction whose cash effect contradicts the quantity and amount', async () => {
    const portfolio = await createPortfolio('Correction cash coherence');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Cash coherence stock');

    const original = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '2',
      unitPrice: '100',
    });

    const response = await api(
      `/api/portfolios/${portfolio.id}/transactions/${original.id}/corrections`,
      {
        method: 'POST',
        body: JSON.stringify({
          quantity: '-1',
          unitPrice: '100',
          grossAmount: '100',
          cashEffect: '-100',
        }),
      },
    );

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_CORRECTION',
    );

    const ledger = await getLedger(portfolio.id);
    expect(ledger.positions[0]!.quantity).toBe('2');
    expect(ledger.cash[0]!.balance).toBe('-200');
  });

  it('derives the cash effect of a quantity correction when it is omitted', async () => {
    const portfolio = await createPortfolio('Derived correction cash');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Derived cash stock');

    const original = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '2',
      unitPrice: '100',
    });

    const correction = await post<Transaction>(
      `/api/portfolios/${portfolio.id}/transactions/${original.id}/corrections`,
      { quantity: '-1', unitPrice: '100' },
    );
    expect(correction.cashEffect).toBe('100');

    const ledger = await getLedger(portfolio.id);
    expect(ledger.positions[0]!.quantity).toBe('1');
    expect(ledger.cash[0]!.balance).toBe('-100');
  });

  it('keeps a manual cash-only correction without a quantity', async () => {
    const portfolio = await createPortfolio('Manual cash correction');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Manual cash stock');

    const original = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '2',
      unitPrice: '100',
    });

    const correction = await post<Transaction>(
      `/api/portfolios/${portfolio.id}/transactions/${original.id}/corrections`,
      { cashEffect: '-50' },
    );
    expect(correction.quantity).toBeNull();
    expect(correction.cashEffect).toBe('-50');

    const ledger = await getLedger(portfolio.id);
    expect(ledger.positions[0]!.quantity).toBe('2');
    expect(ledger.cash[0]!.balance).toBe('-250');
  });
});

describe('Phase 1 second audit — financial entry and audit row are atomic', () => {
  it('does not persist a transaction when the audit insert fails', async () => {
    const portfolio = await createPortfolio('Audit atomicity');
    const account = await createAccount(portfolio.id);

    const testEnv = env as unknown as { DB: D1Database };
    const owner = (await testEnv.DB.prepare('SELECT owner_user_id FROM portfolios WHERE id = ?')
      .bind(portfolio.id)
      .first()) as { owner_user_id: string } | null;
    expect(owner).not.toBeNull();

    const { db, wasTriggered } = failAuditInsert(testEnv.DB);
    const input = {
      type: 'DEPOSIT' as const,
      tradeDate: '2026-01-02',
      currency: 'EUR',
      accountId: account.id,
      grossAmount: '100',
    };

    const countTransactionAudits = async (): Promise<number> => {
      const row = (await testEnv.DB.prepare(
        "SELECT COUNT(*) AS count FROM audit_log WHERE action = 'transaction.create'",
      ).first()) as { count: number } | null;
      return row?.count ?? 0;
    };
    const auditsBefore = await countTransactionAudits();

    let error: unknown;
    try {
      await createTransaction(
        db,
        owner!.owner_user_id,
        portfolio.id,
        input,
        '2026-01-02T00:00:00.000Z',
      );
    } catch (caught) {
      error = caught;
    }

    expect(wasTriggered()).toBe(true);
    expect((error as Error | undefined)?.message).toBe('simulated audit write failure');
    expect(await getTransactions(portfolio.id)).toHaveLength(0);
    expect(await countTransactionAudits()).toBe(auditsBefore);

    const retried = await createTransaction(
      createDb(testEnv.DB),
      owner!.owner_user_id,
      portfolio.id,
      input,
      '2026-01-02T00:00:01.000Z',
    );
    expect(retried.type).toBe('DEPOSIT');
    const history = await getTransactions(portfolio.id);
    expect(history).toHaveLength(1);
    expect(history[0]!.id).toBe(retried.id);
    expect(await countTransactionAudits()).toBe(auditsBefore + 1);
  });
});

describe('Phase 1 second audit — valuation and audit row are atomic', () => {
  it('does not persist a valuation when the audit insert fails', async () => {
    const portfolio = await createPortfolio('Valuation audit atomicity');
    const asset = await createAsset('Valuation atomicity stock');

    const testEnv = env as unknown as { DB: D1Database };
    const owner = (await testEnv.DB.prepare('SELECT owner_user_id FROM portfolios WHERE id = ?')
      .bind(portfolio.id)
      .first()) as { owner_user_id: string } | null;
    expect(owner).not.toBeNull();
    const ownerId = owner!.owner_user_id;

    const input = {
      assetId: asset.id,
      valuationDate: '2026-01-02',
      unitPrice: '123.45',
    };
    const countValuations = async (): Promise<number> => {
      const row = (await testEnv.DB.prepare(
        'SELECT COUNT(*) AS count FROM asset_valuations WHERE portfolio_id = ?',
      )
        .bind(portfolio.id)
        .first()) as { count: number } | null;
      return row?.count ?? 0;
    };
    const countValuationAudits = async (action: string): Promise<number> => {
      const row = (await testEnv.DB.prepare(
        'SELECT COUNT(*) AS count FROM audit_log WHERE action = ? AND metadata LIKE ?',
      )
        .bind(action, `%${portfolio.id}%`)
        .first()) as { count: number } | null;
      return row?.count ?? 0;
    };

    const { db, wasTriggered } = failAuditInsert(testEnv.DB);
    let error: unknown;
    try {
      await upsertValuation(db, ownerId, portfolio.id, input, '2026-01-02T00:00:00.000Z');
    } catch (caught) {
      error = caught;
    }

    expect(wasTriggered()).toBe(true);
    expect((error as Error | undefined)?.message).toBe('simulated audit write failure');
    expect(await countValuations()).toBe(0);
    expect(await countValuationAudits('valuation.create')).toBe(0);

    const retried = await upsertValuation(
      createDb(testEnv.DB),
      ownerId,
      portfolio.id,
      input,
      '2026-01-02T00:00:01.000Z',
    );
    expect(retried.unitPrice).toBe('123.45');
    expect(await countValuations()).toBe(1);
    expect(await countValuationAudits('valuation.create')).toBe(1);

    const valuations = await getValuations(createDb(testEnv.DB), ownerId, portfolio.id);
    expect(valuations).toHaveLength(1);
    expect(valuations[0]!.id).toBe(retried.id);
  });

  it('does not update a valuation when the audit insert fails', async () => {
    const portfolio = await createPortfolio('Valuation update atomicity');
    const asset = await createAsset('Valuation update stock');

    const testEnv = env as unknown as { DB: D1Database };
    const owner = (await testEnv.DB.prepare('SELECT owner_user_id FROM portfolios WHERE id = ?')
      .bind(portfolio.id)
      .first()) as { owner_user_id: string } | null;
    expect(owner).not.toBeNull();
    const ownerId = owner!.owner_user_id;
    const realDb = createDb(testEnv.DB);

    const initial = await upsertValuation(
      realDb,
      ownerId,
      portfolio.id,
      {
        assetId: asset.id,
        valuationDate: '2026-01-02',
        unitPrice: '100',
      },
      '2026-01-02T00:00:00.000Z',
    );

    const { db, wasTriggered } = failAuditInsert(testEnv.DB);
    let error: unknown;
    try {
      await upsertValuation(
        db,
        ownerId,
        portfolio.id,
        {
          assetId: asset.id,
          valuationDate: '2026-01-02',
          unitPrice: '200',
        },
        '2026-01-02T00:00:01.000Z',
      );
    } catch (caught) {
      error = caught;
    }

    expect(wasTriggered()).toBe(true);
    expect((error as Error | undefined)?.message).toBe('simulated audit write failure');

    const countUpdateAudits = async (): Promise<number> => {
      const row = (await testEnv.DB.prepare(
        "SELECT COUNT(*) AS count FROM audit_log WHERE action = 'valuation.update' AND entity_id = ?",
      )
        .bind(initial.id)
        .first()) as { count: number } | null;
      return row?.count ?? 0;
    };
    expect(await countUpdateAudits()).toBe(0);

    const unchanged = await getValuations(realDb, ownerId, portfolio.id);
    expect(unchanged).toHaveLength(1);
    expect(unchanged[0]!.unitPrice).toBe('100');

    const updated = await upsertValuation(
      realDb,
      ownerId,
      portfolio.id,
      {
        assetId: asset.id,
        valuationDate: '2026-01-02',
        unitPrice: '200',
      },
      '2026-01-02T00:00:02.000Z',
    );
    expect(updated.id).toBe(initial.id);
    expect(updated.unitPrice).toBe('200');
    expect(await countUpdateAudits()).toBe(1);

    const after = await getValuations(realDb, ownerId, portfolio.id);
    expect(after).toHaveLength(1);
    expect(after[0]!.unitPrice).toBe('200');
  });
});

describe('Phase 1 second audit — external reference idempotency', () => {
  it('returns the stored transaction when the same external reference is retried', async () => {
    const portfolio = await createPortfolio('External reference retry');
    const account = await createAccount(portfolio.id);

    const body = {
      type: 'DEPOSIT',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      grossAmount: '100',
      externalRef: 'broker-retry-0001',
    };
    const first = await addTransaction(portfolio.id, account.id, body);
    const second = await addTransaction(portfolio.id, account.id, body);

    expect(second.id).toBe(first.id);

    const history = await getTransactions(portfolio.id);
    expect(history).toHaveLength(1);
    expect(history[0]!.id).toBe(first.id);

    const ledger = await getLedger(portfolio.id);
    expect(ledger.cash[0]!.balance).toBe('100');

    const testEnv = env as unknown as { DB: D1Database };
    const audits = (await testEnv.DB.prepare(
      "SELECT COUNT(*) AS count FROM audit_log WHERE action = 'transaction.create' AND entity_id = ?",
    )
      .bind(first.id)
      .first()) as { count: number } | null;
    expect(audits?.count ?? 0).toBe(1);
  });

  it('rejects reuse of an external reference for a different payload', async () => {
    const portfolio = await createPortfolio('External reference mismatch');
    const account = await createAccount(portfolio.id);

    const first = await addTransaction(portfolio.id, account.id, {
      type: 'DEPOSIT',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      grossAmount: '100',
      externalRef: 'broker-retry-0002',
    });

    const response = await api(`/api/portfolios/${portfolio.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        accountId: account.id,
        type: 'DEPOSIT',
        tradeDate: '2026-01-02',
        currency: 'EUR',
        grossAmount: '50',
        externalRef: 'broker-retry-0002',
      }),
    });

    expect(response.status).toBe(409);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe('CONFLICT');

    const history = await getTransactions(portfolio.id);
    expect(history).toHaveLength(1);
    expect(history[0]!.id).toBe(first.id);
    expect((await getLedger(portfolio.id)).cash[0]!.balance).toBe('100');
  });
});

describe('Phase 1 audit — decimal input bounds and precision', () => {
  it('rejects a decimal value longer than the HTTP limit of 64 characters', async () => {
    const portfolio = await createPortfolio('Input bound audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Bound stock');

    const response = await api(`/api/portfolios/${portfolio.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        accountId: account.id,
        type: 'BUY',
        tradeDate: '2026-01-02',
        currency: 'EUR',
        assetId: asset.id,
        quantity: '1'.repeat(65),
        unitPrice: '1',
      }),
    });

    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('does not silently round a 64-character decimal accepted by the API', async () => {
    const portfolio = await createPortfolio('Boundary precision audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Boundary stock');
    const quantity = '1'.repeat(64);

    const response = await api(`/api/portfolios/${portfolio.id}/transactions`, {
      method: 'POST',
      body: JSON.stringify({
        accountId: account.id,
        type: 'BUY',
        tradeDate: '2026-01-02',
        currency: 'EUR',
        assetId: asset.id,
        quantity,
        unitPrice: '1',
      }),
    });

    if (response.status >= 400) {
      expect(response.status).toBe(400);
      return;
    }
    expect(response.status).toBe(201);
    const transaction = (await response.json()) as Transaction;
    expect(transaction.grossAmount).toBe(quantity);
  });

  it('rejects valuation prices and FX rates above their declared scale', async () => {
    const portfolio = await createPortfolio('Valuation precision audit');
    const foreignAsset = await createAsset('Foreign valuation stock', 'USD');

    const priceResponse = await api(`/api/portfolios/${portfolio.id}/valuations`, {
      method: 'POST',
      body: JSON.stringify({
        assetId: foreignAsset.id,
        valuationDate: '2026-01-02',
        unitPrice: '1.12345678901',
        fxRateToBase: '0.9',
      }),
    });
    expect(priceResponse.status).toBe(400);
    expect(((await priceResponse.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_DECIMAL',
    );

    const fxResponse = await api(`/api/portfolios/${portfolio.id}/valuations`, {
      method: 'POST',
      body: JSON.stringify({
        assetId: foreignAsset.id,
        valuationDate: '2026-01-02',
        unitPrice: '1',
        fxRateToBase: '0.1234567890123',
      }),
    });
    expect(fxResponse.status).toBe(400);
    expect(((await fxResponse.json()) as { error: { code: string } }).error.code).toBe(
      'INVALID_DECIMAL',
    );
  });

  it('stores an extreme but valid gross amount exactly', async () => {
    const portfolio = await createPortfolio('Precision audit');
    const account = await createAccount(portfolio.id);
    const asset = await createAsset('Precision stock');

    const transaction = await addTransaction(portfolio.id, account.id, {
      type: 'BUY',
      tradeDate: '2026-01-02',
      currency: 'EUR',
      assetId: asset.id,
      quantity: '10000000000000001',
      unitPrice: '1.25',
    });

    expect(transaction.grossAmount).toBe('12500000000000001.25');
    expect(transaction.cashEffect).toBe('-12500000000000001.25');
  });
});
