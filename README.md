# Investment Portfolio Control Center

Private, single-owner investment portfolio control center running on the free Cloudflare stack.

**Status: Phases 1–5 complete and verified locally; Phase 6 (validation and deployment) in progress.**
The app includes the ledger, FIFO positions, multi-currency net worth, manual valuations, optional
market data, dashboard, asset detail, charts, watchlists and screener. No production deployment exists
yet: it is blocked on Cloudflare credentials and the production D1 database (see
[docs/08-deployment.md](./docs/08-deployment.md) section 15).

- **Cost:** 0 € recurring, free plans only, no credit card, no paid plan or trial.
- **Runtime:** one Cloudflare Worker with Static Assets.
- **Frontend:** React + TypeScript + Vite.
- **API:** Hono on the same Worker, under `/api/*`.
- **Database:** Cloudflare D1 with Drizzle ORM and versioned SQL migrations.
- **Authentication:** self-hosted TOTP + HMAC-signed `__Host-` session cookie, backup codes, rate
  limiting and session revocation. No external identity provider.
- **Hostname:** the free `*.workers.dev` hostname. No custom domain is required.

## Prerequisites

- Node.js **22.15.0** (see `.node-version`).
- npm 10.9.2 or newer.
- A free Cloudflare account for deployment. No payment details are required.
- An authenticator app for local or production login.

## Quick start

```bash
npm ci --no-audit --no-fund
cp .dev.vars.example .dev.vars

# Generate real local secrets and an otpauth URI.
npm run auth:generate

# Edit .dev.vars with the generated AUTH_* values, then:
npm run db:migrate:local
npm run dev
```

Open the URL printed by Vite, enroll the `otpauth://` URI in an authenticator app, and sign in with the
current 6-digit code. The first successful login creates the single owner row in D1.

Local state lives in `.wrangler/`. `.dev.vars` is git-ignored and must never be committed.

## Commands

| Command                     | Purpose                                                     |
| --------------------------- | ----------------------------------------------------------- |
| `npm run dev`               | Vite dev server with the Worker, Static Assets and local D1 |
| `npm run build`             | Production build into `dist/client` and `dist/worker`       |
| `npm run preview`           | Preview the production build locally                        |
| `npm run deploy`            | Build and deploy with Wrangler                              |
| `npm run deploy:dry-run`    | Build and validate the Worker bundle without deploying      |
| `npm run typecheck`         | Type-check web, Worker and tooling projects                 |
| `npm run lint`              | ESLint                                                      |
| `npm run format:check`      | Prettier check                                              |
| `npm test`                  | Vitest inside the Workers runtime with D1 migrations        |
| `npm run check`             | Typecheck + lint + tests                                    |
| `npm run db:generate`       | Generate a Drizzle migration after schema changes           |
| `npm run db:migrate:local`  | Apply migrations to local D1                                |
| `npm run db:migrate:remote` | Apply migrations to remote D1                               |
| `npm run auth:generate`     | Generate TOTP secret, session key and otpauth URI           |

## API surface

| Method | Route                    | Auth     | Purpose                                          |
| ------ | ------------------------ | -------- | ------------------------------------------------ |
| `GET`  | `/api/health`            | public   | Liveness plus D1 reachability; no sensitive data |
| `POST` | `/api/auth/login`        | public   | TOTP or single-use backup code                   |
| `POST` | `/api/auth/logout`       | public   | Clear the session cookie                         |
| `GET`  | `/api/auth/session`      | required | Current session and owner                        |
| `POST` | `/api/auth/logout-all`   | required | Revoke every existing session                    |
| `POST` | `/api/auth/backup-codes` | required | Issue ten single-use backup codes once           |

Financial routes (`/api/portfolios/*`, `/api/assets`, `/api/market-data/*`, watchlists, screener and
dashboard) use the same session requirement. See [docs/04-modules.md](./docs/04-modules.md) and
[docs/05-market-data.md](./docs/05-market-data.md).

All mutating requests require a same-origin `Origin` plus `X-Requested-With: fetch`; the session cookie
is `__Host-pcc_session`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`.

## Production checklist

Deployment requires the Cloudflare account owner. The full readiness record, secrets matrix and backup
runbook are in [docs/08-deployment.md](./docs/08-deployment.md) section 15.

1. `npx wrangler login` (or set a scoped `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`).
2. `npx wrangler d1 create portfolio-control-center-db` and replace the placeholder `database_id` in
   `wrangler.jsonc`.
3. Take a Time Travel bookmark and export the existing database before any migration.
4. `npx wrangler d1 migrations apply portfolio-control-center-db --remote` and confirm with
   `npx wrangler d1 migrations list portfolio-control-center-db --remote`.
5. Set the required secrets with `npx wrangler secret put`: `AUTH_TOTP_SECRET`, `AUTH_SESSION_KEY`,
   `AUTH_USER_EMAIL`. Optionally set `AUTH_USER_NAME`, `FINNHUB_API_KEY` and `TWELVE_DATA_API_KEY`.
6. Run `npm run deploy` (or the manual **Deploy production** workflow with confirmation `deploy`).
7. Verify `GET /api/health` returns `ok`, log in with TOTP, and confirm a protected route rejects
   unauthenticated requests.
8. Generate backup codes once and store them offline. Store `AUTH_*` secrets in a password manager.
9. Run the scratch-database restore drill against remote (section 9.3).

No production deployment has been performed by this repository yet; the remote migration state is
unknown and there is no production URL.

## Project structure

```text
src/
  application/          # use cases: ledger, valuation, market data, dashboard, watchlists, screener
  domain/               # ledger, FIFO, decimal money, dates, market types
  http/                 # Hono app, routes, middleware, DTOs
  infrastructure/
    auth/               # TOTP, sessions, backup codes, rate limiting
    db/                 # Drizzle schema, client, generated migrations
    market/             # optional provider adapters
  shared/               # API contracts shared by Worker and SPA
  web/                  # React SPA, pages, components, API client, styles
public/                 # static headers and robots policy
tests/                  # unit and Worker integration tests
docs/                   # architecture and delivery documentation
scripts/                # local-only tooling
```

## Documentation

Start at [docs/README.md](./docs/README.md), then read
[Phase 0 as-built](./docs/14-phase-0.md). Key references:

- [Architecture](./docs/01-architecture.md)
- [Deployment](./docs/08-deployment.md)
- [Authentication](./docs/13-authentication.md)
- [Dependencies](./docs/12-dependencies.md)
- [Decisions and open questions](./docs/11-decisions-and-questions.md)
