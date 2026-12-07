# 04 — Modules and Responsibilities

Each module has one job, a defined input/output, and an explicit "does not do" list. This is the
contract used to keep the domain pure and the Worker cheap.

## 1. `domain/money`

| Item                           | Responsibility                                                                      |
| ------------------------------ | ----------------------------------------------------------------------------------- |
| `parseDecimal(input: string)`  | Validate canonical format, return `Decimal`                                         |
| `formatDecimal(value, scale)`  | Deterministic half-even rounding + string output                                    |
| `Money`                        | `{ amount: Decimal, currency: CurrencyCode }`; add/sub/mul/div with currency checks |
| `convert(money, rate, target)` | Apply FX with explicit rate + provenance                                            |
| `allocate(amount, weights)`    | Largest-remainder allocation so splits sum exactly                                  |

Does not: know about accounts, dates, or presentation formatting (symbols/locale).

## 2. `domain/ledger`

| Item                   | Responsibility                                                      |
| ---------------------- | ------------------------------------------------------------------- |
| `Transaction` types    | Discriminated union per transaction type with required fields       |
| `validateTransaction`  | Enforce sign conventions, positive fees, quantity/price consistency |
| `FifoEngine`           | Consume lots FIFO, produce `LotConsumption[]` + realized gains      |
| `applyCorporateAction` | Adjust lot quantities/cost for splits, mergers, return of capital   |
| `cashMovement`         | Derive signed cash effect for every transaction type                |
| `LedgerReplay`         | Fold an ordered transaction stream into lots + cash + realized P&L  |

Invariants enforced here:

- sum of consumed quantity per sell = sell quantity (within 0 tolerance, exact decimals);
- remaining quantity per lot ≥ 0;
- cost basis allocated across consumptions sums exactly to the lot's cost;
- realized gain + remaining cost basis = original cost basis + adjustments.

## 3. `domain/portfolio`

| Item                | Responsibility                                                    |
| ------------------- | ----------------------------------------------------------------- |
| `resolvePrice`      | Pick manual → observed → carried-forward → unavailable for a date |
| `buildPosition`     | Aggregate open lots per instrument into a position                |
| `valuePortfolio`    | Convert positions + cash into base currency at a date             |
| `PortfolioSnapshot` | Immutable value object consumed by performance and UI             |

Does not: persist, fetch prices, or decide which price source to use.

## 4. `domain/performance`

| Item                   | Responsibility                                                                     |
| ---------------------- | ---------------------------------------------------------------------------------- |
| `classifyExternalFlow` | Distinguish deposits/withdrawals from dividends/fees/trades                        |
| `dailyReturn`          | Compute sub-period return using start/end values + external flows                  |
| `chainReturns`         | Link daily returns into TWR (geometric chaining)                                   |
| `xirr`                 | Solve for annualised money-weighted return; returns `Result` with convergence info |
| `maxDrawdown`          | Peak-to-trough on the valuation series                                             |
| `volatility`           | Sample standard deviation of daily returns, annualised (optional)                  |

Explicit assumptions are documented in [06-financial-calculations.md](./06-financial-calculations.md).

## 5. `domain/marketdata`

| Item                 | Responsibility                                                                          |
| -------------------- | --------------------------------------------------------------------------------------- |
| `DataPoint<T>`       | `{ value, asOf, source, quality, note? }`                                               |
| `Quality`            | `observed \| derived \| estimated \| stale \| carried_forward \| manual \| unavailable` |
| `MarketDataProvider` | Port interface (see 05)                                                                 |
| `InstrumentRef`      | Minimal identity needed to request data                                                 |
| `Series`             | Date-indexed, gap-aware series with `missingDates[]`                                    |

## 6. `application` use cases

| Use case             | Input                      | Output              | Side effects                             |
| -------------------- | -------------------------- | ------------------- | ---------------------------------------- |
| `addTransaction`     | validated DTO              | created tx          | insert + audit in one batch              |
| `correctTransaction` | original id, replacement   | correction pair     | inserts only, never updates              |
| `importCsv`          | file + mapping             | import report       | idempotent on `external_id`              |
| `getDashboard`       | portfolio, asOf            | snapshot            | reads + in-memory derivation             |
| `derivePortfolio`    | portfolio, asOf            | lots/cash/positions | pure; no writes                          |
| `setManualValuation` | instrument/date/value      | stored valuation    | upsert manual value + audit in one batch |
| `refreshQuotes`      | instrument list            | provider report     | writes prices                            |
| `refreshFx`          | currency pairs, date range | provider report     | writes fx_rates                          |
| `resolveInstrument`  | ISIN/ticker                | candidate list      | reads OpenFIGI, writes identifiers       |
| `runSyncJobs`        | batch size                 | jobs processed      | claims jobs, calls providers             |
| `exportBackup`       | —                          | SQL/JSON stream     | read-only                                |

There is no `rebuildProjections` use case in v1: derived values are never persisted. If a memoized
cache is added later, its rebuild is an admin-only, idempotent command.

Use cases return `Result<T, DomainError>` for expected failures (validation, insufficient lots,
provider unavailable) and throw only for programmer errors.

## 7. `infrastructure/db`

- `schema/*.ts`: Drizzle table definitions mirroring §3 of the data model.
- `repositories/*.ts`: implement application ports. Each method takes `PortfolioScope`.
- `client.ts`: `drizzle(env.DB, { schema })`.
- Transaction strategy: `db.batch([...])` for multi-statement writes; no long-lived transactions
  (D1 has no interactive transactions).
- Migrations: `drizzle-kit generate` → SQL files under `migrations/`, applied with
  `wrangler d1 migrations apply`.

## 7b. `infrastructure/auth`

| Item              | Responsibility                                                                           |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `totp.ts`         | Verify 6-digit TOTP (HMAC-SHA1, 30 s, ±1 step) with constant-time compare                |
| `session.ts`      | Sign/verify `__Host-` cookie payload with HMAC-SHA256; check `exp` and `session_version` |
| `backup-codes.ts` | Generate/hash/consume single-use backup codes in one `db.batch()`                        |
| `rate-limit.ts`   | Count failures per hashed IP in `auth_attempts`; lockout windows                         |

Does not: store the TOTP secret or signing key in D1, expose a signup flow, or call an external
identity provider. The design is in [13-authentication.md](./13-authentication.md).

## 8. `infrastructure/marketdata`

One file per provider, all implementing `MarketDataProvider`. Shared `http.ts` provides:

- 10 s timeout via `AbortSignal.timeout`;
- bounded retries (max 2) on 429/5xx with jitter, respecting `Retry-After`;
- descriptive `User-Agent` (required by SEC EDGAR);
- rate-limit guard backed by `provider_usage`;
- response size cap;
- structured error mapping (`RateLimited`, `NotFound`, `Upstream`, `InvalidPayload`).

`registry.ts` chooses providers per capability and documents fallback order:

```
FX:        ECB (primary) → Frankfurter (mirror) → manual
US prices: Twelve Data (conditional, coverage/quota permitting) → manual
EU prices: Twelve Data (free coverage limited) → manual
Global EOD (secondary): EODHD free (20 calls/day, 1 year) → manual
Crypto:    CoinGecko Demo → manual
Identity:  OpenFIGI
Fundamentals/filings: SEC EDGAR (US only)
Stooq:     disabled by default (gated/unverified)
```

Manual data always wins for the date it covers, and every value carries its `source` and `quality`.

## 9. `http`

- `app.ts`: Hono instance, middleware order: request-id → logger → session auth → error handler.
- Public routes: `/api/auth/login`, `/api/auth/logout`, `/api/health`. Everything else under `/api/*`
  requires a valid session.
- `routes/*`: thin. Parse with Zod, call one use case, map `Result` to HTTP.
- `dto/*`: Zod schemas + inferred types shared with the SPA.
- Never contains financial logic.
- Error envelope:

```json
{
  "error": { "code": "INSUFFICIENT_LOTS", "message": "…", "details": { … } },
  "requestId": "…"
}
```

## 10. `web`

| Area                      | Responsibility                                                       |
| ------------------------- | -------------------------------------------------------------------- |
| `api/`                    | typed fetch client, error normalisation, abort support               |
| `routes/login`            | TOTP form, backup-code fallback, error/lockout states                |
| `routes/dashboard`        | allocation, value, TWR/XIRR cards, ECharts series                    |
| `routes/holdings`         | positions, lots, unrealized P&L, price quality badges                |
| `routes/transactions`     | table, filters, add/edit (edit = correction), CSV import             |
| `routes/valuations`       | manual price and manual total-value entry, with history              |
| `routes/performance`      | TWR, XIRR, drawdown, period selector; benchmark hidden until enabled |
| `routes/settings`         | base currency, accounts, instruments, provider config                |
| `charts/`                 | ECharts option builders; no business math beyond formatting          |
| `components/QualityBadge` | renders observed/estimated/stale/unavailable consistently            |

The SPA never computes FIFO, TWR, or XIRR. It displays server-provided values and may do
presentation-only aggregation (e.g. sorting).

## 11. Cross-cutting

| Concern       | Mechanism                                                                     |
| ------------- | ----------------------------------------------------------------------------- |
| IDs           | ULID generated in the domain/application layer                                |
| Dates         | ISO `YYYY-MM-DD` strings for business dates; ISO timestamps UTC for audit     |
| Timezones     | Never convert business dates through `Date` local time; use date-only helpers |
| Config        | `env` bindings validated once per request with Zod                            |
| Auth          | TOTP login, HMAC session cookie, `session_version` revocation, rate limiting  |
| Logging       | structured JSON, request id, no PII, no amounts in logs                       |
| Feature flags | `app_settings` rows, read once per request                                    |
| Errors        | typed `DomainError` codes → HTTP mapping table                                |
| Observability | Workers Logs (free tier), `sync_runs` table, `/api/health`                    |

## 12. Boundary rules (enforced by lint)

1. `domain` imports only `decimal.js` and its own files.
2. `web` never imports `domain` or `infrastructure`.
3. `http` never imports `infrastructure/db/schema`.
4. Provider adapters never import repositories.
5. No module imports `wrangler` types outside `infrastructure` / `http`.
6. `infrastructure/auth` may use Web Crypto and D1; no other module performs TOTP or cookie crypto.
7. No module persists derived lots, positions, valuations or performance values in v1.
