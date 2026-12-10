# 08 — Deployment and Operations

> Phase 6 status (2026-12-10): Phases 1–5 are implemented and verified locally (135 tests). The Worker,
> D1 schema, authentication, local development flow, tests and CI workflow exist. **No production
> deployment has been performed yet**: the local Wrangler session is not authenticated, the D1
> `database_id` is still a placeholder, and production secrets have not been provisioned. The
> production readiness review and a local D1 backup/restore drill are complete; see section 15.

## 1. Topology

```text
GitHub repository (main)
   │ push / pull request
   ▼
GitHub Actions CI (free for public repos; private repos consume free minutes)
   │ npm ci → typecheck → lint → format → test → build → wrangler dry-run
   ▼
Cloudflare Worker "portfolio-control-center"
   ├─ Static Assets    → React SPA and SPA fallback
   ├─ /api/*           → Hono JSON API (run_worker_first)
   ├─ D1 binding DB    → portfolio-control-center-db
   └─ Worker secrets   → TOTP secret, session key, owner email
        ▲
        │ HTTPS + __Host- session cookie
   Browser (React SPA)
```

One Worker serves both the SPA and the API. This keeps the API same-origin, removes CORS from the
security surface and gives one deploy unit. Cloudflare Pages is not used.

### Why not Cloudflare Access

Cloudflare Access can protect a `*.workers.dev` hostname, but Zero Trust Free requires payment details
at activation. That violates the no-card constraint. The replacement is the self-hosted TOTP + signed
cookie design in [13-authentication.md](./13-authentication.md). If a card ever becomes acceptable,
Access remains a lower-code alternative.

## 2. As-built `wrangler.jsonc`

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "portfolio-control-center",
  "main": "src/http/index.ts",
  "compatibility_date": "2026-11-29",
  "upload_source_maps": true,
  "assets": {
    "binding": "ASSETS",
    "not_found_handling": "single-page-application",
    "run_worker_first": ["/api/*"],
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "portfolio-control-center-db",
      "database_id": "00000000-0000-0000-0000-000000000000",
      "migrations_dir": "src/infrastructure/db/migrations",
    },
  ],
  "observability": { "enabled": true, "head_sampling_rate": 0.1 },
  "vars": {
    "APP_ENV": "production",
    "APP_VERSION": "0.1.0",
    "BASE_CURRENCY": "EUR",
    "AUTH_SESSION_TTL_SECONDS": "2592000",
  },
}
```

Notes:

- `database_id` is a deliberate placeholder. The Cloudflare account owner must replace it with the ID
  printed by `wrangler d1 create`.
- `compatibility_date` is `2026-11-29`, matching the installed Workerd version.
- `nodejs_compat` is not enabled. TOTP, HMAC and hashing use Web Crypto through `otpauth` and
  `crypto.subtle`.
- `run_worker_first` is scoped to `/api/*`, so static assets do not invoke the Worker.
- A daily Cron Trigger is **not** configured in Phase 0. It is a later-phase concern.
- The Vite Cloudflare plugin writes the deployable config to `dist/worker/wrangler.json`; `wrangler
deploy` follows the redirect in `.wrangler/deploy/config.json`. `npm run deploy:dry-run` validates
  this path without uploading.
- The plugin also copies local `.dev.vars` to `dist/worker/.dev.vars` for `vite preview`. The deploy
  scripts run `scripts/strip-local-secrets.mjs` after the build and before Wrangler, so local secrets
  never sit in the deployment artifact. `.dev.vars` remains available for local preview.

## 3. Local development

```bash
npm ci --no-audit --no-fund
cp .dev.vars.example .dev.vars
npm run auth:generate
# paste the generated AUTH_* values into .dev.vars
npm run db:migrate:local
npm run dev
```

- Vite serves the SPA and the Worker together through `@cloudflare/vite-plugin`.
- Local D1 state lives in `.wrangler/state/v3/d1`.
- `.dev.vars` is git-ignored. The example file contains fixed **test-only** values and must not be used
  in production.
- `npm run auth:generate` prints a TOTP secret, a 32-byte session key and an `otpauth://` URI. The URI
  is scanned into an authenticator app.
- The first successful TOTP login creates the single owner row. There is no signup route.

## 4. Production provisioning (manual, owner-only)

Run these steps from the repository root with the Cloudflare account owner present:

```bash
# 1. Authenticate (or export a scoped CLOUDFLARE_API_TOKEN).
npx wrangler login

# 2. Create the production D1 database once.
npx wrangler d1 create portfolio-control-center-db
# Copy the returned database_id into wrangler.jsonc, replacing the placeholder.

# 3. Apply the versioned migrations.
npx wrangler d1 migrations apply portfolio-control-center-db --remote

# 4. Generate credentials locally and store them as Worker secrets.
npm run auth:generate
npx wrangler secret put AUTH_TOTP_SECRET
npx wrangler secret put AUTH_SESSION_KEY
npx wrangler secret put AUTH_USER_EMAIL
# Optional: npx wrangler secret put AUTH_USER_NAME

# 5. Build and deploy.
npm run deploy
```

After the first login:

1. Confirm the health card reports `ok`.
2. Generate backup codes from the home screen and store them offline.
3. Confirm that a second login works and that “Sign out everywhere” invalidates the old session.

Market-data provider keys are **optional**. The application is fully usable without them (manual
valuations remain first-class). Add them only when live quotes, fundamentals, dividends or EOD history
are wanted:

```bash
npx wrangler secret put FINNHUB_API_KEY      # optional: quotes, fundamentals, dividends
npx wrangler secret put TWELVE_DATA_API_KEY  # optional: EOD history and quote fallback
```

`MARKET_DATA_TIMEOUT_MS` is optional and defaults to 8000. Frankfurter FX needs no key. See section 15
for the full required/optional matrix.

### GitHub Actions deployment

The `.github/workflows/deploy.yml` workflow is `workflow_dispatch`-only and requires typing `deploy`.
It needs repository secrets:

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

The workflow applies remote D1 migrations before building and deploying. Worker secrets are **not**
managed by the workflow and must be provisioned manually as above.

## 5. Authentication configuration

Full design: [13-authentication.md](./13-authentication.md). Deployment-relevant points:

1. `AUTH_TOTP_SECRET` is a base32 TOTP secret.
2. `AUTH_SESSION_KEY` is base64/base64url of exactly 32 bytes; other lengths are rejected.
3. `AUTH_USER_EMAIL` identifies the single owner and must match the provisioned user row.
4. The session cookie is `__Host-pcc_session`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`.
5. Mutations require a matching `Origin` and `X-Requested-With: fetch`.
6. Login failures are rate-limited per hashed IP and globally through `auth_attempts`.
7. `POST /api/auth/logout-all` increments `users.session_version`, invalidating every cookie.
8. Backup codes are issued once, displayed once and stored only as SHA-256 hashes.
9. Public routes: `/api/health`, `/api/auth/login`, `/api/auth/logout`; the SPA shell is public but
   contains no data. Everything else in `/api/*` requires a session.

## 6. CI/CD

`.github/workflows/ci.yml` runs on push to `main`, pull requests and manual dispatch:

```text
npm ci --no-audit --no-fund
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
npx wrangler deploy --dry-run --outdir dist-dry-run
```

The deploy workflow repeats typecheck/lint/test, applies remote migrations, builds and deploys. The
`CLOUDFLARE_API_TOKEN` should be scoped to the account and only the permissions needed for Workers and
D1. It must never be committed.

Cloudflare Workers Builds remains a viable alternative, but GitHub Actions is the checked-in path
because it can gate deployment on the full test suite.

## 7. Migrations

- Generated by `drizzle-kit generate` into `src/infrastructure/db/migrations`.
- Applied with `wrangler d1 migrations apply` (tracks applied migrations in `d1_migrations`).
- **Forward-only.** Never edit an applied migration.
- Use expand → migrate → contract for breaking changes.
- D1 has no interactive transactions; keep migrations small and safe to retry.
- Phase 0 ships one migration: `0000_init_auth.sql`, containing `users`, `auth_backup_codes` and
  `auth_attempts`.
- v1 stores only authoritative data. Derived values are recomputed in memory, so migrations do not
  need to rebuild projections.

## 8. Scheduled work

Not implemented in Phase 0. When market-data refresh is authorized:

- Add a Cron Trigger in `wrangler.jsonc`.
- Use a bounded `scheduled()` handler with idempotent, resumable jobs.
- Never recompute lots, positions or performance on a schedule; those are derived on read.
- Keep provider fan-out below free-tier quotas and the Worker subrequest limit.
- Mark provider failures as stale; never block reads.

## 9. Backups

Decision confirmed: **no database copies in the GitHub repository.**

### 9.1 Primary: D1 Time Travel (built-in)

D1 Time Travel is always on, costs nothing extra and requires no scheduled job. It keeps a
point-in-time history and restores a database in place.

- Retention: **7 days on the Workers Free plan**, 30 days on Workers Paid.
- Restore is **destructive**: it overwrites the database in place and cancels in-flight queries.
- A restore returns the previous bookmark, so it can be undone.
- Bookmark retention is bounded, so Time Travel is not a long-term archive.

```bash
# Current bookmark
npx wrangler d1 time-travel info portfolio-control-center-db

# Bookmark at a past time
npx wrangler d1 time-travel info portfolio-control-center-db --timestamp="2026-12-10T09:00:00+00:00"

# Restore (interactive confirmation; add --force only in a controlled script)
npx wrangler d1 time-travel restore portfolio-control-center-db --bookmark=<BOOKMARK>
```

### 9.2 Secondary: logical export (longer retention)

Time Travel only covers 7 days on the free plan. Take a logical SQL export before every migration and
at least monthly:

```bash
# Full schema + data. Never write this into the repository.
npx wrangler d1 export portfolio-control-center-db --remote --output="./backups/pcc-$(date +%Y%m%d).sql"
```

Store the export encrypted (age/GPG, 7-Zip with a strong password, or an encrypted volume) in
owner-controlled storage that is independent of Cloudflare and GitHub. A short-lived, private GitHub
Actions artifact is an acceptable manual fallback, but it is not the primary design and must never be
committed.

The Worker secrets (`AUTH_TOTP_SECRET`, `AUTH_SESSION_KEY`, `AUTH_USER_EMAIL`) are **not** in D1. Store
them separately in a password manager so the database export alone is not a complete recovery kit.

### 9.3 Restore procedure

Restore with Time Travel when the incident is recent. For an older or corrupted state, use the export:

1. Confirm the target database (`wrangler d1 info portfolio-control-center-db`).
2. Create a **scratch** D1 database for the first restore, never the production database:
   `npx wrangler d1 create portfolio-control-center-restore`.
3. Import the dump into the empty scratch database (the dump already contains the schema; do not apply
   migrations first):
   `npx wrangler d1 execute portfolio-control-center-restore --remote --file=./backups/pcc-YYYYMMDD.sql`.
4. Verify the scratch database: run `SELECT count(*)` on key tables, confirm `d1_migrations` contains
   every migration, and point a temporary preview/build at it to confirm the dashboard reads.
5. Only then restore production: Time Travel to a bookmark, or import the dump into production during a
   maintenance window.

### 9.4 Verified drill

A local drill was executed in an isolated persistence directory on 2026-12-10:

1. Applied all seven migrations (`0000`–`0006`) to a fresh database.
2. Inserted a user and a portfolio.
3. Exported the full database with `wrangler d1 export` (14 KB, schema + data).
4. Imported the dump into a second, empty local database with `wrangler d1 execute --file`.
5. Queried the restored database: the user/portfolio join returned the seeded row and
   `d1_migrations` reported 7 applied migrations.

The procedure is therefore verified **locally**. It has **not** been verified against the remote D1
database because Cloudflare credentials are not yet available. Run the same drill against a scratch
remote database immediately after provisioning.

Export caveats: a running export blocks other database requests; virtual tables are not supported by
export (this schema has none); money is stored as `TEXT`, so the int64 precision caveat does not apply.

## 10. Observability

- `observability.enabled: true` enables Workers Logs within the free allowance.
- `wrangler tail` is available for live debugging.
- `GET /api/health` performs a real `SELECT 1` against D1 and returns `ok` or `degraded`; it exposes no
  amounts, PII or secrets.
- Application logs are structured JSON with a request ID and error code. Amounts and secrets must never
  be logged.
- Phase 0 has no sync job history; provider phases must add a durable job/run record.

## 11. Rollback

- `npx wrangler rollback` reverts the Worker to the previous version.
- Static assets are versioned with the Worker deployment.
- Database migrations are not rolled back automatically. Expand/contract discipline, a tested export
  and the ability to restore into a scratch database are the mitigations.
- Keep the last known-good `database_id`, Worker version and encrypted export before risky migrations.

## 12. Free-tier budget check

| Resource              | Free limit     | Expected Phase 0 / v1 usage | Headroom |
| --------------------- | -------------- | --------------------------- | -------- |
| Worker requests       | 100,000/day    | far below                   | large    |
| Worker CPU            | 10 ms/request  | login/health only in Ph 0   | large    |
| D1 storage            | 500 MB/db      | tiny                        | large    |
| D1 rows read          | 5,000,000/day  | far below                   | large    |
| D1 rows written       | 100,000/day    | tiny                        | large    |
| D1 queries/invocation | 50             | below 10                    | medium   |
| GitHub Actions        | plan-dependent | a few minutes per push      | large    |
| Auth                  | self-hosted    | 0 external calls            | —        |

The later binding constraints are CPU per request and D1 queries per invocation. Address them with
bounded in-memory derivation and batched statements, not pre-emptive caches.

## 13. Security checklist

- [x] TOTP secret and session key only via Worker secrets or git-ignored `.dev.vars`.
- [x] Login rate-limited by hashed IP, with a global failure cap.
- [x] Session cookie `__Host-`, `HttpOnly`, `Secure`, `SameSite=Lax`, no `Domain`.
- [x] `session_version` bump revokes every session.
- [x] Mutations require `Origin` match and `X-Requested-With: fetch`.
- [x] All SQL goes through Drizzle parameter binding.
- [x] Backup codes stored only as SHA-256 hashes and consumed atomically.
- [x] Security headers set for API responses and static assets.
- [x] `/api/*` returns 401 without a valid session, except login/logout/health.
- [ ] Audit log for every mutation — not implemented (future).
- [x] D1 backup/restore drill verified locally (section 9.4); remote drill pending credentials.
- [ ] Encrypted logical export is a documented manual procedure, not an automated feature.
- [x] Provider keys are optional Worker secrets; missing keys disable only that provider.

## 14. Deployment authorization gate

Production deployment requires explicit owner authorization **after** the manual Cloudflare steps above
are complete. The repository intentionally keeps `database_id` as a placeholder and does not contain
production secrets. No deploy is performed automatically from a normal push.

## 15. Phase 6 production readiness record

Recorded 2026-12-10. Phase 5 is committed as `bf36b75` and pushed to `origin/phase-2-portfolio`. The
working tree was clean before this review.

### 15.1 What is verified

| Check                    | Result                                                                        |
| ------------------------ | ----------------------------------------------------------------------------- |
| `npm run typecheck`      | pass                                                                          |
| `npm run lint`           | pass                                                                          |
| `npm run format:check`   | pass                                                                          |
| `npm test`               | 135 tests in 14 files pass                                                    |
| `npm run deploy:dry-run` | pass; 7 asset files bundled; `dist/worker/.dev.vars` stripped                 |
| `npm audit --omit=dev`   | 0 vulnerabilities                                                             |
| Fresh-DB migrations      | all 7 (`0000`–`0006`) apply cleanly to an empty local database                |
| Backup/restore drill     | export → import into a second local DB → joined row and 7 migrations verified |

`npm audit` (including dev dependencies) reports 9 advisories in `esbuild`/`drizzle-kit` and
`ws`/`miniflare`/`wrangler`. They are **development-only** (local dev server and CLI tooling); none ship
in the Worker bundle, and `--omit=dev` is clean. The proposed fixes require breaking or out-of-range
version bumps. Defer them to a dedicated dependency-upgrade change and re-run the full suite then.

### 15.2 Secrets and configuration matrix

Set Worker secrets with `npx wrangler secret put <NAME>`. Non-secret values belong in `wrangler.jsonc`
under `vars`.

| Name                       | Required | Kind          | Purpose                                         |
| -------------------------- | -------- | ------------- | ----------------------------------------------- |
| `DB` (D1 binding)          | yes      | binding       | Replace the placeholder `database_id` first     |
| `ASSETS`                   | yes      | binding       | Static SPA; already configured                  |
| `APP_ENV`                  | yes      | var           | `production`                                    |
| `APP_VERSION`              | yes      | var           | `0.1.0`                                         |
| `BASE_CURRENCY`            | yes      | var           | `EUR`                                           |
| `AUTH_SESSION_TTL_SECONDS` | yes      | var           | Default `2592000` (30 days)                     |
| `AUTH_TOTP_SECRET`         | yes      | worker secret | Base32 TOTP secret from `npm run auth:generate` |
| `AUTH_SESSION_KEY`         | yes      | worker secret | Base64 of exactly 32 bytes                      |
| `AUTH_USER_EMAIL`          | yes      | worker secret | Must match the single owner row                 |
| `AUTH_USER_NAME`           | no       | worker secret | Display name for the owner                      |
| `AUTH_IP_HASH_KEY`         | no       | worker secret | Falls back to `AUTH_SESSION_KEY` when absent    |
| `FINNHUB_API_KEY`          | no       | worker secret | Quotes, fundamentals and dividends (free tier)  |
| `TWELVE_DATA_API_KEY`      | no       | worker secret | EOD history and quote fallback (free tier)      |
| `MARKET_DATA_TIMEOUT_MS`   | no       | var/secret    | Defaults to `8000`                              |

Generate the auth values with `npm run auth:generate`, store the `otpauth://` URI in an authenticator
app, and keep the values in a password manager. Never reuse `.dev.vars.example` values in production.

### 15.3 Migration plan

Local history: `0000_init_auth`, `0001_phase1_ledger_core`, `0002_phase1_manual_valuations`,
`0003_phase1_ledger_write_guards`, `0004_omniscient_scarecrow`, `0005_nosy_hedge_knight`,
`0006_slippery_lockjaw`.

Safety review:

- `0004` and `0005` contain `DROP TABLE asset_valuations`, but both are **safe table rebuilds**: create
  `__new_asset_valuations`, copy every row, drop the old table, rename the new one. `0004` normalises
  valuations to `unit`; `0005` adds the `source` column with a `'manual'` default and creates the
  market-data tables. No valuation rows are discarded.
- `0006` is purely additive: `watchlists` and `watchlist_items`.
- No migration deletes user, ledger, account or valuation rows.

Remote state is **not yet known** because Wrangler is unauthenticated. After authentication, inspect it
before applying anything:

```bash
npx wrangler d1 info portfolio-control-center-db
npx wrangler d1 migrations list portfolio-control-center-db --remote
```

If the remote database is empty, all 7 migrations apply. If some are already applied, only the pending
ones run. Take a Time Travel bookmark and a logical export first (section 9), then apply:

```bash
npx wrangler d1 export portfolio-control-center-db --remote --output="./backups/pre-phase6.sql"
npx wrangler d1 migrations apply portfolio-control-center-db --remote
npx wrangler d1 migrations list portfolio-control-center-db --remote
```

Never drop, recreate or reset the production database as a deployment shortcut.

### 15.4 Production verification checklist (after credentials are provided)

1. `npx wrangler whoami` shows the intended account.
2. `npx wrangler d1 info portfolio-control-center-db` matches the `database_id` in `wrangler.jsonc`.
3. `npx wrangler d1 migrations list ... --remote` shows no pending migration.
4. `npx wrangler secret list` shows the required names (values are never printed).
5. `npm run deploy:dry-run` passes locally.
6. `npm run deploy` succeeds; record the deployed Worker version and URL.
7. `GET /api/health` returns `status: "ok"`.
8. A protected route returns `401` without a session; login with TOTP succeeds.
9. Create/edit data, reload, and confirm persistence across requests.
10. Confirm the SPA loads, the dashboard renders, and asset detail/charts/watchlists/screener work.
11. Check `wrangler tail` for structured logs and no secret leakage.
12. Generate backup codes once, store them offline, and run the scratch-DB restore drill against remote.

### 15.5 Security review result

- Every `/api/*` route except login, logout and health requires a valid session (`requireSession`).
- Portfolio/service access goes through `requireOwnedPortfolio`, so a user cannot read or mutate another
  owner's portfolio. The app is single-owner by design and has no signup route.
- Session cookie: `__Host-pcc_session`, `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`, no `Domain`.
- Mutations require a matching `Origin`, `X-Requested-With: fetch` and, when present, a same-origin
  `Sec-Fetch-Site`. There is no permissive CORS header; reads are same-origin only.
- Login is rate-limited per hashed IP and globally, backed by D1 (not in-memory), with a global cap.
- Provider failures are caught and surfaced as stale/unavailable; provider exception messages never
  include the request URL because API keys travel in query strings. HTTP errors include only a bounded
  response-body excerpt.
- API errors return a generic message plus a request ID. Stack traces are omitted when
  `APP_ENV=production`; configuration errors return a generic `AUTH_NOT_CONFIGURED`.
- Static assets use `public/_headers` for CSP and the other security headers; API responses set their
  own no-store/security headers in middleware.

### 15.6 Current blockers

Phase 6 cannot finish until the owner provides Cloudflare access:

1. Authenticate Wrangler (`npx wrangler login`) or export a scoped `CLOUDFLARE_API_TOKEN` plus
   `CLOUDFLARE_ACCOUNT_ID`.
2. Create or identify the production D1 database and put its `database_id` into `wrangler.jsonc`.
3. Provision the required `AUTH_*` Worker secrets (and optional provider keys).
4. Authorize the deploy.

Until then, no production URL exists, the remote migration state is unknown, and the remote restore
drill has not run. None of those are claimed as done.
