# 10 — Risks, Limits and Mitigations

## 1. Platform limits (Cloudflare Free)

All figures verified around 2026-12-02 from Cloudflare documentation. Re-check before launch; limits
change.

### 1.1 Workers Free

| Limit                     | Value                  | Impact                                   | Mitigation                                                                                   |
| ------------------------- | ---------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------- |
| CPU time                  | **10 ms per request**  | Long-history FIFO/TWR/XIRR can exceed it | Bounded in-memory derivation; date ranges; hard caps; optional single cache only if measured |
| Requests                  | 100,000/day            | A polling UI could exhaust it            | No polling; cache; static assets served without Worker                                       |
| Subrequests               | 50 per request         | Provider fan-out limited                 | Batch provider calls; ≤ 10 subrequests typical                                               |
| Memory                    | 128 MB                 | Large JSON payloads can blow up          | Paginate; cap series length; stream where possible                                           |
| D1 queries per invocation | 50                     | N+1 patterns break                       | `db.batch()`; joins; bounded queries                                                         |
| Worker size               | 3 MB compressed (free) | ECharts + app can approach it            | Code-split; tree-shake ECharts; charts lazy-loaded                                           |
| Cron                      | Included               | Fine                                     | One daily trigger                                                                            |

**The 10 ms CPU limit is the single most important architectural constraint.** It rules out
"recompute the whole portfolio on every request" _for unbounded histories_. v1 addresses it with
bounded replay (≤ 5,000 transactions inline) and date-range limits, not with speculative projection
tables. If measurements show the limit is approached, a single memoized daily series is added.

### 1.2 D1 Free

| Limit                | Value                        | Impact                          | Mitigation                                             |
| -------------------- | ---------------------------- | ------------------------------- | ------------------------------------------------------ |
| Storage per database | 500 MB                       | Years of data could approach it | Daily data only; prune raw intraday; export old prices |
| Account storage      | 5 GB                         | Multiple DBs                    | One DB                                                 |
| Databases            | 10                           | Environment count               | 2 (preview, prod)                                      |
| Rows read            | 5,000,000/day                | Full scans                      | Indexes, date ranges, pagination                       |
| Rows written         | 100,000/day                  | Bulk price backfill             | Chunked, resumable jobs                                |
| Query duration       | 30 days max                  | Irrelevant                      | —                                                      |
| Result size          | 50 MB (effective 2026-11-04) | Large exports                   | Paginate exports                                       |
| Bound parameters     | 100/query                    | Bulk inserts                    | Chunk rows per statement                               |
| Concurrency          | Single-threaded per DB       | Write contention                | One writer; idempotent jobs                            |
| Transactions         | No interactive transactions  | Multi-step logic                | `db.batch()` atomicity; design for idempotency         |
| Backup               | Manual export                | Data loss risk                  | Weekly `wrangler d1 export`                            |

### 1.3 Workers Builds Free

3,000 build minutes/month, 1 concurrent build, 20-minute timeout, 90-day logs. A small Vite build is
1–2 minutes; a few deploys per day is fine.

### 1.4 Authentication

Self-hosted TOTP has no external quota and no card, but it is code the project owns. The risks are
enumerated in §4 and in [13-authentication.md](./13-authentication.md). Cloudflare Access is **not**
used because Zero Trust Free requires payment details at activation.

## 2. Financial-correctness risks

| Risk                                    | Likelihood        | Impact                   | Mitigation                                                      |
| --------------------------------------- | ----------------- | ------------------------ | --------------------------------------------------------------- |
| Floating-point drift                    | High if unguarded | Wrong money              | Decimal strings + decimal.js + lint ban on `parseFloat`         |
| FIFO edge cases (partial fills, splits) | Medium            | Wrong gains              | Property tests + golden fixtures + hand-verified oracle         |
| FX timing mismatch                      | Medium            | Distorted returns        | Explicit rate date stored per transaction; decomposition tested |
| TWR flow misclassification              | Medium            | Misleading performance   | Flow classification table + tests per transaction type          |
| XIRR non-convergence / multiple roots   | Medium            | Wrong or fake number     | `Result` type; surface diagnostics; never guess                 |
| Corporate action errors                 | Medium            | Wrong quantity/cost      | Apply by date, test splits/mergers, allow manual override       |
| Missing prices treated as zero          | Medium            | Inflated/deflated totals | `unavailable` is a first-class state; excluded with warning     |
| Manual value silently overridden        | Medium            | User distrust            | Manual wins for its date; refresh never overwrites it           |
| Short positions unmodelled              | Low (v1)          | Rejected sells           | Explicit `allow_short=false`; documented                        |
| Tax-lot rules differ by jurisdiction    | High              | Not tax-compliant        | FIFO only; state clearly it is not tax advice                   |

## 3. Data-source risks

| Risk                                                   | Likelihood          | Impact                               | Mitigation                                                                           |
| ------------------------------------------------------ | ------------------- | ------------------------------------ | ------------------------------------------------------------------------------------ |
| Free tier changes (e.g. Alpha Vantage 25/day)          | High                | Provider unusable                    | Adapter pattern; config-driven registry; multiple sources                            |
| Twelve Data free coverage excludes held exchanges      | Medium–High         | No automatic prices                  | Verify before enabling; manual mode is the fallback                                  |
| EODHD free quota (20/day) exhausted                    | High                | No refresh                           | Backfill-only role; manual mode; never sole source                                   |
| Stooq access gated/broken                              | High (observed)     | No EU history                        | Disabled by default; manual import fallback                                          |
| Yahoo/Google scraping blocked or against terms         | High                | Legal/reliability                    | Excluded entirely                                                                    |
| CoinGecko Demo is not a commercial licence             | Medium              | Terms violation if used commercially | Personal use only; attribution; crypto optional                                      |
| Provider returns adjusted vs unadjusted prices         | Medium              | Wrong splits/dividends               | Record adjustment policy per adapter; prefer unadjusted + explicit corporate actions |
| Rate-limit exhaustion                                  | Medium              | Stale data                           | Quota ledger; batch; daily refresh only                                              |
| Terms violation (redistribution)                       | Low for private use | Account termination                  | Personal-use only; attribution; no public sharing                                    |
| Identifier ambiguity (same ticker, different exchange) | High                | Wrong instrument                     | OpenFIGI + explicit exchange + user confirmation                                     |
| Provider outage at month-end                           | Medium              | Missing snapshot                     | Carry forward with `stale`; retry next day                                           |

## 4. Authentication and security risks

| Risk                      | Mitigation                                                        |
| ------------------------- | ----------------------------------------------------------------- |
| TOTP secret leaked        | Stored only as a Worker secret; rotate by re-enrolling            |
| Session key leaked        | Rotate `AUTH_SESSION_KEY` (invalidates all sessions)              |
| Brute force               | Rate limit + lockout + 6-digit code with ±1 step                  |
| Phishing                  | TOTP is phishable; passkeys later if this matters                 |
| Lost authenticator        | Single-use backup codes; otherwise rotate the secret              |
| Cookie theft              | `HttpOnly`, `Secure`, `SameSite=Lax`, `__Host-`, bounded lifetime |
| CSRF                      | `SameSite=Lax` + `Origin` check + `X-Requested-With` on mutations |
| Session fixation          | Stateless signed payload; no server-side session ID to fixate     |
| Open redirect after login | Only allow same-origin relative `returnTo`                        |
| Timing attacks            | Constant-time comparisons for HMAC and TOTP                       |
| Preview environment leaks | Separate TOTP secret and separate D1 database per environment     |
| Secrets in client bundle  | Build-time scan; `web` never imports server config                |

## 5. Architectural risks

| Risk                                         | Mitigation                                                                        |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| Derived values drift from ledger             | v1 persists no derived values; every read replays the same pure function          |
| In-memory replay too slow on large histories | Hard caps, date ranges, `LIMIT_EXCEEDED`, optional single cache after measurement |
| Schema migration mistakes                    | Expand/contract, forward-only, exports before risky changes                       |
| Over-engineering early                       | Phased roadmap; manual data before providers; no cache before measurement         |
| Vendor lock-in to Cloudflare                 | Domain logic is pure TS; D1 is SQLite; export path exists                         |
| Bundle bloat (ECharts)                       | Lazy-load chart routes, import only used chart types                              |
| Auth misconfiguration exposing data          | TOTP + signed cookie + tests; preview also protected                              |
| Secrets leaking into client                  | Separate `web`/server imports; build-time scan                                    |

## 6. Operational risks

| Risk                      | Mitigation                                                                      |
| ------------------------- | ------------------------------------------------------------------------------- |
| No alerts when sync fails | `sync_runs` + health page; optional free email/GitHub issue alert               |
| Backup never tested       | Quarterly restore drill                                                         |
| Single maintainer         | Documentation, ADR log, tests as specification                                  |
| Free-tier policy change   | Cost model documented; migration path to paid is a config change, not a rewrite |
| Timezone/DST bugs         | Date-only strings; tests run in extreme timezones                               |
| Browser storage cleared   | All state server-side; no critical local data                                   |
| Lost TOTP device          | Backup codes; re-enrollment procedure documented                                |

## 7. Explicit non-goals and their consequences

- **Not tax compliant.** FIFO is one of many possible jurisdictions' rules. The app must state this.
- **Not real-time.** Daily EOD data only. Intraday would need paid data and more CPU.
- **Not multi-broker automated.** Manual entry and CSV import, not broker APIs.
- **Not a robo-advisor.** No recommendations; the future Radar is deterministic and optional.
- **Not a public service.** TOTP-protected, personal-use licences only.

## 8. Decision triggers for revisiting the architecture

Revisit only if one of these becomes true:

1. CPU consistently > 8 ms p95 on dashboard reads → add the single `portfolio_daily` cache, or narrow
   default date ranges.
2. CPU still too high with the cache → move heavy computation to a separate Worker or an offline
   script; do not add a queue for a single user.
3. D1 storage > 300 MB → archive raw prices, keep monthly aggregates.
4. More than one active user → implement the already-present `portfolio_members` flow and per-user
   quotas.
5. Need intraday data → paid provider; the provider abstraction already isolates the change.
6. A card becomes acceptable → Cloudflare Access can replace the self-hosted auth with less code.
7. A provider changes terms or quotas → disable it; manual mode and the ledger are unaffected.

Until then, the simple architecture stands.
