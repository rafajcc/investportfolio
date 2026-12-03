# 02 — Project Structure

A **single npm package** (one `package.json`) with four source roots. This is intentional: splitting
into a monorepo with workspaces adds tooling and deployment complexity for no benefit at this size.

Phase 0 created this layout with `src/domain` and `src/application` intentionally empty. The exact
as-built tree, with file responsibilities, is in [14-phase-0.md](./14-phase-0.md). The tree below is the
target layout for the financial phases.

```
investment_portfolio_control_center/
├─ docs/                          # this documentation
├─ src/
│  ├─ domain/                     # pure TypeScript, no I/O, no Cloudflare
│  │  ├─ money/
│  │  │  ├─ decimal.ts            # canonical parse/format, scale rules
│  │  │  ├─ money.ts              # Money value object (amount + currency)
│  │  │  └─ rounding.ts           # explicit rounding policies
│  │  ├─ ledger/
│  │  │  ├─ transaction.ts        # transaction types + invariants
│  │  │  ├─ fifo.ts               # lot engine
│  │  │  ├─ corporate-actions.ts  # splits, mergers, return of capital
│  │  │  └─ cash.ts               # cash movements
│  │  ├─ portfolio/
│  │  │  ├─ position.ts           # position derivation
│  │  │  ├─ price-resolution.ts   # manual → observed → carried-forward → unavailable
│  │  │  └─ valuation.ts          # market value in base currency
│  │  ├─ performance/
│  │  │  ├─ twr.ts                # time-weighted return
│  │  │  ├─ xirr.ts               # money-weighted return
│  │  │  └─ cashflow.ts           # external flow classification
│  │  ├─ marketdata/
│  │  │  ├─ types.ts              # DataPoint, Quality, Quote, FxRate
│  │  │  └─ provider.ts           # MarketDataProvider port
│  │  └─ shared/
│  │     ├─ date.ts               # business days, ISO dates, no timezone drift
│  │     ├─ result.ts             # Result<T, E> for expected failures
│  │     └─ ids.ts                # branded ID types
│  ├─ application/                # use cases; depends on ports only
│  │  ├─ ports/
│  │  │  ├─ repositories.ts       # LedgerRepository, PortfolioRepository, ...
│  │  │  ├─ clock.ts
│  │  │  └─ unit-of-work.ts
│  │  ├─ ledger/
│  │  │  ├─ add-transaction.ts
│  │  │  ├─ correct-transaction.ts
│  │  │  └─ import-csv.ts
│  │  ├─ portfolio/
│  │  │  ├─ get-dashboard.ts      # derives lots, cash, positions per request
│  │  │  ├─ derive-portfolio.ts   # pure derivation shared by all read use cases
│  │  │  ├─ set-manual-valuation.ts
│  │  │  └─ set-manual-fx.ts
│  │  ├─ marketdata/
│  │  │  ├─ refresh-quotes.ts
│  │  │  ├─ refresh-fx.ts
│  │  │  └─ resolve-instrument.ts
│  │  └─ admin/
│  │     ├─ run-sync-jobs.ts
│  │     └─ export-backup.ts
│  ├─ infrastructure/             # concrete adapters
│  │  ├─ db/
│  │  │  ├─ schema/               # Drizzle table definitions
│  │  │  ├─ repositories/         # Drizzle implementations of ports
│  │  │  ├─ migrations/           # generated SQL
│  │  │  └─ client.ts             # D1 binding → drizzle instance
│  │  ├─ marketdata/
│  │  │  ├─ ecb.ts
│  │  │  ├─ frankfurter.ts
│  │  │  ├─ sec-edgar.ts
│  │  │  ├─ openfigi.ts
│  │  │  ├─ twelvedata.ts
│  │  │  ├─ eodhd.ts
│  │  │  ├─ coingecko.ts
│  │  │  ├─ stooq.ts              # experimental, feature-flagged
│  │  │  ├─ registry.ts           # provider selection + fallbacks
│  │  │  └─ http.ts               # timeout, retry, user-agent, caching
│  │  └─ auth/
│  │     ├─ totp.ts               # Web Crypto TOTP verify (SHA-1, 30 s, ±1 step)
│  │     ├─ session.ts            # HMAC-SHA256 __Host- cookie sign/verify
│  │     ├─ backup-codes.ts       # SHA-256 hashed single-use codes
│  │     └─ rate-limit.ts         # auth_attempts-backed throttling
│  ├─ http/                       # Worker entry + routes
│  │  ├─ index.ts                 # fetch handler, static asset fallback
│  │  ├─ app.ts                   # Hono app + middleware
│  │  ├─ middleware/
│  │  │  ├─ auth.ts
│  │  │  ├─ error.ts
│  │  │  └─ request-id.ts
│  │  ├─ routes/
│  │  │  ├─ auth.ts               # login, logout, session
│  │  │  ├─ portfolios.ts
│  │  │  ├─ transactions.ts
│  │  │  ├─ instruments.ts
│  │  │  ├─ manual-valuations.ts
│  │  │  ├─ marketdata.ts
│  │  │  ├─ performance.ts
│  │  │  └─ admin.ts
│  │  └─ dto/                     # Zod request/response schemas
│  └─ web/                        # React SPA
│     ├─ main.tsx
│     ├─ App.tsx
│     ├─ api/                     # typed client, generated from DTOs
│     ├─ routes/                  # pages (login, dashboard, transactions, holdings, ...)
│     ├─ components/
│     ├─ charts/                  # ECharts wrappers
│     ├─ hooks/
│     └─ styles/
├─ tests/
│  ├─ unit/                       # domain + application, plain Vitest
│  ├─ integration/                # Worker + D1 via vitest-pool-workers
│  ├─ golden/                     # fixtures + expected outputs
│  └─ e2e/                        # optional Playwright (later)
├─ scripts/
│  ├─ seed-dev.ts
│  ├─ generate-totp.ts           # local otpauth:// URI + QR, never committed
│  ├─ backfill-daily.ts          # optional v1.5 memoized series, not v1
│  └─ export-d1.ps1
├─ public/                        # static assets copied as-is
├─ wrangler.jsonc                 # Worker, assets, D1 binding, cron
├─ drizzle.config.ts
├─ vite.config.ts
├─ tsconfig.json                  # project references: node / worker / web
├─ package.json
└─ vitest.config.ts
```

## Rules

1. `src/domain` must compile with **no** `@cloudflare/*`, `drizzle-orm`, `react` or Node built-ins
   imports. Enforce with an ESLint `no-restricted-imports` rule and a separate tsconfig.
2. `src/application` imports only `domain` and its own ports.
3. `src/http` never imports `src/infrastructure/db/schema` directly; it goes through repositories.
4. `src/web` imports only DTO types + its own code. It never imports `domain` runtime code (prevents
   decimal.js and financial logic from shipping to the browser).
5. Files are named `kebab-case.ts`; exported types are `PascalCase`; no default exports except React
   route components.
6. One public function per use case file (e.g. `addTransaction`), with an explicit input/output type.
7. v1 persists **no derived tables**. `lots`, `positions`, `valuations` and `performance_snapshots`
   exist only as in-memory value objects. If a memoized cache is added later, it is an
   infrastructure detail and must be deletable without data loss.
8. Authentication is infrastructure only. `domain` never imports Web Crypto, Hono, or D1. The only
   auth state in the database is `session_version`, backup-code hashes and attempt counters; the
   TOTP secret and signing key live in Worker secrets.

## Why not separate `apps/api` + `apps/web`?

- The Worker must serve the SPA anyway.
- Separate packages duplicate TypeScript config, lint, and deployment.
- A single Vite build with `@cloudflare/vite-plugin` produces the Worker + assets in one step.
- If the frontend ever needs to be split (e.g. mobile app), the `http/dto` module is the stable
  contract and can be extracted then.

## Shared types between API and web

Define request/response schemas once with Zod in `src/http/dto`. Export inferred TypeScript types and
import them in `src/web/api`. At runtime the browser only receives JSON; Zod stays server-side.
