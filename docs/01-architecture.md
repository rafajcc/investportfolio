# 01 — Technical Architecture

## 1. Confirmed constraints

| Decision              | Value                                                                                               |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| Markets               | Global; **no broker integration**, all transactions entered manually                                |
| Base currency         | **EUR**, multi-currency holdings supported                                                          |
| Initial asset classes | Stocks, ETFs, mutual funds, cash; schema extensible                                                 |
| Cost method           | **FIFO**                                                                                            |
| Short positions       | Not supported initially                                                                             |
| Manual valuations     | **First-class**, mandatory fallback when no free data exists                                        |
| Tax reporting         | Out of scope; not tax advice                                                                        |
| Hosting               | Cloudflare Worker with Static Assets                                                                |
| API                   | Hono                                                                                                |
| Database              | Cloudflare D1 + Drizzle ORM                                                                         |
| Dependencies          | Stable versions only                                                                                |
| Money                 | Decimal.js + decimal values stored as `TEXT`                                                        |
| Ledger                | Append-only                                                                                         |
| Market data           | `MarketDataProvider` abstraction                                                                    |
| Auth                  | Self-hosted (Access rejected: requires a card) — see [13-authentication.md](./13-authentication.md) |
| URL                   | `*.workers.dev`                                                                                     |
| Total cost            | **0 €**, no card, no paid plan                                                                      |

## 2. Guiding principles

1. **The ledger is the only source of truth.** Transactions are immutable, append-only and auditable.
   Everything else is derived.
2. **Correctness before performance.** v1 computes derived values on demand and persists nothing
   derived. Caching is added only when measurements prove it necessary.
3. **Exact money.** No `number` arithmetic on monetary values. Decimal strings + `decimal.js`.
   Rounding only at persistence and display.
4. **Never fabricate data.** Every market/FX/manual value carries provenance and a quality flag.
   Absence is a first-class state (`unavailable`), not a zero.
5. **Manual data is a supported path, not a workaround.** Any instrument can be valued manually,
   permanently, with a clear badge.
6. **Free and boring.** One Worker, one D1 database, one repository. No queues, KV, R2, cron
   microservices, or paid services.
7. **Bounded work per request.** Workers Free gives 10 ms CPU. Computation is capped, measurable and
   degradable.
8. **Progressive delivery.** FIFO and valuation first; TWR and XIRR only when the data they need is
   complete and tested.

## 3. System context

```
┌──────────────────────────────────────────────────────────────────────┐
│ Browser (React 19 + TypeScript + Vite)                               │
│  login page, portfolio views, charts (Apache ECharts)                │
│  no financial math; consumes typed JSON from the API                 │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ HTTPS, __Host- session cookie
┌───────────────────────────────▼──────────────────────────────────────┐
│ Cloudflare Worker (Hono)                                             │
│  ┌──────────────┐ ┌──────────────┐ ┌───────────────────────────────┐ │
│  │ /api/*       │ │ Session auth │ │ Static Assets (SPA)           │ │
│  │ JSON API     │ │ HMAC + TOTP  │ │ /* → index.html fallback      │ │
│  └──────┬───────┘ └──────────────┘ └───────────────────────────────┘ │
│         │                                                            │
│  ┌──────▼──────────────────────────────────────────────────────────┐ │
│  │ Application services                                            │ │
│  │  LedgerService · ValuationService · PerformanceService          │ │
│  │  MarketDataService · ManualValuationService · ImportService     │ │
│  └──────┬───────────────────────────────┬──────────────────────────┘ │
│         │                               │                            │
│  ┌──────▼──────────────┐      ┌─────────▼────────────────────────┐   │
│  │ Domain core (pure)  │      │ Provider adapters (fetch)        │   │
│  │ money, FIFO, cash,  │      │ ECB/Frankfurter · Twelve Data ·   │   │
│  │ valuation, TWR, XIRR│      │ EODHD · CoinGecko · OpenFIGI ·    │   │
│  └──────┬──────────────┘      │ SEC EDGAR (Stooq disabled)        │   │
│         │                     └─────────┬────────────────────────┘   │
│  ┌──────▼───────────────────────────────▼────────────────────────┐   │
│  │ Repository layer (Drizzle) → D1 (SQLite)                       │   │
│  └───────────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────────────┘
```

## 4. Why a single Worker with Static Assets

Cloudflare recommends Workers with Static Assets for new full-stack applications; Pages remains
supported but is no longer the default. One project means one deploy unit, one build, same-origin API,
no CORS, and fewer free-tier surfaces. Static assets are served by Cloudflare's asset router; only
`/api/*` needs to invoke the Worker (unless full-page gating is enabled).

## 5. The simplified recomputation strategy (v1)

This is the most important change from the earlier draft.

### 5.1 v1: no derived tables

In v1 the database stores **only authoritative data**:

- ledger transactions,
- instruments and identifiers,
- prices (automatic or manual),
- FX rates,
- manual valuations,
- corporate actions,
- audit log.

Lots, cash balances, positions, market value, TWR and XIRR are **computed in memory per request** from
that data. Nothing derived is persisted.

Why:

- one code path, no cache invalidation, no drift;
- a bug fix changes the answer immediately, not after a rebuild;
- tests assert the oracle directly;
- the dataset is small: a single user with a few thousand transactions.

Bounded execution:

- hard limits: `MAX_TRANSACTIONS_INLINE` (e.g. 5,000) and `MAX_CHART_POINTS` (e.g. 400);
- if a request would exceed a limit, return `LIMIT_EXCEEDED` with a clear message and the option to
  narrow the date range;
- FIFO is computed once per request, not once per instrument-query;
- the dashboard endpoint computes positions, cash and value in a single pass.

Cost estimate: a few thousand decimal operations is well within the 10 ms CPU budget; this is verified
during Phase 1 with a benchmark, not assumed.

### 5.2 v1.5: add a cache only if measured

If profiling shows the dashboard approaching the CPU limit, add **one** derived table and **one**
rebuild command:

- table `portfolio_daily` (date, cash, securities value, total value, quality);
- `rebuildPortfolioDaily(portfolioId, from, to)` is idempotent: deletes the range and recomputes it;
- an input watermark (`max` of ledger, manual-value, price and FX change timestamps) invalidates the
  whole cache; no per-row dirty flags;
- the command runs in **one bounded call per portfolio-year**, or in a local script for bulk backfill;
- no job queue, no per-instrument dirty ranges, no incremental patching.

This keeps the mental model simple: _cache = a memoized pure function, disposable at any time_.

### 5.3 Later: performance history

TWR and XIRR need a complete daily valuation series. That series is derived on demand from the ledger,
prices, FX and manual values; `portfolio_daily` is only an optional memoization of it. Performance
metrics never depend on a cache being present or fresh.

### 5.4 What was removed from the earlier design

- `projection_dirty_ranges`, per-instrument dirty tracking and cursor-based job queues for v1.
- Synchronous recomputation inside write requests.
- The assumption that every write must update derived state.

Writes now do one thing: append an immutable transaction. Reads derive.

## 6. Request flows

### 6.1 Read: dashboard

1. `GET /api/portfolios/:id/dashboard?asOf=2026-12-01`.
2. Verify the session cookie and portfolio ownership.
3. Load transactions up to `asOf`, instruments, the needed prices, FX rates and manual valuations
   (batched).
4. Replay FIFO in memory; compute positions, cash, market value, realized/unrealized gains.
5. Return typed JSON with `asOf`, `quality`, `warnings[]`, `computedInMs`.

No writes, no cache, deterministic output.

### 6.2 Write: add transaction

1. `POST /api/portfolios/:id/transactions` with a validated payload.
2. Business validation: instrument exists, currency exists, sell does not exceed open lots
   (`allow_short = false`), amount signs consistent.
3. Insert the transaction, its ledger-version guard and its audit row in one `db.batch()` (one atomic
   query invocation; a failure in any statement, including the audit insert, rolls the whole write
   back).
4. Return the created transaction. **No derived state is written.** A supplied `external_ref` is unique
   per portfolio: an identical retry returns the stored transaction, a conflicting reuse returns `CONFLICT`.
5. The next read reflects the change automatically.

Corrections are new linked transactions; the original is never updated.

### 6.3 Manual valuation

1. `PUT /api/portfolios/:id/manual-valuations` with `{ instrumentId, date, unitPrice | totalValue,
currency, note }`.
2. Stored in `prices` (`source='manual'`) or `manual_valuations` for position-level values.
3. Reads use manual data with `quality='manual'`, always labelled.
4. No automatic estimation or interpolation.

### 6.4 Data refresh

- A daily cron (free) refreshes FX and a bounded slice of prices.
- Provider adapters respect documented quotas (see [05-market-data.md](./05-market-data.md)).
- Refresh failures never block reads; the last known value is shown as `stale` with its date.

## 7. Layering

| Layer             | May depend on                               | Must not depend on                   |
| ----------------- | ------------------------------------------- | ------------------------------------ |
| `domain/`         | `decimal.js`, stdlib                        | DB, HTTP, React, Cloudflare          |
| `application/`    | `domain/`, ports                            | concrete D1/provider implementations |
| `infrastructure/` | `application/` ports, D1, fetch, Web Crypto | React                                |
| `http/`           | `application/`                              | Drizzle directly (except admin)      |
| `web/`            | API DTO types                               | `domain` runtime, `infrastructure`   |

## 8. Multiuser readiness

Single-user UI, but every table and query includes `user_id` / `portfolio_id`, and every repository
method takes an explicit `PortfolioScope`. `users`, `portfolios` and `portfolio_members` exist from
migration 0001. No global singleton portfolio. This costs almost nothing and avoids a retrofit.

## 9. Future work seams (not implemented)

- **Investment Radar:** deterministic rules over valuation + fundamentals. Reserved `signals` table
  and a pure `radar/` module; no logic in v1.
- **AI explanations:** out of scope. No paid AI, no generated financial claims.
- **Broker import:** CSV first; no broker APIs unless free and documented.
- **Passkeys:** optional Phase 6 upgrade to the auth layer.

## 10. Failure modes

| Failure                             | Behaviour                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------- |
| Market provider down / rate-limited | Last known value with `quality='stale'`; banner; never interpolate silently |
| FX missing for a date               | Previous business day, `carried_forward`; flagged                           |
| No price and no manual value        | `unavailable`; position excluded from total with a warning                  |
| D1 write limit                      | Reject mutations with 429 + retry hint; reads work                          |
| Session invalid/expired             | 401; redirect to `/login`                                                   |
| Computation limit exceeded          | `LIMIT_EXCEEDED` with a narrower-range suggestion                           |
| Provider quota exhausted            | Skip refresh; mark stale; no retry storm                                    |

## 11. Security posture

- No public signup; a single owner provisioned via Worker secrets.
- TOTP login, rate-limited; HMAC-signed `__Host-` session cookie (`HttpOnly`, `Secure`,
  `SameSite=Lax`).
- CSRF: `SameSite=Lax` + `Origin` check + `X-Requested-With` on mutations.
- All SQL through Drizzle parameter binding.
- Audit log for every mutation.
- No secrets in the SPA; provider keys and auth keys only as Worker secrets.
- Weekly `wrangler d1 export` backup (free), restore tested periodically.
