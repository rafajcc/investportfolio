# 11 — Decision Log and Open Questions

## Part A — Confirmed decisions (2026-12-02)

These are no longer open. They override any older wording elsewhere in the documentation.

### Functional

| #   | Decision                                                                                                                              |
| --- | ------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | **Global markets.** No broker integration. All transactions are entered manually (CSV import is still allowed as a manual data path). |
| F2  | **Base currency EUR.** Assets and transactions may use other currencies. Historical FX is preserved.                                  |
| F3  | **Initial asset classes:** stocks, ETFs, mutual funds and cash. The schema and UI must allow adding other kinds later.                |
| F4  | **Cost method: FIFO.**                                                                                                                |
| F5  | **Short positions are not supported initially.** Sells that exceed holdings are rejected.                                             |
| F6  | **Manual valuations are mandatory** as the fallback for any asset without free external coverage.                                     |
| F7  | **No official tax reports** and no guarantee of compliance with any country's tax rules.                                              |

### Technical

| #   | Decision                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------- |
| T1  | One **Cloudflare Worker with Static Assets** serves the SPA and the API.                                    |
| T2  | **Hono** for HTTP routing.                                                                                  |
| T3  | **Cloudflare D1 + Drizzle ORM.** Stable versions only.                                                      |
| T4  | **Stable dependency versions only.** No rc/beta/canary in production.                                       |
| T5  | **Decimal.js** for arithmetic; decimal values stored as **TEXT**.                                           |
| T6  | **Append-only transaction ledger.**                                                                         |
| T7  | **`MarketDataProvider` abstraction** for every external source.                                             |
| T8  | **`*.workers.dev`** initially, provided auth works without a custom domain and without extra cost. It does. |

### Economic

| #   | Decision                                                                                       |
| --- | ---------------------------------------------------------------------------------------------- |
| E1  | Total cost **0 €**.                                                                            |
| E2  | No service that requires a **credit card** or a paid plan/trial.                               |
| E3  | No integration that depends on a paid API.                                                     |
| E4  | Verify free tier, card requirement, terms and indirect costs **before** selecting any service. |

### Phase 0 additions (2026-12-03)

| #   | Decision                                                                                                                                                                                                                                                              |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F8  | Keep the **full transaction history**; the dashboard defaults to the last year and exposes earlier and full-history views.                                                                                                                                            |
| F9  | **Crypto is out of v1.** Add it later only if it earns its provider and asset-class complexity.                                                                                                                                                                       |
| F10 | **Benchmarks are out of v1.**                                                                                                                                                                                                                                         |
| F11 | Freshness targets: stocks/ETFs one market day, funds one week, FX one business day. The UI must show the data date and a freshness state once data exists.                                                                                                            |
| F12 | The optional `portfolio_daily` cache is **excluded from v1**. Revisit only after profiling.                                                                                                                                                                           |
| T9  | Use `otpauth@9.6.0` for TOTP instead of a hand-written HOTP/TOTP implementation. The default ESM build uses bundled noble hashes and runs on Workerd without `node:crypto`.                                                                                           |
| T10 | Use `@cloudflare/vitest-plugin@1.10.2` with `vitest@4.1.12`. The legacy `@cloudflare/vitest-pool-workers` is not used.                                                                                                                                                |
| T11 | CI/CD is checked in as GitHub Actions: CI on push/PR, manual production deploy with a typed confirmation. Workers Builds is not required.                                                                                                                             |
| T12 | Backups: **never store database copies in the GitHub repository.** Phase 0 defines the requirement; the first implementation is a full downloadable encrypted export. Automatic backups must use independent private storage with a verified zero-cost, no-card path. |

---

## Part B — Architecture Decision Records (ADR)

### ADR-001 — Workers with Static Assets, not Pages

**Status:** accepted
**Context:** Cloudflare recommends Workers + Static Assets for new full-stack apps. Pages remains
supported but is no longer the default.
**Decision:** one Worker project serving the SPA and `/api/*`.
**Consequences:** single deploy unit, same-origin API, no CORS; one `wrangler.jsonc`; fewer free-tier
surfaces. Static assets are served without invoking the Worker when `run_worker_first` is scoped to
`/api/*`.

### ADR-002 — D1 + Drizzle ORM (stable line)

**Status:** accepted
**Decision:** Cloudflare D1 as the only datastore; Drizzle for schema, queries and migrations.
**Versions:** `drizzle-orm@0.45.4`, `drizzle-kit@0.31.11` (stable). Do not mix with the `1.0.0-rc`
line.
**Consequences:** SQL, typed schema, small bundle. D1 is single-threaded and has no interactive
transactions — writes use `db.batch()`. Version details in
[12-dependencies.md](./12-dependencies.md).

### ADR-003 — Decimal values stored as canonical TEXT

**Status:** accepted
**Context:** `REAL` is binary floating point; scaled `INTEGER` loses precision through D1's JS number
boundary above 2^53.
**Decision:** store decimal strings; compute with `decimal.js`; round only at persistence and display.
**Consequences:** exact arithmetic and safe large values; SQL cannot `SUM()` money columns, so
aggregation happens in the domain or in a disposable cache.

### ADR-004 — Append-only ledger; no derived tables in v1

**Status:** accepted
**Decision:** transactions are immutable; corrections are new linked entries. In v1, lots, cash,
positions, valuations and performance are **computed in memory on read** and never persisted.
**Consequences:** one code path, no cache invalidation, a bug fix changes the answer immediately. A
single memoized daily series may be added later **only if** profiling proves it necessary; it must be
deletable and rebuildable.

### ADR-005 — FIFO only

**Status:** accepted for v1
**Decision:** FIFO lot consumption by `(acquired_date, open_tx_id)`. Average cost is display-only and
labelled.
**Consequences:** simpler, testable; not compliant with jurisdictions requiring average cost or
specific identification. Explicitly not tax advice.

### ADR-006 — TWR with end-of-day external flows

**Status:** accepted for v1, delivered progressively
**Decision:** `r_d = (V_d − F_d) / V_{d−1} − 1`; TWR is shown only when every day in the window can be
valued. Modified Dietz is a later, labelled fallback for gaps.
**Consequences:** deposits/withdrawals do not distort returns; intraday flows are approximated. The
assumption is documented in the UI.

### ADR-007 — Provider abstraction; no scraping

**Status:** accepted
**Decision:** all market data goes through `MarketDataProvider`; only documented APIs/CSV; Google
Finance and Yahoo Finance excluded; Stooq experimental and disabled by default.
**Consequences:** sources are replaceable; coverage gaps are explicit; some instruments require manual
prices.

### ADR-008 — Self-hosted TOTP authentication (Cloudflare Access rejected)

**Status:** accepted
**Context:** Access works on a `*.workers.dev` hostname without a custom domain (Worker-scoped
application). However, **Cloudflare Zero Trust Free requires payment details at activation**, which
violates the no-card constraint.
**Decision:** single-user TOTP login with an HMAC-signed `__Host-` session cookie, implemented with Web
Crypto. No signup, no external identity provider, no password storage.
**Consequences:** 0 € and no card; the project owns a small security-critical module. Backup codes and
rate limiting are required. Full design in [13-authentication.md](./13-authentication.md).
**Alternative kept on record:** if a card ever becomes acceptable, Cloudflare Access can replace this
layer with less code.

### ADR-009 — Single npm package, layered source tree

**Status:** accepted
**Decision:** one `package.json`; `domain` / `application` / `infrastructure` / `http` / `web` folders.
**Consequences:** less tooling; boundaries enforced by lint and separate tsconfigs. Can be split into
workspaces later if a second client appears.

### ADR-010 — No AI in the core product

**Status:** accepted
**Decision:** no LLM calls, no paid AI, no generated financial explanations. Future Radar is
deterministic rules only.
**Consequences:** predictable cost and reproducibility; no natural-language insights.

### ADR-011 — Manual data before automated providers

**Status:** accepted
**Decision:** Phase 2 ships manual price/FX/total-value entry so valuation is proven before any
provider exists. Manual values are first-class and override automatic data for their date.
**Consequences:** the app is usable on day one and provider outages never block core functionality.

### ADR-012 — Bounded in-memory derivation, not dirty-range projections

**Status:** accepted (replaces the earlier dirty-range design)
**Decision:** every read replays the ledger with hard bounds (`MAX_TRANSACTIONS_INLINE`,
`MAX_CHART_POINTS`, date ranges). No `projection_dirty_ranges`, no job cursors, no synchronous
recomputation on write.
**Consequences:** fits the 10 ms CPU limit for the expected dataset (thousands of transactions); larger
histories return `LIMIT_EXCEEDED` with a narrower range. The effective Phase 1 ledger cap is **5,000
transactions per replay** (`MAX_TRANSACTIONS_INLINE`); a request that would exceed it returns
`LIMIT_EXCEEDED` instead of loading an unbounded ledger. A single `portfolio_daily` cache is the only
planned optimisation, and only after measurement. Phase 2 is explicitly out of scope for Phase 1.

### ADR-013 — No broker integration

**Status:** accepted
**Decision:** all transactions are manual or CSV-imported. No broker API in v1.
**Consequences:** zero broker-specific credentials, no OAuth, no rate-limited sync. Import is a
first-class feature but not required for correctness.

### ADR-014 — Global market coverage, not EU-only

**Status:** accepted
**Decision:** the schema is market-agnostic (instrument + exchange + currency). Provider coverage is
selected per instrument.
**Consequences:** some markets have no free data; manual valuation is the guaranteed path.

### ADR-015 — EUR base with multi-currency holdings

**Status:** accepted
**Decision:** portfolio base is EUR; transactions, prices and cash may be in any currency; historical
FX is stored per date.
**Consequences:** base-currency conversion and FX-effect decomposition are core, not optional.

### ADR-016 — Asset classes v1 and extensibility

**Status:** accepted
**Decision:** UI and validation focus on stocks, ETFs, mutual funds and cash. The `instruments.kind`
enum includes future kinds (bond, crypto, option, other), but they are not exposed until implemented.
**Consequences:** adding a kind is additive, not a schema rewrite.

### ADR-017 — No short positions in v1

**Status:** accepted
**Decision:** reject sells that exceed open lots (`allow_short = false`).
**Consequences:** no negative-lot P&L model; adding shorts later requires explicit work.

### ADR-018 — Stable dependency versions only

**Status:** accepted
**Decision:** exact stable versions; no rc/beta/canary. TypeScript is pinned to a version supported by
the lint toolchain (see [12-dependencies.md](./12-dependencies.md)).
**Consequences:** slightly slower adoption of new features; predictable builds.

### ADR-019 — `*.workers.dev` initially

**Status:** accepted
**Decision:** deploy to the free `workers.dev` hostname. No custom domain purchase.
**Consequences:** the `__Host-` cookie and TOTP work on `workers.dev` (HTTPS). A custom domain can be
added later without changing the app logic.

### ADR-020 — No tax reporting

**Status:** accepted
**Decision:** no official tax reports, no jurisdiction-specific lot rules, no tax advice.
**Consequences:** FIFO and gains are informational. The UI states this clearly.

### ADR-021 — Phase 0 implementation baseline

**Status:** accepted and implemented locally
**Context:** the architecture documents were written before any code or dependency installation.
**Decision:** one React 19 + Vite 8 SPA, one Hono 4 Worker with Static Assets, D1 through Drizzle
0.45.4, generated SQL migrations, self-hosted TOTP/session authentication, and Workers-runtime tests
through `@cloudflare/vitest-plugin`. Versions are pinned exactly.
**Consequences:** the stack is deployable to `*.workers.dev` at 0 €. The test environment uses the same
Workerd runtime and D1 migrations as production. Phase 0 deliberately contains no financial domain
code, market-data provider, chart or dashboard.

### ADR-022 — GitHub Actions as the deployment path

**Status:** accepted
**Decision:** CI runs on every push and pull request; production deployment is a manual
`workflow_dispatch` with a typed confirmation and the `production` environment. Deploy uses a scoped
`CLOUDFLARE_API_TOKEN`.
**Consequences:** tests gate deployment and no push can deploy by accident. The owner must still
provision D1, Worker secrets and the first deploy manually; these steps require account-owner access.

### ADR-023 — Base currency is immutable once ledger data exists

**Status:** accepted (Phase 1 audit correction)
**Context:** transactions and valuations store the base currency and the historical `fx_rate_to_base`
that applied when they were written. Changing the portfolio base afterwards would mix units without a
recorded conversion rate.
**Decision:** `PATCH /api/portfolios/:id` rejects a base-currency change with `CONFLICT` when any
transaction or valuation exists. The check and the write are one conditional SQL `UPDATE` with
`NOT EXISTS` guards, so a concurrent ledger write cannot slip between them. The UI labels the base
currency as locked in that case.
**Consequences:** a portfolio base can be corrected only while it is empty, even under concurrent
writes. Converting an existing ledger requires a future explicit base-conversion feature with its own
audit trail.

### ADR-024 — Ledger writes are serialised by a database version guard

**Status:** accepted (Phase 1 audit correction)
**Context:** validation reads the ledger, then inserts. Two concurrent sales could both validate the
same open position and both insert, creating an oversold ledger.
**Decision:** each ledger-affecting write claims the next `(portfolio_id, version)` in
`ledger_write_guards` and inserts the transaction together with its audit event in one D1 `batch`. D1
executes the batch atomically; losing the version race rolls back the transaction insert, and a failed
audit insert rolls the financial row back with it. The caller re-validates against the new version, so
a concurrent oversell surfaces as `INSUFFICIENT_LOTS`, while unrelated writes retry.
**Consequences:** no in-memory lock and no reliance on a single Worker isolate. The guarantee is
database-enforced, and a persisted financial row always has its audit record. A writer that loses three
consecutive races receives a controlled `CONFLICT`. `(portfolio_id, external_ref)` is the idempotency
key: an identical retry returns the original transaction, while a different payload under the same
reference is rejected with `CONFLICT`. Without a reference a lost response can still be retried twice.

### ADR-025 — Corrections are technical; economic changes are new trades

**Status:** accepted (Phase 1 audit correction, tightened by the post-fix review)
**Decision:** an `ADJUSTMENT` reverses or reduces the corrected `BUY`/`SELL` without fabricating a
realized result or a second FIFO cost. A negative quantity reduces the corrected acquisition's own
remaining lot, not an older one. A positive quantity correcting a sale restores the original lots and
reverses the sale's result proportionally, up to the quantity originally sold. User decimals are
accepted only within the field scale and 28 significant digits; over-precision is rejected, not
rounded.

Quantity corrections are deliberately narrow: only a **negative delta on a `BUY`** and a **positive
delta on a `SELL`** are supported. A positive `BUY` delta, a negative `SELL` delta, and any quantity
delta on `DIVIDEND`, `DEPOSIT`, `WITHDRAWAL`, `FEE`, `TAX` or `FX_CONVERSION` are rejected with
`INVALID_CORRECTION`. Cash-only corrections remain available for those types. There is one shared
validation path: corrections must use the dedicated correction endpoint, the original must exist in
the same portfolio and must not itself be an `ADJUSTMENT`, the correction cannot predate the
original, and account, asset and currency are inherited from the original. Generic
`POST /transactions` refuses to create an `ADJUSTMENT`, so it cannot bypass these checks.

A sale reversal is also rejected with `INVALID_CORRECTION` when a later disposal exists on the same
account and asset. Restoring units sold earlier would change the FIFO attribution of every later
disposal, so the stored results would be inconsistent. A new compensating trade is required instead;
Phase 1 does not rebuild history.

A quantity correction is a mechanical reversal, so its cash effect is derived from the correction's
gross and fees: a buy reduction refunds, a sale reversal pays back. A caller-supplied cash effect that
contradicts the quantity, price and gross is rejected; an omitted one is derived. Cash-only
corrections have no quantity to derive from and keep a manual signed delta. This prevents a correction
from reducing a position while moving cash in the opposite direction.

**Consequences:** corrections remain traceable through `correction_of` and append-only rows. Genuine
changes of intent (different price, different quantity as a new decision) must be entered as a new
transaction, not as a correction. The accepted correction matrix and late-reversal rule are enforced
identically by the API, the domain replay and the UI.

---

## Part C — Open questions

Resolved on 2026-12-03:

| Former question         | Resolution                                                                                                                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| History depth           | Keep the complete history. Dashboard defaults to the last year; earlier ranges and full history remain available.                                                                    |
| Crypto in v1            | No.                                                                                                                                                                                  |
| Benchmarks in v1        | No.                                                                                                                                                                                  |
| Data freshness          | Stocks/ETFs one market day, funds one week, FX one business day. Show the data date and stale state in the UI later.                                                                 |
| Backup destination      | No database copies in GitHub. First deliverable is a full downloadable encrypted export; future automatic backups go to independent private storage after a zero-cost/no-card check. |
| TypeScript pin          | `typescript@6.0.3`; it passes typecheck, lint, migration generation and build.                                                                                                       |
| `portfolio_daily` cache | Excluded from v1. Only after profiling.                                                                                                                                              |
| First provider          | ECB/Frankfurter for FX; evaluate Twelve Data only if the free tier covers the real held instruments and intended use.                                                                |

Still open:

1. **When should multiuser UI be implemented?**
   - Recommended: not before Phase 6. Schema and repository scoping are ready from day one.
   - Why it matters: auth and UI complexity.

2. **Manual valuation granularity?**
   - Recommended: support both unit price and total value; total value wins for portfolio totals.
   - Why it matters: unlisted funds often publish only a total NAV, not a per-unit price.

3. **Daily refresh time?**
   - Recommended: 06:15 UTC; revisit per exchange calendar.
   - Why it matters: avoid fetching before the last market close.

---

## Part D — Assumptions

If any of these is wrong, the affected documents must be revised:

- The app is for personal, non-commercial use (free data licences often require this).
- The primary user reports in EUR and may hold assets in other currencies.
- Holdings are long-only, daily-valued, and entered manually or via CSV.
- The portfolio is small enough that a bounded in-memory replay is feasible; if not, a single cache is
  added.
- Cloudflare's free-tier limits as documented in December 2026 remain in force.
- No credit card is available for infrastructure or data providers.
- A single maintainer values simplicity over feature breadth.
