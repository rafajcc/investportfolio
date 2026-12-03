# 14 — Phase 0 As-Built Record

Status: **implemented and locally verified on 2026-12-03**. Production not deployed.

Phase 0 delivered the infrastructure skeleton only. It contains no financial domain logic, no
transactions, no positions, no valuations, no market-data providers, no charts and no dashboard. Phase
1 must not begin without explicit authorization.

## 1. What Phase 0 had to prove

| Requirement                              | Result                                                                   |
| ---------------------------------------- | ------------------------------------------------------------------------ |
| React + TypeScript + Vite SPA            | Done; production bundle builds                                           |
| One Cloudflare Worker with Static Assets | Done; SPA fallback plus `/api/*` Worker-first                            |
| Hono REST API                            | Done; health and authentication routes                                   |
| D1 + Drizzle schema and migrations       | Done; `0000_init_auth.sql`                                               |
| TOTP login                               | Done; `otpauth@9.6.0`, ±1 time step                                      |
| Signed session cookie                    | Done; HMAC-SHA256 `__Host-pcc_session`                                   |
| Brute-force protection                   | Done; hashed-IP and global attempt caps in D1                            |
| Recovery codes                           | Done; ten single-use SHA-256 hashes                                      |
| Session revocation                       | Done; `users.session_version` increment                                  |
| CSRF protection                          | Done; same-origin `Origin` plus `X-Requested-With`                       |
| Secure cookie semantics                  | Done; `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`                     |
| Health check with real D1 query          | Done; `SELECT 1`, returns `ok`/`degraded`                                |
| Local and production configuration       | Done; `.dev.vars`, Worker secrets, `wrangler.jsonc`                      |
| CI                                       | Configured; GitHub Actions typecheck, lint, format, test, build, dry-run |
| Automated tests                          | Done; 4 files, 18 tests                                                  |
| Deployable `workers.dev` setup           | Prepared; deployment blocked on account-owner steps                      |
| Zero recurring cost, no card             | Preserved; free plans only, self-hosted auth                             |

## 2. As-built structure

```text
.github/workflows/
  ci.yml                     # push/PR/manual verification
  deploy.yml                 # manual production deploy with typed confirmation
scripts/
  generate-auth-secrets.mjs  # local TOTP secret, session key, otpauth URI
  strip-local-secrets.mjs    # removes dist/worker/.dev.vars before deploy
src/
  application/               # empty in Phase 0
  domain/                    # empty in Phase 0
  http/
    app.ts                   # middleware, routes, error/not-found handling
    index.ts                 # Worker entry point
    dto/auth.ts              # Zod login payload schema
    lib/errors.ts            # uniform JSON error envelope
    middleware/              # auth, CSRF, request ID, security headers
    routes/                  # health, auth
    types.ts                 # Hono environment
  infrastructure/
    auth/                    # TOTP, session, backup codes, rate limit, service
    db/
      client.ts              # Drizzle client factory for D1
      schema/auth.ts         # users, auth_backup_codes, auth_attempts
      migrations/            # generated SQL plus Drizzle metadata
  shared/
    contracts.ts             # API response types shared by Worker and SPA
  web/
    App.tsx                  # session gate
    api/client.ts            # same-origin fetch wrapper with CSRF headers
    pages/                   # LoginPage, HomePage
    styles/app.css
tests/
  setup.ts                   # per-test D1 reset and migration application
  helpers/api.ts             # SELF client, cookies, TOTP, tampering helpers
  integration/               # auth and health endpoints
  unit/                      # TOTP windows, backup-code generation
public/
  _headers                   # static security headers
  robots.txt                 # deny indexing
```

`src/domain` and `src/application` are intentionally empty. They exist so later phases have a stable
boundary instead of growing inside the HTTP layer.

## 3. Data model created in Phase 0

Migration: `src/infrastructure/db/migrations/0000_init_auth.sql`.

### `users`

| Column            | Type    | Notes                                 |
| ----------------- | ------- | ------------------------------------- |
| `id`              | TEXT PK | UUID                                  |
| `email`           | TEXT    | unique, normalized lowercase          |
| `display_name`    | TEXT    | nullable                              |
| `base_currency`   | TEXT    | default `EUR`                         |
| `locale`          | TEXT    | default `en-IE`                       |
| `timezone`        | TEXT    | default `Europe/Dublin`               |
| `session_version` | INTEGER | default 1; increment revokes sessions |
| `last_login_at`   | TEXT    | nullable ISO timestamp                |
| `created_at`      | TEXT    | ISO timestamp                         |
| `updated_at`      | TEXT    | ISO timestamp                         |

The TOTP secret and session signing key are **not** stored in D1; they are Worker secrets.

### `auth_backup_codes`

| Column       | Type    | Notes                         |
| ------------ | ------- | ----------------------------- |
| `id`         | TEXT PK | UUID                          |
| `user_id`    | TEXT FK | cascade delete                |
| `code_hash`  | TEXT    | SHA-256 of normalized code    |
| `created_at` | TEXT    | ISO timestamp                 |
| `used_at`    | TEXT    | nullable; set once atomically |

### `auth_attempts`

| Column         | Type    | Notes                             |
| -------------- | ------- | --------------------------------- |
| `id`           | TEXT PK | UUID                              |
| `ip_hash`      | TEXT    | HMAC-SHA256 of `CF-Connecting-IP` |
| `attempted_at` | TEXT    | ISO timestamp                     |
| `success`      | INTEGER | 0 or 1                            |

No portfolio, transaction, price or FX table exists yet. Derived values will remain in memory in v1;
there is no `portfolio_daily` cache.

## 4. Authentication behavior

Detailed design: [13-authentication.md](./13-authentication.md).

1. `POST /api/auth/login` accepts exactly one of `code` (six digits) or `backupCode`.
2. The first successful login creates the single owner row from `AUTH_USER_EMAIL`; there is no signup.
3. TOTP is verified with a ±1-step window.
4. Backup codes are normalized (case and separators ignored), hashed and consumed with a conditional
   update so a code cannot be used twice.
5. Failures are recorded per HMAC-hashed IP. Limits: 5 failures / 15 minutes, 10 / 1 hour; global cap
   30 failures / 1 hour.
6. A successful login returns a signed session token in `__Host-pcc_session`.
7. `POST /api/auth/logout-all` increments `users.session_version`, invalidating every previously issued
   cookie.
8. `POST /api/auth/backup-codes` issues ten codes exactly once and returns plaintext only in that
   response.

Public API routes: `/api/health`, `/api/auth/login`, `/api/auth/logout`. The SPA shell is public but
contains no portfolio data. Every other `/api/*` route requires a valid session.

## 5. API surface

| Method | Route                    | Auth     | Purpose                       |
| ------ | ------------------------ | -------- | ----------------------------- |
| GET    | `/api/health`            | public   | Liveness plus D1 reachability |
| POST   | `/api/auth/login`        | public   | TOTP or backup code           |
| POST   | `/api/auth/logout`       | public   | Clear session cookie          |
| GET    | `/api/auth/session`      | required | Current session and owner     |
| POST   | `/api/auth/logout-all`   | required | Revoke every session          |
| POST   | `/api/auth/backup-codes` | required | Issue ten codes once          |

Errors use `{ "error": { "code", "message", "requestId" } }`. Responses include security headers; API
responses use `default-src 'none'; frame-ancestors 'none'; base-uri 'none'`.

## 6. Configuration

### `wrangler.jsonc`

- `name`: `portfolio-control-center`
- `main`: `src/http/index.ts`
- `compatibility_date`: `2026-11-29` (matches installed Workerd)
- `assets.binding`: `ASSETS`
- `assets.not_found_handling`: `single-page-application`
- `assets.run_worker_first`: `["/api/*"]`
- D1 binding `DB`, database `portfolio-control-center-db`
- `database_id`: placeholder `00000000-0000-0000-0000-000000000000`
- `observability`: enabled with 10 % head sampling
- `nodejs_compat`: not enabled

### Secrets and variables

| Name                       | Kind             | Purpose                              |
| -------------------------- | ---------------- | ------------------------------------ |
| `AUTH_TOTP_SECRET`         | secret           | base32 TOTP secret                   |
| `AUTH_SESSION_KEY`         | secret           | base64/base64url of exactly 32 bytes |
| `AUTH_USER_EMAIL`          | secret           | single owner identity                |
| `AUTH_USER_NAME`           | secret, optional | display name                         |
| `AUTH_SESSION_TTL_SECONDS` | var              | default `2592000`                    |
| `APP_ENV`                  | var              | deployment environment label         |
| `APP_VERSION`              | var              | `0.1.0`                              |
| `BASE_CURRENCY`            | var              | `EUR`                                |

The Worker rejects `AUTH_SESSION_KEY` values that do not decode to exactly 32 bytes.

## 7. Verification performed locally

Environment: Node `22.15.0`, npm `10.9.2`, Windows, Workerd via Wrangler `4.170.0`.

```text
npm ci --no-audit --no-fund        → 255 packages, exit 0 (clean temp directory)
npm run typecheck                  → exit 0
npm run lint                       → exit 0
npm run format:check               → after `npm run format`, exit 0
npm test                           → 4 files, 18 tests passed
npm run build                      → exit 0
npm run deploy:dry-run             → exit 0; local .dev.vars stripped before validation
npm run db:migrate:local           → 0000_init_auth.sql applied locally
npm run dev                        → Vite 8.4.1 on http://localhost:5173
```

Local HTTP smoke test:

| Check                                  | Result                                                    |
| -------------------------------------- | --------------------------------------------------------- |
| `GET /api/health`                      | `200`, `status: ok`, database `ok`                        |
| `GET /`                                | `200`, HTML with root element                             |
| `GET /api/auth/session` without cookie | `401 UNAUTHENTICATED`                                     |
| Login with current TOTP                | `200`, `Set-Cookie` with `__Host-pcc_session`             |
| Session with cookie                    | `200`, owner identity                                     |
| Login with invalid TOTP                | `401 INVALID_CREDENTIALS`                                 |
| Mutation without CSRF headers          | `403 INVALID_ORIGIN` / `INVALID_CSRF_HEADER`              |
| Tampered session cookie                | `401`                                                     |
| Logout                                 | `200`, clears the browser cookie                          |
| Old cookie after plain logout          | Still valid until expiry; use `logout-all` for revocation |

Build sizes: Worker `461.32 kB` raw / `108.39 kB` gzip; client JS `230.17 kB` raw / `71.74 kB` gzip;
CSS `8.17 kB` raw / `2.58 kB` gzip.

### Automated test inventory

| File                               | Coverage                                                                                                                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/totp.test.ts`          | current step, adjacent steps, rejected window, malformed input                                                                                                                                  |
| `tests/unit/backup-codes.test.ts`  | ten unique grouped codes, normalization before hashing                                                                                                                                          |
| `tests/integration/health.test.ts` | healthy D1, security headers                                                                                                                                                                    |
| `tests/integration/auth.test.ts`   | unauthenticated access, Origin and CSRF header rejection, `Sec-Fetch-Site`, invalid TOTP, valid login/session, tampered cookie, logout-all revocation, backup-code single use, IP rate limiting |

The integration tests run inside Workerd against real D1 bindings, applying the same migrations as
production and resetting the database before each test.

## 8. CI/CD as built

`.github/workflows/ci.yml`:

- Triggers: push to `main`, pull requests, manual dispatch.
- `actions/checkout@v7`, `actions/setup-node@v7`, Node from `.node-version`, npm cache.
- `npm ci --no-audit --no-fund`, typecheck, lint, format check, tests, build, `wrangler deploy
--dry-run`.

`.github/workflows/deploy.yml`:

- Manual `workflow_dispatch` only; requires the literal confirmation `deploy`.
- Uses the `production` GitHub environment.
- Repeats typecheck, lint and tests, applies remote D1 migrations, builds and deploys.
- Requires `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets.

Worker secrets are deliberately **not** managed by CI. They are set manually with `wrangler secret
put`.

## 9. What is intentionally absent

- No financial domain, ledger, FIFO, cash, valuation, TWR or XIRR code.
- No transactions, positions, prices, FX or benchmark tables.
- No market-data provider, API key, scheduled trigger or background job.
- No charts, dashboard, reporting, import/export or backup implementation.
- No multiuser UI; the schema is prepared for user scoping but only one owner exists.
- No custom domain, paid plan, trial or credit card.
- No production deployment and no production URL.

## 10. Deployment status and manual gate

The repository is deployable but **nothing has been deployed**. The placeholder D1 `database_id` and
the absence of production secrets are intentional.

The Cloudflare account owner must:

1. Authenticate Wrangler (`wrangler login`) or provide a scoped API token.
2. Create the D1 database and replace the placeholder `database_id`.
3. Apply remote migrations.
4. Set `AUTH_TOTP_SECRET`, `AUTH_SESSION_KEY`, `AUTH_USER_EMAIL` (and optionally `AUTH_USER_NAME`) as
   Worker secrets.
5. Authorize the production deploy.
6. After the first login, enroll the `otpauth://` URI and store backup codes offline.
7. Optionally add the GitHub Actions deploy secrets and run the manual deploy workflow.

Detailed commands: [08-deployment.md](./08-deployment.md).

## 11. Known limitations and follow-ups

| Item                                                                   | Status                                                                                            |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `npm install` without `--legacy-peer-deps` crashes in this environment | Use the committed lockfile and `npm ci`; documented in [12-dependencies.md](./12-dependencies.md) |
| No automatic backups yet                                               | Required next; full downloadable encrypted export first, then independent private storage         |
| No restore drill yet                                                   | Required before relying on backups                                                                |
| No audit log for mutations                                             | Later phase                                                                                       |
| D1 `database_id` placeholder                                           | Owner must replace before deploy                                                                  |
| No production URL                                                      | Deployment not authorized or performed                                                            |
| No Git repository initialized in this workspace                        | CI workflows exist but have not run on GitHub                                                     |
| Phase 1 not started                                                    | Requires explicit authorization                                                                   |

## 12. Phase 1 gate

Phase 1 may start only after explicit authorization. It should begin with the transaction ledger and
the financial domain boundary, not with dashboard polish. Before then, the recommended next
infrastructure step is the encrypted export/restore milestone, because no portfolio data should be
entered without a tested way to get it back out.
