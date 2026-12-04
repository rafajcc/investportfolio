# 09 — Phased Roadmap

Each phase is shippable and leaves the app in a usable state. No phase depends on a paid service, a
card, or a custom domain. Estimates are effort ranges for one developer, not commitments.

## Phase 0 — Foundations (≈ 2–3 days)

**Status: implemented and locally verified on 2026-12-03. Production deploy pending owner
authorization.** As-built record: [14-phase-0.md](./14-phase-0.md).

**Goal:** a deployable skeleton with authentication, database and CI.

Deliverables:

- Git repository, `.gitignore`, `README`.
- npm project with TypeScript (stable, compatible version), Vite, React, Hono, Drizzle, Zod,
  decimal.js, Vitest.
- Worker with Static Assets serving a placeholder SPA.
- D1 database created; one trivial migration applied.
- Self-hosted TOTP login + HMAC session cookie middleware (see
  [13-authentication.md](./13-authentication.md)).
- `/api/health` returning build + DB status.
- GitHub Actions CI on push and pull request; manual deploy workflow.
- Lint, typecheck, format, test, build and Worker dry-run all green in CI.

Exit criteria:

- Visiting the app shows a login page; no data is reachable without a valid session.
- `GET /api/health` returns 200; protected API returns 401 without a cookie.
- A normal push runs CI; production deploy is manual and explicitly confirmed.
- No card, custom domain, or external identity provider is required.

Explicitly **not** in this phase: any financial logic.

Delivered in Phase 0: React 19 + Vite 8 SPA, Hono API, D1/Drizzle auth schema, TOTP + signed session
cookie, backup codes, rate limiting, session revocation, health check, CI workflows, 18 automated tests
and local HTTP smoke tests. Not delivered: the production deployment itself, because it requires the
Cloudflare account owner to create D1, set secrets and authorize the deploy. The original "push to
`main` deploys automatically" criterion was deliberately replaced by a manual, confirmed workflow.

## Phase 1 — Ledger core and multi-currency cash (≈ 1–2 weeks)

**Status: implemented and locally verified on 2026-12-04. Not deployed.**
As-built record: [15-phase-1.md](./15-phase-1.md).

**Goal:** transactions can be recorded and FIFO lots derived correctly, proven by tests.

Deliverables:

- Schema + migrations: users, portfolios, accounts, instruments, instrument_identifiers,
  transactions, transaction_links, corporate_actions, audit_log.
- `domain/money` with decimal parsing, formatting, allocation and FX conversion.
- `domain/ledger` FIFO engine + transaction validator.
- `addTransaction`, `correctTransaction` use cases with audit. **No derived writes.**
- Minimal UI: transaction list + add form (BUY, SELL, DEPOSIT, WITHDRAWAL, DIVIDEND, FEE, TAX).
- Multi-currency cash buckets per account/currency.
- Unit + property + golden tests for FIFO and FX, including the worked example in 06 §10.

Exit criteria:

- The golden scenario produces exact expected lots and realized gains.
- Selling more than held is rejected with a clear error.
- Corrections never mutate the original row.
- A buy in USD and a deposit in EUR produce correct cash buckets and base-currency values.

Delivered in Phase 1: portfolios, financial accounts, extensible asset catalog, append-only
transactions for all required types, account-scoped FIFO with oversell rejection, derived cash per
account/currency, manual unit-price valuations, account and consolidated positions, session-protected
API, functional UI and 33 new tests (51 total). Naming uses `financial_accounts` and `assets`;
corrections use a `correction_of` reference instead of a separate `transaction_links` table. Corporate
actions, imports, market data, TWR/XIRR and charts remain intentionally absent. Manual total-value
valuations were not implemented in Phase 1; only unit-price valuations are supported.

## Phase 2 — Valuation, manual data and dashboard (≈ 1 week)

**Goal:** see current holdings and value in EUR, even with no external provider.

Deliverables:

- `domain/portfolio` valuation and price-resolution precedence.
- **Manual unit price + manual total value + manual FX entry**, with edit/delete and history.
- Dashboard: total value, allocation pie, holdings table, cash by currency, quality badges.
- ECharts value-over-time chart computed from the ledger on demand (bounded date range).
- Stale/unavailable states designed and tested.
- Explicit `manual` badge wherever manual data is used.

Exit criteria:

- A portfolio with 3 instruments in 2 currencies values correctly.
- An instrument with no external data can be fully managed with manual values.
- Missing price produces `unavailable`, not zero.
- Dashboard request issues ≤ 10 D1 queries and completes under the CPU budget in local profiling.
- No derived tables are required.

## Phase 3 — Market data providers (≈ 1–2 weeks)

**Goal:** prices and FX update automatically within free quotas, without breaking manual mode.

Deliverables:

- `MarketDataProvider` interface + HTTP helper (timeout, retry, user-agent, quota guard).
- ECB + Frankfurter FX adapters with historical backfill.
- Twelve Data EOD adapter **only if** the held symbols are covered by the free plan; otherwise
  disabled and documented.
- EODHD free adapter for bounded backfill/cross-check (20 calls/day, 1 year), disabled by default.
- CoinGecko adapter (crypto, ≤ 10k/month), disabled until crypto is enabled.
- OpenFIGI instrument lookup.
- SEC EDGAR adapter behind a flag (fundamentals only, not used by the dashboard yet).
- `sync_jobs` + daily cron; idempotent, resumable.
- Provider status page: last success, quota used, errors.
- Stooq adapter **disabled by default** (experimental).

Exit criteria:

- A fresh portfolio backfills within quotas without exhausting any provider.
- A provider outage leaves the app usable with `stale` badges and manual values.
- No request loop can exceed a configured per-provider budget.
- Disabling every provider leaves the ledger and manual valuation fully functional.

## Phase 4 — Performance, progressively (≈ 1–2 weeks)

**Goal:** trustworthy TWR, then XIRR, only when their inputs are complete.

### 4a — TWR

- External-flow classification.
- Daily valuation series derived from the ledger + prices/FX/manual values.
- Daily TWR + cumulative series, with explicit `missingDates[]`.
- Period selector (1M, 3M, 6M, YTD, 1Y, 3Y, ALL).
- Drawdown chart; optional volatility later.
- If any day cannot be valued, show `TWR not available`, not a partial number.

### 4b — XIRR

- Cash-flow construction from deposits/withdrawals/transfers and final value.
- Newton–Raphson with bisection fallback.
- `NO_SOLUTION`, `MULTIPLE_ROOTS`, `INSUFFICIENT_FLOWS` surfaced, never hidden.
- Cross-check against the hand-verified spreadsheet oracle.

Exit criteria:

- Deposit/withdrawal do not distort TWR within 1e-9.
- XIRR matches the oracle to 1e-6 for multi-flow fixtures.
- Unsupported or incomplete periods show a reason, not a fabricated value.

No `performance_snapshots` table is required for correctness. Add a memoized cache only if profiling
proves it necessary.

## Phase 5 — Import, export, hardening (≈ 1 week)

**Goal:** usable with real broker data and safe to operate.

Deliverables:

- CSV import with column mapping, preview, dry-run, idempotency on `external_id`.
- CSV/JSON export of transactions, positions, valuations.
- Weekly D1 export backup job.
- Audit log viewer.
- Rate limiting, CSP headers, CSRF protection.
- Error budgets and `sync_runs` admin page.
- Documentation: user guide, data-source attributions.

Exit criteria:

- Re-importing the same broker CSV creates no duplicates.
- A restore from a backup into a scratch DB reproduces the dashboard.
- Security checklist in 08 §13 is fully checked.

## Phase 6 — Optional / future (unbounded)

Only after the above is stable:

- **Investment Radar seams**: `signals` table and a pure rules module. Deterministic only.
- **Multiuser UI**: portfolio switcher, per-user settings, sharing roles.
- **Benchmarks**: a total-return index series (from a free source) for relative performance.
- **Broker API integrations**: only if a free, documented API exists and no card is required.
- **Passkeys / WebAuthn**: stronger auth if the `workers.dev` RP ID works as expected.
- **Mobile layout / PWA**: offline read-only cache.

Not planned:

- Paid AI explanations.
- Tax filing.
- Trading execution.
- Public signup.

## Sequencing rationale

1. Correctness before data: if FIFO is wrong, more prices only produce wrong numbers faster.
2. Manual data before providers: proves the valuation path without network dependencies.
3. FX before equities: multi-currency is foundational and ECB is the most reliable free source.
4. TWR before XIRR: XIRR depends on the same flow classification and valuation series.
5. Import after the ledger stabilises: imports amplify any modelling mistake.
6. Caching last: only after measurements, never before correctness.

## Definition of done (per phase)

- Tests pass in CI; coverage gates met.
- Migrations applied to preview and production.
- Documentation updated (including this roadmap and the decision log).
- No new paid dependency, card requirement, or trial; free-tier budget re-checked.
- No derived table added without a measured need.
- A short release note describing user-visible changes.
