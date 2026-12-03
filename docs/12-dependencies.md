# 12 — Dependency Compatibility (as built, 2026-12-03)

Versions below were installed and verified with `npm ci`, `npm run typecheck`, `npm run lint`,
`npm test`, `npm run build` and `wrangler deploy --dry-run`. All direct versions are pinned exactly in
`package.json`; `package-lock.json` is committed.

## 1. Runtime dependencies

| Package       | Version   | Role       | Notes                                                         |
| ------------- | --------- | ---------- | ------------------------------------------------------------- |
| `react`       | `19.3.1`  | SPA        | Stable                                                        |
| `react-dom`   | `19.3.1`  | SPA        | Matches `react`                                               |
| `hono`        | `4.13.23` | HTTP API   | Runs on Workerd                                               |
| `drizzle-orm` | `0.45.4`  | ORM        | Stable 0.x line, D1 driver included                           |
| `zod`         | `4.6.7`   | Validation | v4 API                                                        |
| `otpauth`     | `9.6.0`   | TOTP       | Default ESM build uses bundled noble hashes; no `node:crypto` |

The Worker bundle currently builds to about 461 kB raw / 108 kB gzip (Worker), plus a 230 kB raw /
72 kB gzip client bundle. This is well within the free Worker size limit.

`otpauth` replaced the hand-written TOTP path during Phase 0. It provides RFC 4226/6238 generation and
validation, including constant-time token comparison, while remaining Workers-compatible.

## 2. Development dependencies

| Package                     | Version        | Role                             |
| --------------------------- | -------------- | -------------------------------- |
| `vite`                      | `8.4.1`        | Build/dev server                 |
| `@vitejs/plugin-react`      | `6.3.1`        | React fast refresh               |
| `@cloudflare/vite-plugin`   | `1.70.2`       | Worker + Static Assets build/dev |
| `wrangler`                  | `4.170.0`      | Local D1, dry-run, deploy        |
| `vitest`                    | `4.1.12`       | Test runner                      |
| `@cloudflare/vitest-plugin` | `1.10.2`       | Workerd + D1 test runtime        |
| `typescript`                | `6.0.3`        | Type checking                    |
| `@cloudflare/workers-types` | `5.20261201.1` | Worker/D1 types                  |
| `drizzle-kit`               | `0.31.11`      | Migration generation             |
| `eslint`                    | `10.16.0`      | Lint                             |
| `typescript-eslint`         | `8.74.0`       | TypeScript rules                 |
| `@eslint/js`                | `10.0.1`       | ESLint base config               |
| `globals`                   | `17.15.0`      | Browser/Node globals             |
| `prettier`                  | `3.10.1`       | Formatting                       |
| `@types/node`               | `22.20.7`      | Build/tooling types              |
| `@types/react`              | `19.3.3`       | React types                      |
| `@types/react-dom`          | `19.3.0`       | React DOM types                  |

Node is pinned to `22.15.0` in `.node-version`, which satisfies Vite 8 (`^20.19.0 || >=22.12.0`) and
Vitest 4.

## 3. Deferred dependencies

These were considered but are **not installed** in Phase 0 because no financial logic exists yet:

| Package                           | Intended phase   | Reason to defer                               |
| --------------------------------- | ---------------- | --------------------------------------------- |
| `decimal.js`                      | Financial domain | Needed only when calculations begin           |
| `echarts`                         | Charts           | No charts in Phase 0                          |
| `fast-check`                      | Property tests   | Add with the domain invariants                |
| `@testing-library/react`          | Component tests  | Add when interactive modules exist            |
| `@testing-library/jest-dom`       | DOM assertions   | Add with component tests                      |
| `jose`                            | JWT/JWKS         | Not used: sessions are HMAC cookies, not JWTs |
| `@cloudflare/vitest-pool-workers` | Legacy test pool | Superseded by `@cloudflare/vitest-plugin`     |

Do not add a package until its phase is authorized and the zero-cost/no-card check is repeated.

## 4. Verified compatibility findings

### TypeScript

`typescript-eslint@8.74.0` supports TypeScript `>=4.8.4 <6.1.0`. TypeScript 6.0.3 passes the full
toolchain: `tsc` for the web, Worker and tooling projects; ESLint parsing; Drizzle schema generation;
and the Vite build.

### Vitest and Workers

`@cloudflare/vitest-plugin@1.10.2` is used instead of the legacy `@cloudflare/vitest-pool-workers`.
The tests run inside Workerd with real D1 bindings, `readD1Migrations()` and `applyD1Migrations()`.
`vitest@4.1.12` was deliberately pinned; do not jump to a newer major without re-validating the plugin.

### Drizzle

Stable `drizzle-orm@0.45.4` / `drizzle-kit@0.31.11` generated the initial auth migration and the typed
D1 client works in Workerd. Do not mix stable `drizzle-orm` with the `1.0.0-rc` kit.

### Cloudflare Vite plugin

`@cloudflare/vite-plugin@1.70.2` builds the Worker and client into `dist/worker` and `dist/client` and
writes `dist/worker/wrangler.json`. `wrangler deploy --dry-run` follows the generated deploy config and
correctly resolves the D1 binding, assets and variables.

## 5. Reproducibility

Verified on 2026-12-03 with Node `22.15.0` and npm `10.9.2`:

```text
npm ci --no-audit --no-fund  → 255 packages, exit 0
npm run typecheck            → exit 0
npm run lint                 → exit 0
npm test                     → 4 files, 18 tests passed
npm run build                → exit 0
```

In this Windows environment, a plain `npm install` (without `--legacy-peer-deps`) crashed inside
npm's dependency resolver with `Cannot read properties of null (reading 'edgesOut')`. A clean
`npm ci` from the committed lockfile succeeded and is the supported install path. CI uses `npm ci`.

If a future dependency update makes `npm ci` fail, fix the lockfile in a separate change and re-run the
full verification; do not make CI depend on an unpublished local tree.

## 6. Cloudflare runtime constraints

| Constraint                         | Consequence                                           |
| ---------------------------------- | ----------------------------------------------------- |
| 10 ms CPU/request (free)           | No heavy work in request handlers; bound all replays  |
| 3 MB compressed Worker (free)      | Tree-shake; lazy-load charts later                    |
| Web APIs only (no full Node)       | Use Web Crypto; avoid Node `fs`/`crypto` imports      |
| 50 subrequests/request             | Batch provider calls later                            |
| 128 MB memory                      | Cap series and import sizes                           |
| D1 50 queries/invocation           | Use `db.batch()`; avoid N+1                           |
| D1 has no interactive transactions | Use single statements, conditional updates or batches |

`nodejs_compat` is intentionally not enabled. Enable it only if a dependency genuinely needs Node
built-ins, and then re-check bundle size and runtime behavior.

## 7. Pinning policy

- Exact versions in `package.json` for direct dependencies and dev dependencies.
- `package-lock.json` committed.
- Stable releases only: no rc/beta/canary.
- Upgrades are manual and must pass `typecheck`, `lint`, `format:check`, tests, build and dry-run.
- Re-check provider/Cloudflare terms and free tiers before adding a service.

## 8. Zero-cost / no-card policy for dependencies

| Rule                                             | Status                                             |
| ------------------------------------------------ | -------------------------------------------------- |
| No paid SDK or API client                        | All installed packages are free/open source        |
| No package that needs an account to build or run | Yes                                                |
| No package requiring a card at install           | npm itself never needs one                         |
| No transitive paid service                       | Review `npm ls` before adding anything             |
| License suitable for private use                 | MIT/Apache-2.0/BSD only; review new packages       |
| Workerd-compatible                               | Verified by tests and the production dry-run build |
