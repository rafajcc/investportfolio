# 08 — Deployment and Operations

> Phase 0 status: the Worker, D1 schema, authentication gate, local development flow, tests and CI
> workflow exist. Production has **not** been deployed. No production URL exists yet.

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

No market-data provider keys are needed in Phase 0. Do not add provider secrets until the provider
phase is authorized.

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

Phase 0 does not implement automatic backups. The first backup milestone must provide a full,
client-triggered downloadable export encrypted before it leaves the browser/Worker boundary. The user
stores that file independently.

Future automatic backups must write to independent private storage, not the source repository. Before
enabling them, verify that the chosen storage has a permanent free tier, requires no card and creates no
indirect cost. A weekly `wrangler d1 export` stored as a short-lived GitHub Actions artifact can be a
manual fallback, but it is not the primary design.

Restore drills are required before relying on any backup: import into a scratch D1 database and verify
the application can read it.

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
- [ ] Audit log for every mutation — later phase.
- [ ] Encrypted export and restore drill — next infrastructure milestone.
- [ ] Provider keys — only when a provider phase is authorized.

## 14. Deployment authorization gate

Production deployment requires explicit owner authorization **after** the manual Cloudflare steps above
are complete. The repository intentionally keeps `database_id` as a placeholder and does not contain
production secrets. No deploy is performed automatically from a normal push.
