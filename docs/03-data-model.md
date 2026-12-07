# 03 — Initial Relational Data Model (Cloudflare D1 / SQLite)

> Status: initial proposal. Migrations will be generated with `drizzle-kit`; the SQL below is the
> intended shape, not final generated output.

## 1. Money and quantity storage strategy

**Decision: store all decimal values as canonical decimal `TEXT`, and compute with `decimal.js`.**

Why not `REAL`: SQLite `REAL` is IEEE-754 binary floating point. `0.1 + 0.2 != 0.3`. Unacceptable
for a ledger.

Why not `INTEGER` scaled by 10^n: D1 returns integers as JavaScript `number`; values above
`2^53 - 1` lose precision. At scale 8 that limit is ~90 million units, which is uncomfortably close
for portfolio totals, and intermediate arithmetic is unguarded.

Canonical text format:

```
^-?(0|[1-9][0-9]*)(\.[0-9]+)?$      no exponent, no leading zeros, no "+", "." always present
```

Scales (enforced in the domain, documented per column):

| Kind                     | Scale (decimal places) | Example                  |
| ------------------------ | ---------------------- | ------------------------ |
| Quantity (shares, units) | up to 12               | `"10.5"`, `"0.00000001"` |
| Unit price               | up to 10               | `"123.4567"`             |
| Money amount             | up to 8 internally     | `"1234.56"`              |
| FX rate                  | up to 12               | `"1.087654321"`          |
| Ratio / return           | up to 12               | `"-0.034512"`            |

Rules:

- User input is validated against the declared scale **before** any calculation. A quantity with more
  than 12 decimal places, a price with more than 10, money with more than 8, or an FX rate with more
  than 12 is rejected (`INVALID_DECIMAL`), never silently rounded.
- One user-supplied decimal may carry at most **28 significant digits**. This keeps accepted inputs
  and their products inside Decimal.js internal precision, which is set to 80 rather than 28.
- Computed values are rounded only when persisted to a column with a declared scale
  (`toDecimalPlaces(scale, ROUND_HALF_EVEN)`); display uses half-up minor units.
- Normalise on write (`Decimal#toFixed(scale)` after `toDecimalPlaces(scale, ROUND_HALF_EVEN)`),
  store without trailing zeros beyond the declared scale.
- Never `SUM()` monetary columns in SQL. Aggregate in the domain layer (v1), or in a disposable cache
  table if one is ever added.
- Comparison/sorting by numeric value is not possible in SQL for `TEXT`; sort by `date`/`id` and
  order in the application when needed. At this data volume this is a non-issue.
- A `CHECK` constraint enforces the regex at the database boundary as a second line of defence.
  SQLite has no native regex; use `GLOB` plus length checks, or validate in a trigger. Simpler:
  a trigger `BEFORE INSERT/UPDATE` calling a small `is_decimal()` SQL function is not available in
  D1, so validation lives in the application and a `CHECK (length(...) < 64)` guards abuse.

## 2. Entity overview

v1 stores only authoritative data:

```
users ──< portfolio_members >── portfolios ──< accounts
                                    │
                                    ├──< transactions >── instruments ──< instrument_identifiers
                                    │        │
                                    │        ├──< transaction_links
                                    │        └──< corporate_actions
                                    │
                                    ├──< manual_valuations
                                    └──< sync_jobs

prices >── instruments
fx_rates (independent, keyed by base/quote/date)
auth_backup_codes, auth_attempts
audit_log (append-only)
```

`lots`, `lot_consumptions`, `positions`, `positions_daily`, `valuations` and
`performance_snapshots` are **not v1 tables**. They are derived in memory from the ledger and may be
added later as disposable memoized caches (see §3.9 and §5).

## 3. Core tables

### 3.1 `users`

```sql
CREATE TABLE users (
  id                TEXT PRIMARY KEY,              -- ulid
  email             TEXT NOT NULL UNIQUE,          -- owner identity; no public signup
  display_name      TEXT,
  base_currency     TEXT NOT NULL DEFAULT 'EUR',   -- ISO 4217
  locale            TEXT NOT NULL DEFAULT 'en-IE',
  timezone          TEXT NOT NULL DEFAULT 'Europe/Dublin',
  session_version   INTEGER NOT NULL DEFAULT 1,    -- bump to revoke every session
  last_login_at     TEXT,
  created_at        TEXT NOT NULL,                 -- ISO 8601 UTC
  updated_at        TEXT NOT NULL
);
```

The TOTP secret and session signing key are **Worker secrets**, never database rows. Only
`session_version` and the backup-code hashes are persisted. See
[13-authentication.md](./13-authentication.md).

```sql
CREATE TABLE auth_backup_codes (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id),
  code_hash   TEXT NOT NULL UNIQUE,   -- SHA-256 of the plaintext code
  created_at  TEXT NOT NULL,
  used_at     TEXT
);
CREATE INDEX idx_backup_codes_user ON auth_backup_codes(user_id, used_at);

CREATE TABLE auth_attempts (
  id           TEXT PRIMARY KEY,
  ip_hash      TEXT NOT NULL,         -- SHA-256 of CF-Connecting-IP
  attempted_at TEXT NOT NULL,
  success      INTEGER NOT NULL CHECK (success IN (0,1))
);
CREATE INDEX idx_auth_attempts_ip ON auth_attempts(ip_hash, attempted_at);
```

### 3.2 `portfolios`

```sql
CREATE TABLE portfolios (
  id                TEXT PRIMARY KEY,
  owner_user_id     TEXT NOT NULL REFERENCES users(id),
  name              TEXT NOT NULL,
  base_currency     TEXT NOT NULL DEFAULT 'EUR',
  fiscal_year_start TEXT NOT NULL DEFAULT '01-01', -- MM-DD
  is_archived       INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0,1)),
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX idx_portfolios_owner ON portfolios(owner_user_id);
```

### 3.3 `portfolio_members` (multiuser readiness, unused in v1)

```sql
CREATE TABLE portfolio_members (
  portfolio_id TEXT NOT NULL REFERENCES portfolios(id),
  user_id      TEXT NOT NULL REFERENCES users(id),
  role         TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  created_at   TEXT NOT NULL,
  PRIMARY KEY (portfolio_id, user_id)
);
```

### 3.4 `accounts`

A broker, bank, or cash account. Cash is tracked per account and currency.

```sql
CREATE TABLE accounts (
  id            TEXT PRIMARY KEY,
  portfolio_id  TEXT NOT NULL REFERENCES portfolios(id),
  name          TEXT NOT NULL,                    -- e.g. "DEGIRO", "IBKR"
  broker        TEXT,
  account_type  TEXT NOT NULL CHECK (account_type IN ('broker','bank','cash','pension','other')),
  currency      TEXT NOT NULL,
  external_ref  TEXT,                             -- masked account number
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);
CREATE INDEX idx_accounts_portfolio ON accounts(portfolio_id);
```

### 3.5 `instruments`

```sql
CREATE TABLE instruments (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN
                   ('stock','etf','fund','bond','crypto','cash','option','other')),
  name           TEXT NOT NULL,
  short_name     TEXT,
  currency       TEXT NOT NULL,        -- trading/quote currency
  exchange       TEXT,                 -- MIC when known, e.g. XETR, XNYS
  ticker         TEXT,
  isin           TEXT,
  figi           TEXT,
  country        TEXT,                 -- ISO 3166-1 alpha-2
  sector         TEXT,
  is_active      INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  UNIQUE (exchange, ticker)
);
CREATE INDEX idx_instruments_isin ON instruments(isin);
CREATE INDEX idx_instruments_figi ON instruments(figi);
```

Identifiers are messy in practice (a ticker can move exchange, an ISIN can have multiple listings).
Keep a normalised identifier table for many-to-one mappings:

```sql
CREATE TABLE instrument_identifiers (
  instrument_id TEXT NOT NULL REFERENCES instruments(id),
  scheme        TEXT NOT NULL CHECK (scheme IN ('ticker','isin','figi','cusip','sedol','wkn','coingecko','other')),
  value         TEXT NOT NULL,
  exchange      TEXT,
  is_primary    INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1)),
  PRIMARY KEY (instrument_id, scheme, value, COALESCE(exchange,''))
);
CREATE INDEX idx_instrument_identifiers_lookup ON instrument_identifiers(scheme, value);
```

> SQLite does not allow expressions in `PRIMARY KEY`; the generated migration will use a plain
> composite key plus a unique index on the normalised expression. This is a known detail to fix
> during implementation.

### 3.6 `transactions` (the ledger)

Append-only. Corrections are new transactions of type `CORRECTION` linked to the original, or a
reversal pair. Never `UPDATE` amounts.

```sql
CREATE TABLE transactions (
  id                TEXT PRIMARY KEY,
  portfolio_id      TEXT NOT NULL REFERENCES portfolios(id),
  account_id        TEXT NOT NULL REFERENCES accounts(id),
  instrument_id     TEXT REFERENCES instruments(id),  -- null for pure cash movements
  type              TEXT NOT NULL CHECK (type IN (
                      'BUY','SELL',
                      'DIVIDEND','INTEREST','COUPON',
                      'FEE','TAX','WITHHOLDING_TAX',
                      'DEPOSIT','WITHDRAWAL',
                      'FX_CONVERSION',
                      'SPLIT','REVERSE_SPLIT','MERGER','SPINOFF',
                      'RETURN_OF_CAPITAL',
                      'TRANSFER_IN','TRANSFER_OUT',
                      'CORRECTION','ADJUSTMENT')),
  trade_date        TEXT NOT NULL,               -- ISO date, local to exchange
  settlement_date   TEXT,
  quantity          TEXT,                        -- decimal string; null for cash-only
  unit_price        TEXT,                        -- in transaction currency
  gross_amount      TEXT NOT NULL,               -- signed? see convention below
  fees              TEXT NOT NULL DEFAULT '0',
  taxes             TEXT NOT NULL DEFAULT '0',
  currency          TEXT NOT NULL,               -- ISO 4217
  fx_rate_to_base   TEXT,                        -- optional override, base per 1 currency
  fx_rate_date      TEXT,
  base_currency     TEXT NOT NULL,               -- portfolio base at time of entry
  cash_effect       TEXT NOT NULL,               -- signed change in account cash, in `currency`
  note              TEXT,
  external_id       TEXT,                        -- broker reference for idempotent import
  source            TEXT NOT NULL DEFAULT 'manual'
                     CHECK (source IN ('manual','csv','api','correction')),
  created_at        TEXT NOT NULL,
  created_by        TEXT REFERENCES users(id),
  UNIQUE (portfolio_id, external_id)
);
CREATE INDEX idx_tx_portfolio_date ON transactions(portfolio_id, trade_date, id);
CREATE INDEX idx_tx_instrument_date ON transactions(instrument_id, trade_date, id);
CREATE INDEX idx_tx_account_date ON transactions(account_id, trade_date, id);
```

**Sign convention** (single, documented, tested):

- `quantity` is always positive for BUY / TRANSFER_IN / DIVIDEND-in-shares; negative for
  SELL / TRANSFER_OUT. A split is expressed via ratio, not quantity.
- `gross_amount` is the absolute consideration (positive), excluding fees and taxes.
- `cash_effect` is signed and is the authoritative cash movement:
  - BUY: `-(gross_amount + fees + taxes)`
  - SELL: `+(gross_amount - fees - taxes)`
  - DEPOSIT / DIVIDEND / INTEREST / COUPON: `+gross_amount`
  - WITHDRAWAL: `-gross_amount`
  - FEE / TAX: `-fees` or `-taxes`
  - TRANSFER_IN / TRANSFER_OUT: `0` unless cash is also transferred
- Fees/taxes are always positive magnitudes; `cash_effect` already accounts for them.
- The domain validator checks the expected `cash_effect` per transaction type before insert.

### 3.7 `transaction_links`

For corrections, merges, transfer pairs, and split references.

```sql
CREATE TABLE transaction_links (
  id             TEXT PRIMARY KEY,
  from_tx_id     TEXT NOT NULL REFERENCES transactions(id),
  to_tx_id       TEXT NOT NULL REFERENCES transactions(id),
  relation       TEXT NOT NULL CHECK (relation IN ('corrects','reverses','transfers','merges','spinoffs','relates_to')),
  created_at     TEXT NOT NULL,
  UNIQUE (from_tx_id, to_tx_id, relation)
);
```

### 3.8 `corporate_actions`

Splits and similar events affect quantity, not cash. They must be applied to lots by date.

```sql
CREATE TABLE corporate_actions (
  id             TEXT PRIMARY KEY,
  instrument_id  TEXT NOT NULL REFERENCES instruments(id),
  type           TEXT NOT NULL CHECK (type IN ('split','reverse_split','merger','spinoff','return_of_capital','delisting')),
  effective_date TEXT NOT NULL,
  ratio_from     TEXT,          -- e.g. 2 for 2:1 split
  ratio_to       TEXT,          -- e.g. 1
  cash_amount    TEXT,          -- for return of capital / cash-in-lieu
  currency       TEXT,
  successor_instrument_id TEXT REFERENCES instruments(id),
  source         TEXT NOT NULL,
  source_url     TEXT,
  note           TEXT,
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_ca_instrument_date ON corporate_actions(instrument_id, effective_date);
```

### 3.9 Derived cache tables (optional, not part of v1)

> **v1 does not create these tables.** Lots, positions, daily valuations and performance snapshots are
> computed in memory from the ledger. The DDL below is the intended shape **only if** profiling later
> proves that an in-memory recomputation approaches the 10 ms CPU limit. Any of these tables must be
> droppable and rebuildable from authoritative data at any time.
>
> Do not add them speculatively. Phase 1–4 exit criteria require correctness without them; a cache is
> a performance optimisation, never a source of truth.

#### 3.9a `lots` (optional cache)

A lot is created on BUY/TRANSFER_IN and reduced on SELL/TRANSFER_OUT. `cost_basis` is in the lot's
acquisition currency; the base-currency cost basis is stored separately for reporting.

```sql
CREATE TABLE lots (
  id                 TEXT PRIMARY KEY,
  portfolio_id       TEXT NOT NULL REFERENCES portfolios(id),
  instrument_id      TEXT NOT NULL REFERENCES instruments(id),
  open_tx_id         TEXT NOT NULL REFERENCES transactions(id),
  acquired_date      TEXT NOT NULL,
  quantity_original  TEXT NOT NULL,
  quantity_remaining TEXT NOT NULL,
  unit_cost          TEXT NOT NULL,       -- includes allocated fees, per unit
  cost_currency      TEXT NOT NULL,
  fx_rate_to_base    TEXT NOT NULL,       -- at acquisition
  base_unit_cost     TEXT NOT NULL,
  closed_at          TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE INDEX idx_lots_open ON lots(portfolio_id, instrument_id, acquired_date)
  WHERE quantity_remaining > '0';   -- NOTE: text comparison is unsafe; see §7
```

> The partial index above is intentionally flagged: textual `> '0'` is lexicographic. Use a
> generated integer column `is_open` (0/1) maintained by the lot engine, and index on that instead.

#### 3.9b `lot_consumptions` (optional cache)

```sql
CREATE TABLE lot_consumptions (
  id             TEXT PRIMARY KEY,
  sell_tx_id     TEXT NOT NULL REFERENCES transactions(id),
  lot_id         TEXT NOT NULL REFERENCES lots(id),
  quantity       TEXT NOT NULL,
  proceeds       TEXT NOT NULL,       -- allocated share of net proceeds
  cost_basis     TEXT NOT NULL,       -- allocated share of lot cost
  currency       TEXT NOT NULL,
  realized_gain  TEXT NOT NULL,
  base_realized_gain TEXT NOT NULL,
  created_at     TEXT NOT NULL
);
CREATE INDEX idx_lot_consumptions_sell ON lot_consumptions(sell_tx_id);
```

### 3.10 `prices`

Daily close prices, one row per instrument per date per source. Multiple sources allowed; the
resolver picks by priority and records which one was used.

```sql
CREATE TABLE prices (
  instrument_id  TEXT NOT NULL REFERENCES instruments(id),
  price_date     TEXT NOT NULL,
  close          TEXT NOT NULL,
  open           TEXT,
  high           TEXT,
  low            TEXT,
  volume         TEXT,
  currency       TEXT NOT NULL,
  source         TEXT NOT NULL,           -- provider id, or 'manual'
  quality        TEXT NOT NULL CHECK (quality IN ('observed','derived','estimated','carried_forward','stale','manual','unavailable')),
  fetched_at     TEXT NOT NULL,
  PRIMARY KEY (instrument_id, price_date, source)
);
CREATE INDEX idx_prices_date ON prices(price_date);
```

Manual unit prices are stored here with `source='manual'`. They are authoritative for the entered
date and are never overwritten by an automatic refresh.

### 3.11 `manual_valuations`

For instruments where a unit price is not meaningful (unlisted funds, private holdings, whole-position
valuations). A manual total value overrides the computed `quantity × price` for that instrument/date.

```sql
CREATE TABLE manual_valuations (
  id             TEXT PRIMARY KEY,
  portfolio_id   TEXT NOT NULL REFERENCES portfolios(id),
  instrument_id  TEXT REFERENCES instruments(id),   -- NULL = portfolio-level value
  valuation_date TEXT NOT NULL,
  unit_price     TEXT,                              -- optional, in `currency`
  total_value    TEXT,                              -- optional, in `currency`
  currency       TEXT NOT NULL,
  note           TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  CHECK (unit_price IS NOT NULL OR total_value IS NOT NULL)
);
CREATE UNIQUE INDEX idx_manual_valuation_unique
  ON manual_valuations(portfolio_id, IFNULL(instrument_id,''), valuation_date);
CREATE INDEX idx_manual_valuation_date
  ON manual_valuations(portfolio_id, valuation_date);
```

### 3.12 `fx_rates`

Historical rates are immutable and preserved. `rate` = units of `quote` per 1 `base`.

```sql
CREATE TABLE fx_rates (
  base_currency  TEXT NOT NULL,
  quote_currency TEXT NOT NULL,
  rate_date      TEXT NOT NULL,
  rate           TEXT NOT NULL,
  source         TEXT NOT NULL,           -- 'ecb' | 'frankfurter' | 'manual'
  quality        TEXT NOT NULL CHECK (quality IN ('observed','derived','carried_forward','stale','manual','unavailable')),
  fetched_at     TEXT NOT NULL,
  PRIMARY KEY (base_currency, quote_currency, rate_date, source)
);
CREATE INDEX idx_fx_date ON fx_rates(rate_date);
```

EUR-based storage: ECB publishes EUR→X. To get X→Y, derive `rate(X→Y) = rate(EUR→Y) / rate(EUR→X)`
and mark `quality='derived'`. Store the derived pair too if it is used often, with provenance.

### 3.13 Optional portfolio and performance caches (not v1)

Like §3.9, these tables are **not created in v1**. They are documented only as the shape of a possible
memoization layer; each must be droppable and rebuildable from authoritative data.

#### 3.13a `positions` (optional cache)

One row per portfolio/instrument for the latest state, plus a daily history table.

```sql
CREATE TABLE positions (
  portfolio_id    TEXT NOT NULL REFERENCES portfolios(id),
  instrument_id   TEXT NOT NULL REFERENCES instruments(id),
  quantity        TEXT NOT NULL,
  avg_cost        TEXT NOT NULL,
  cost_currency   TEXT NOT NULL,
  cost_basis_base TEXT NOT NULL,
  market_price    TEXT,
  market_price_date TEXT,
  market_value_base TEXT,
  unrealized_gain_base TEXT,
  updated_at      TEXT NOT NULL,
  PRIMARY KEY (portfolio_id, instrument_id)
);

CREATE TABLE positions_daily (
  portfolio_id    TEXT NOT NULL REFERENCES portfolios(id),
  instrument_id   TEXT NOT NULL REFERENCES instruments(id),
  as_of_date      TEXT NOT NULL,
  quantity        TEXT NOT NULL,
  cost_basis_base TEXT NOT NULL,
  market_value_base TEXT,
  price_quality   TEXT NOT NULL,
  PRIMARY KEY (portfolio_id, instrument_id, as_of_date)
);
CREATE INDEX idx_positions_daily_date ON positions_daily(portfolio_id, as_of_date);
```

#### 3.13b `valuations` (optional cache)

```sql
CREATE TABLE valuations (
  portfolio_id      TEXT NOT NULL REFERENCES portfolios(id),
  as_of_date        TEXT NOT NULL,
  base_currency     TEXT NOT NULL,
  cash_value        TEXT NOT NULL,
  securities_value  TEXT NOT NULL,
  total_value       TEXT NOT NULL,
  net_external_flow TEXT NOT NULL,     -- deposits - withdrawals on that date
  twr_daily         TEXT,              -- daily sub-period return
  twr_cumulative    TEXT,              -- chained from inception (or window start)
  is_complete       INTEGER NOT NULL DEFAULT 1 CHECK (is_complete IN (0,1)),
  quality           TEXT NOT NULL,
  computed_at       TEXT NOT NULL,
  PRIMARY KEY (portfolio_id, as_of_date)
);
```

When this optional cache exists, charts may read it. In v1 the same series is computed on demand from
the ledger + prices + `fx_rates` + manual values; the cache is never required.

#### 3.13c `performance_snapshots` (optional cache)

Cached scalar metrics per period so the dashboard does not recompute XIRR on every load.

```sql
CREATE TABLE performance_snapshots (
  portfolio_id   TEXT NOT NULL REFERENCES portfolios(id),
  as_of_date     TEXT NOT NULL,
  period         TEXT NOT NULL CHECK (period IN ('1M','3M','6M','YTD','1Y','3Y','5Y','ALL')),
  twr            TEXT,
  mwr            TEXT,               -- XIRR
  volatility     TEXT,
  max_drawdown   TEXT,
  computed_at    TEXT NOT NULL,
  PRIMARY KEY (portfolio_id, as_of_date, period)
);
```

### 3.14 `sync_jobs` / `sync_runs`

Resumable work queue in D1 (not Cloudflare Queues).

```sql
CREATE TABLE sync_jobs (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('prices','fx','fundamentals','backfill')),
  portfolio_id   TEXT REFERENCES portfolios(id),
  payload        TEXT,                 -- JSON
  status         TEXT NOT NULL CHECK (status IN ('pending','running','done','failed','dead')),
  attempts       INTEGER NOT NULL DEFAULT 0,
  cursor         TEXT,
  run_after      TEXT NOT NULL,
  last_error     TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);
CREATE INDEX idx_sync_jobs_pending ON sync_jobs(status, run_after);

CREATE TABLE sync_runs (
  id             TEXT PRIMARY KEY,
  job_id         TEXT REFERENCES sync_jobs(id),
  provider       TEXT,
  started_at     TEXT NOT NULL,
  finished_at    TEXT,
  requests       INTEGER NOT NULL DEFAULT 0,
  rows_written   INTEGER NOT NULL DEFAULT 0,
  status         TEXT NOT NULL,
  error          TEXT
);
```

### 3.15 `provider_usage`

Tracks free-tier consumption so the app can refuse calls before hitting limits.

```sql
CREATE TABLE provider_usage (
  provider     TEXT NOT NULL,
  window_start TEXT NOT NULL,          -- minute/day/month bucket start
  window_kind  TEXT NOT NULL CHECK (window_kind IN ('minute','day','month')),
  calls        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, window_kind, window_start)
);
```

### 3.16 `audit_log`

```sql
CREATE TABLE audit_log (
  id          TEXT PRIMARY KEY,
  user_id     TEXT REFERENCES users(id),
  action      TEXT NOT NULL,           -- 'transaction.create', 'portfolio.update', ...
  entity_type TEXT NOT NULL,
  entity_id   TEXT,
  before_hash TEXT,
  after_hash  TEXT,
  metadata    TEXT,                    -- JSON, no secrets
  created_at  TEXT NOT NULL
);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id, created_at);
```

### 3.17 `app_settings`

```sql
CREATE TABLE app_settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
```

## 4. Indexing and D1 considerations

- D1 is SQLite: indexes are cheap but every write pays for them. Start with the indexes listed;
  add only after measuring.
- `db.batch()` groups statements into one invocation for the 50-queries-per-invocation limit.
- Foreign keys: D1 supports `PRAGMA foreign_keys`; generated migrations should include
  `PRAGMA defer_foreign_keys = ON` inside batch transactions where order matters.
- `TEXT` primary keys (ULID) are used instead of autoincrement integers to allow offline/import
  generation and future merging without ID collisions. ULIDs sort by time as strings.
- `prices` and `fx_rates` are append-keyed by source, so a manual value and an automatic value can
  coexist; the resolver chooses one and records the choice in the response.
- SQLite `STRICT` tables are recommended where supported by D1 (`CREATE TABLE ... STRICT`) to catch
  type mistakes early. Verify D1 support before adopting; otherwise use `CHECK` constraints.
- D1 has a **50 MB result-size limit** (effective 2026-11-04) and **100 bound parameters per query**.
  Bulk inserts must be chunked (e.g. 50 rows × 6 columns per statement).

## 5. Derived-data lifecycle (v1: no lifecycle)

```
read request
   → load authoritative rows for the portfolio up to asOfDate (batched)
   → replay transactions in (trade_date, priority, id) order
   → FIFO lots + cash + positions + realized gains (in memory)
   → resolve prices/FX/manual values for the date
   → valuation + (when requested and data is complete) TWR/XIRR
   → return JSON; write nothing
```

Transaction writes do **not** update derived state. The next read recomputes from the ledger, so a bug
fix changes the answer immediately and there is no cache to invalidate.

Work is bounded by:

- `MAX_TRANSACTIONS_INLINE` (default 5,000) for a single request;
- `MAX_CHART_POINTS` (default 400);
- a date-range parameter for long histories;
- returning `LIMIT_EXCEEDED` with a narrower-range suggestion when a bound is hit.

If profiling later shows the dashboard approaching 10 ms CPU, add **one** optional table
(`portfolio_daily`) and one idempotent rebuild command. Do not introduce per-instrument dirty ranges or
job cursors for v1.

## 6. Retention and size estimate

Realistic single-user volume: ~1,000 transactions/year, ~50 instruments, ~250 price rows/instrument/year,
~250 valuation rows/year.

| Table             | Rows after 10 years | Approx size |
| ----------------- | ------------------- | ----------- |
| transactions      | 10k                 | ~5 MB       |
| prices            | 125k                | ~20 MB      |
| fx_rates          | ~10k                | ~1 MB       |
| manual_valuations | ~2.5k               | <1 MB       |
| audit_log         | ~20k                | ~3 MB       |

Total well under the 500 MB free database limit. Derived tables are absent in v1, so the risk is
**row reads/day** if a request scans full history. Mitigation is bounded reads, indexes on
`(portfolio_id, trade_date, id)`, and optional date ranges — not precomputed projections.

## 7. Known schema issues to resolve before implementation

1. If optional lot caches are added later, a partial index on text quantity is unsafe; use a
   maintained `is_open` integer column.
2. `instrument_identifiers` composite key with `COALESCE` is not valid in a `PRIMARY KEY`; use
   `UNIQUE(instrument_id, scheme, value, exchange)` and treat `NULL` exchange via a sentinel `''`.
3. Decide whether to use SQLite `STRICT` tables (verify D1 support at the chosen
   `compatibility_date`).
4. Confirm D1's `PRAGMA foreign_keys` default behaviour in the target compatibility date.
5. Money `CHECK` constraints need a D1-compatible validation approach (application-level is the
   baseline).
6. Confirm expression indexes (`IFNULL(instrument_id,'')`) are accepted by the D1 migration runner;
   if not, use a sentinel empty string column with a foreign key only when non-empty.
