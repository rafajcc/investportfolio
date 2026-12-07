# 15 — Phase 1 As-Built Record

Status: **implemented and locally verified on 2026-12-04**. Not deployed. Phase 2 not started.

Phase 1 delivered the transaction ledger, account-scoped FIFO engine, multi-currency cash, manual
valuations, positions, a JSON API and a functional single-page UI. It deliberately contains no market
data provider, no automatic prices, no TWR, no XIRR, no charts and no importer implementation.

Production deployment remains blocked on the Cloudflare account-owner steps that were already
documented for Phase 0. **Phase 2 requires explicit authorization.**

## 1. What Phase 1 had to prove

| Requirement                                         | Result                                                                                                |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Portfolios with archive/edit and EUR default        | Done; `portfolios`, create/edit/archive                                                               |
| Asset catalog with optional identifiers             | Done; `assets`, unique ISIN when present, extensible asset types                                      |
| Financial accounts for brokers/institutions         | Done; `financial_accounts`, account-scoped positions and cash                                         |
| Append-only transaction ledger                      | Done; inserts only, corrections as linked `ADJUSTMENT` rows                                           |
| Required ledger types                               | Done; `BUY`, `SELL`, `DIVIDEND`, `DEPOSIT`, `WITHDRAWAL`, `FEE`, `TAX`, `FX_CONVERSION`, `ADJUSTMENT` |
| FIFO engine independent of API/UI                   | Done; `src/domain/ledger/*`, pure functions, replayed in memory                                       |
| Reject oversells                                    | Done; `INSUFFICIENT_LOTS`, HTTP 422, no row inserted                                                  |
| Realized and remaining FIFO cost                    | Done; mandatory fee-free example passes                                                               |
| Multi-currency cash from the ledger                 | Done; independent `(account, currency)` buckets                                                       |
| Deposits, withdrawals, dividends, withholding, FX   | Done; gross/withholding/net and historical FX stored                                                  |
| Manual valuations only, never invent prices         | Done; `asset_valuations`, absent valuation leaves unrealized `null`                                   |
| Positions per account and consolidated by portfolio | Done; `accountPositions` and `positions`                                                              |
| Decimal precision                                   | Done; `decimal.js@10.6.0`, decimal `TEXT`, explicit scales                                            |
| Simple functional UI                                | Done; portfolio/account/asset/transaction/valuation/cash/history views                                |
| Cloudflare Workers + D1 compatible                  | Done; D1 migrations, no Node-only runtime APIs in the Worker                                          |
| Preserve Phase 0 auth/infrastructure                | Preserved; only additive route registration and error mapping                                         |

## 2. As-built structure

```text
src/
  domain/
    dates.ts                  # ISO date guard
    errors.ts                 # expected domain failures
    ids.ts                    # ULID identifiers
    money/
      decimal.ts              # Decimal config, scales, canonical strings
      money.ts                # currency guards, allocation (largest remainder)
    ledger/
      types.ts                # domain transaction, lot, cash, position types
      transaction.ts          # validation, cash effects, FX rules
      fifo.ts                 # lot creation and consumption
      cash.ts                 # per-account/currency buckets
      positions.ts            # account positions and portfolio consolidation
      replay.ts               # deterministic replay entry point
  application/
    access.ts                 # portfolio/account ownership checks
    mappers.ts                # row -> contract mapping, latest valuation
    portfolio-service.ts      # portfolios and financial accounts
    asset-service.ts          # global asset catalog
    transaction-service.ts    # append, correct, replay snapshot
    valuation-service.ts      # manual valuation upsert/list
  http/
    dto/finance.ts            # Zod DTOs for finance endpoints
    lib/validation.ts         # body/query/path validation helpers
    routes/finance.ts         # session-protected finance API
  infrastructure/db/
    schema/finance.ts         # Drizzle tables
    repositories/finance-repository.ts
    migrations/0001_phase1_ledger_core.sql
    migrations/0002_phase1_manual_valuations.sql
  shared/finance-contracts.ts # API/UI contract types
  web/
    api/client.ts             # typed same-origin finance client
    pages/DashboardPage.tsx   # Phase 1 UI
tests/
  unit/money.test.ts
  unit/fifo.test.ts
  unit/ledger.test.ts
  integration/finance.test.ts
```

Phase 0 authentication, sessions, CSRF, rate limiting and health checks are unchanged.

## 3. Data model

Migrations: `0001_phase1_ledger_core.sql`, `0002_phase1_manual_valuations.sql`.

### `portfolios`

`id`, `owner_user_id`, `name`, `base_currency` (default `EUR`), `fiscal_year_start` (default `01-01`),
`is_archived`, timestamps. Portfolios are archived, never deleted.

### `financial_accounts`

`id`, `portfolio_id`, `name`, `institution`, `account_type` (`broker`, `bank`, `cash`, `pension`,
`other`), `currency`, `external_ref`, `is_archived`, timestamps. Cash is derived per account and
currency; there is no mutable balance table.

### `assets`

Global catalog: `id`, `name`, `asset_type`, optional `ticker`, `isin`, `market`, `country`, `sector`,
`industry`, `notes`, `quote_currency`, `is_manual_valuation`, `is_active`, timestamps.

Supported asset types are `stock`, `etf`, `mutual_fund`, `bond`, `cash`, `pension`, `deposit`,
`physical_gold`, `real_estate`, `other`. This keeps the catalog extensible without a migration.
A present ISIN is globally unique; multiple assets with no ISIN are allowed (SQLite treats `NULL` as
distinct).

### `transactions`

Append-only. Columns include portfolio, account, asset, type, trade/settlement date, quantity, unit
price, gross amount, commission, taxes, withholding tax, signed `cash_effect`, currency, historical
`fx_rate_to_base` and `fx_rate_date`, optional FX target currency/amount/rate, portfolio
`base_currency` at entry time, note, external reference, `correction_of`, timestamp and creator.

`cash_effect` is the authoritative signed cash movement. `(portfolio_id, external_ref)` is unique when
an external reference is supplied; an identical retry returns the stored transaction, while a different
payload under the same reference is rejected.

### `asset_valuations`

One manual unit-price assertion per `(portfolio, asset, valuation_date)`. Stores the historical
`fx_rate_to_base` used for the base-currency value. Re-entering the same asset/date updates the
assertion (it is not a ledger row). This is the only Phase 1 valuation source.

### `audit_log`

Append-only identifiers and non-sensitive metadata for portfolio, account, asset, transaction,
correction and valuation writes. Amounts and secrets are not copied into it. For a ledger write the
audit row is inserted in the same D1 batch as the transaction and its version guard, and for a manual
valuation the audit row shares the batch with the insert/update. A failed audit insert rolls the whole
write back instead of leaving an unaudited financial row.

## 4. Decimal and rounding rules

`decimal.js` is configured with internal precision `80` and half-even rounding. Internal precision is
wider than any accepted input so products and sums keep every accepted digit. Persistence uses the
canonical scales from [06-financial-calculations.md](./06-financial-calculations.md):

| Field      | Scale      | Input limit                  |
| ---------- | ---------- | ---------------------------- |
| Quantity   | 12         | 12 dp, 28 significant digits |
| Unit price | 10         | 10 dp, 28 significant digits |
| Money      | 8          | 8 dp, 28 significant digits  |
| FX rate    | 12         | 12 dp, 28 significant digits |
| Display    | 2, half-up | —                            |

Over-precision is rejected with `INVALID_DECIMAL` before any calculation; accepted input is never
silently rounded. Amounts are stored as canonical decimal `TEXT` (`normaliseDecimal` removes trailing
zeros), never as floating point. Allocation uses a deterministic largest-remainder method so per-lot
proceeds sum exactly to the disposal proceeds.

## 5. Transaction semantics

| Type            | Quantity        | Cash effect (`cash_effect`)                            | Notes                                            |
| --------------- | --------------- | ------------------------------------------------------ | ------------------------------------------------ |
| `BUY`           | positive        | `-(gross + commission + taxes + wht)`                  | Fees increase FIFO cost basis                    |
| `SELL`          | stored negative | `+(gross - commission - taxes - wht)`                  | Consumes lots in the same account                |
| `DIVIDEND`      | null            | `+(gross - withholding - taxes - comm)`                | Gross, withholding and net are all preserved     |
| `DEPOSIT`       | null            | `+amount`                                              | No fees/taxes                                    |
| `WITHDRAWAL`    | null            | `-amount`                                              | No fees/taxes                                    |
| `FEE` / `TAX`   | null            | `-amount`                                              | Optional `grossAmount` or matching fee/tax field |
| `FX_CONVERSION` | null            | `-source amount`                                       | Also credits `source × rate` in target currency  |
| `ADJUSTMENT`    | signed delta    | derived for quantity corrections; manual for cash-only | Must reference the corrected transaction         |

Rules enforced by the domain layer:

- Currencies must be three-letter ISO 4217 codes.
- A transaction in a non-base currency requires an explicit positive `fxRateToBase`; a base-currency
  transaction may omit it and must use `1` if supplied.
- Buy/sell/adjustment-with-quantity transactions must use the asset quote currency.
- A SELL cannot exceed the lots held in that account; the request fails with `INSUFFICIENT_LOTS`.
- Only `ADJUSTMENT` may carry `correctionOf`, and an adjustment cannot itself be corrected. Generic
  `POST /transactions` refuses to create an `ADJUSTMENT`; corrections must use the dedicated endpoint.
- A correction cannot predate the original and never updates the original row. Account, asset and
  currency are inherited from the original, so a correction cannot target another holding.
- Quantity corrections support only a negative delta on a `BUY` and a positive delta on a `SELL`.
  Positive `BUY` deltas, negative `SELL` deltas, and quantity deltas on `DIVIDEND`, `DEPOSIT`,
  `WITHDRAWAL`, `FEE`, `TAX` or `FX_CONVERSION` are rejected; those types accept cash-only corrections.
- A negative quantity correction reduces the corrected acquisition's own remaining lot at its
  original FIFO cost and recognizes no realized result. A positive quantity correction of a sale
  restores the original lots and reverses its result proportionally; cumulative reversals cannot
  exceed the quantity sold, and corrections never create a new lot at the correction price.
- A sale reversal is rejected with `INVALID_CORRECTION` when a later disposal exists on the same
  account and asset. Restoring earlier units would misattribute those later FIFO results; a new
  compensating trade is required instead.
- `cash_effect` is derived from the persisted rounded gross/commission/tax components, so the
  documented cash identity holds exactly at the money storage scale.
- A quantity correction is a mechanical reversal: its cash effect is derived from the correction's
  gross and fees and must offset the corrected trade. A supplied value that contradicts the quantity
  and gross is rejected with `INVALID_CORRECTION`. Cash-only corrections have no quantity to derive
  from, so their signed cash delta stays manual.
- The transaction row, its ledger-version guard and its audit event are written in one D1 batch. If
  any part fails, including the audit insert, nothing is persisted; there is no financial row without
  an audit row. `(portfolio_id, external_ref)` is unique when a reference is supplied and is treated as
  an idempotency key: an identical retry returns the stored transaction, while a different payload under
  the same reference is rejected with `CONFLICT` rather than appended twice.
- A single ledger replay is limited to **5,000 transactions** (`MAX_TRANSACTIONS_INLINE`); requests
  above the limit return `LIMIT_EXCEEDED` with a narrower-range suggestion.
- Gross amount, when supplied for a buy/sell, must match quantity × unit price at money scale.
- FX target amount, when supplied, must match source × rate at money scale.
- Ledger writes claim a database-enforced `(portfolio_id, version)` and insert atomically with the
  transaction; a concurrent writer re-validates instead of double-inserting a sale.
- The base currency cannot change once any transaction or valuation exists (`CONFLICT`).

## 6. FIFO, cash and positions

### FIFO

Lots are created per account and asset. Acquisition cost is
`gross + commission + taxes` in the transaction currency; the historical FX rate produces the base
cost. Consumption is ordered by ledger replay order (`tradeDate`, then `createdAt`, then `id`).

The mandatory fee-free example is an automated test:

```text
BUY 10 @ 100 EUR
BUY 10 @ 120 EUR
SELL 12 @ 130 EUR
→ consume 10 then 2
→ remaining quantity 8
→ remaining FIFO cost 960 EUR
→ gross realized result 320 EUR before expenses
```

Partial and full sales, oversell rejection, commissions, withholding and corrections are also covered.

### Cash

Cash is derived on every read per `(account, currency)`:

```text
balance = Σ cash_effect of transactions in that account/currency
```

FX conversions move value between two buckets; the target bucket’s historical base cost basis is
derived from the source amount and the conversion rate. Negative cash is allowed but emits a warning
because a broker may permit borrowing. `baseCostBasis` is a historical cost basis, not a current FX
market value.

### Positions

`accountPositions` are per account and asset; `positions` consolidate by portfolio and asset. Each
position exposes quantity, acquisition/remaining FIFO cost, display-only average unit cost, realized
result in local and base currency, and unrealized result only when a manual valuation exists.

A missing valuation sets `unrealizedResult` and `baseUnrealizedResult` to `null` and adds a warning.
No price is invented. The latest manual valuation at or before the requested `asOf` date wins; future
valuations are never used.

## 7. API surface

All routes below require a valid session and the existing CSRF rules for mutations.

| Method | Route                                                       | Purpose                                  |
| ------ | ----------------------------------------------------------- | ---------------------------------------- |
| GET    | `/api/portfolios`                                           | List owned portfolios                    |
| POST   | `/api/portfolios`                                           | Create portfolio                         |
| GET    | `/api/portfolios/:portfolioId`                              | Portfolio plus its financial accounts    |
| PATCH  | `/api/portfolios/:portfolioId`                              | Edit or archive/restore                  |
| GET    | `/api/portfolios/:portfolioId/accounts`                     | List accounts                            |
| POST   | `/api/portfolios/:portfolioId/accounts`                     | Create account                           |
| GET    | `/api/assets`                                               | Global asset catalog                     |
| POST   | `/api/assets`                                               | Create asset                             |
| PATCH  | `/api/assets/:assetId`                                      | Edit/archive asset                       |
| GET    | `/api/portfolios/:portfolioId/transactions`                 | Filtered transaction history             |
| POST   | `/api/portfolios/:portfolioId/transactions`                 | Append transaction                       |
| POST   | `/api/portfolios/:portfolioId/transactions/:id/corrections` | Append correction                        |
| GET    | `/api/portfolios/:portfolioId/ledger`                       | Replayed positions, cash, lots, warnings |
| GET    | `/api/portfolios/:portfolioId/valuations`                   | List manual valuations                   |
| POST   | `/api/portfolios/:portfolioId/valuations`                   | Upsert manual valuation                  |

`GET /ledger` and `GET /valuations` accept `asOf=YYYY-MM-DD`. `GET /transactions` accepts `assetId`,
`accountId`, `type`, `from`, `to` and `limit` (max 500).

Domain errors map to HTTP as follows: `NOT_FOUND` → 404, `CONFLICT` → 409,
`INSUFFICIENT_LOTS` and `LIMIT_EXCEEDED` → 422, all other expected validation/currency/correction
errors → 400. Errors use the existing `{ "error": { "code", "message", "requestId" } }` envelope.

## 8. UI

`DashboardPage` replaces the Phase 0 placeholder home page and is intentionally an operational form
surface, not a dashboard:

- portfolio selector, creation, archive/restore;
- account creation and list;
- asset creation and catalog list;
- manual valuation entry and recent valuations;
- transaction entry for all creatable ledger types with conditional fields;
- append-only correction form on each history row;
- consolidated or account-scoped positions, including explicit “No valuation”;
- cash by account and currency, base cost basis, negative-cash styling;
- open FIFO lots and warning list;
- full transaction history with fees/taxes/withholding and correction links.

No chart, market-data badge, benchmark or performance metric is offered.

## 9. Verification performed locally

Environment: Node `22.15.0`, npm `10.9.2`, Windows, Workerd through the Cloudflare Vitest plugin.

```text
npm run typecheck    → exit 0
npm run lint         → exit 0
npm run format:check → exit 0 after `npm run format`
npm test             → 8 files, 51 tests passed
npm run build        → client and Worker bundles built
```

Build output during this verification: Worker about `596 kB` raw / `140 kB` gzip; client JS about
`255 kB` raw / `77 kB` gzip; CSS about `12 kB` raw / `3.4 kB` gzip.

### Automated test inventory

| File                                | Coverage                                                                                                                                                                                  |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/money.test.ts`          | decimal normalisation, half-even persistence, half-up display, exact allocation, FX conversion                                                                                            |
| `tests/unit/fifo.test.ts`           | mandatory FIFO example, partial/full sales, oversell rejection, fees, FX, correction delta                                                                                                |
| `tests/unit/ledger.test.ts`         | dividends/withholding, cash, FX conversion, corrections, full replay determinism, base-currency math                                                                                      |
| `tests/integration/finance.test.ts` | auth requirement, portfolios/accounts/assets, ISIN conflict, FIFO API replay, oversell, dividends, multi-currency, currency mismatch, valuations, upserts, corrections, account ownership |
| Phase 0 suites                      | auth, health, TOTP, backup codes still pass                                                                                                                                               |

A latent Phase 0 test flake was fixed: `tamperSessionToken` previously flipped the last base64url
character of the signature, whose unused low bits can decode to the same HMAC bytes. It now tampers
the signed payload, making the rejection deterministic.

## 10. Deliberate deviations and limitations

| Item                                                | Phase 1 status                                                                                 |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `financial_accounts` / `assets` naming              | Used instead of `accounts` / `instruments`, preserving the documented semantics                |
| `correction_of` column                              | Used instead of a separate `transaction_links` table                                           |
| Corporate actions (splits, mergers, spinoffs)       | Not implemented; unsupported actions are rejected rather than guessed                          |
| `ADJUSTMENT` negative quantity                      | Reduces the corrected acquisition's own lot at zero realized result; it is a delta, not a sale |
| Manual total-value valuations                       | Only manual unit prices are implemented; total-value override is later work                    |
| Automatic prices/FX, provider adapters              | Not implemented; no network calls, no API keys                                                 |
| CSV/Excel importers                                 | Seam preserved through `external_ref` uniqueness; no importer code                             |
| Idempotency without `external_ref`                  | A retry that omits the reference can still create a second entry; supply a stable reference    |
| Dividend forecasts/events                           | Data model keeps gross, withholding, net and FX; no forecast engine                            |
| Full net worth / pensions / physical gold valuation | Asset catalog accepts the types; no cross-asset net-worth calculation                          |
| TWR, XIRR, drawdown, allocation charts              | Not implemented; Phase 4 territory                                                             |
| Derived persistence                                 | None; lots, cash, positions and valuations are rebuilt on read                                 |
| Deployment                                          | Still not deployed; Phase 0 owner gate applies                                                 |

### Interpretation notes

- `totalAcquisitionCost` on a position is the acquisition cost of the units still held, so it equals
  `remainingFifoCost` in Phase 1. It is not a lifetime purchases total.
- Average unit cost is display-only and must not be used as a tax cost basis.
- FIFO cost is not a jurisdiction-specific tax cost. No tax compliance is claimed.
- Base-currency cash `baseCostBasis` uses historical transaction FX, not a current FX mark.

## 11. Phase 2 gate

Phase 2 (valuation dashboard, charts, provider seams, performance) must not start without explicit
authorization and is explicitly out of scope for the Phase 1 ledger remediation. The recommended next
step is still the encrypted export/restore milestone from Phase 0, so real portfolio data is not
entered without a tested way to get it back out. The Phase 1 schema and API are designed so importers
and providers can be added without rewriting the ledger.
