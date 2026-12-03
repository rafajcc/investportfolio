# 07 — Testing Strategy

The product _is_ the correctness of its numbers. Tests are therefore concentrated on the domain
layer, with integration tests proving the persistence and Worker boundaries, and a small number of
UI tests proving the data is displayed without re-computation.

## Phase 0 as-built tests

Phase 0 has no financial domain yet, so its suite covers infrastructure and authentication instead:

| File                               | Coverage                                                                                                                                                                                 |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/unit/totp.test.ts`          | current step, adjacent steps, rejected window, malformed input                                                                                                                           |
| `tests/unit/backup-codes.test.ts`  | ten unique grouped codes, normalization before hashing                                                                                                                                   |
| `tests/integration/health.test.ts` | healthy D1, API security headers                                                                                                                                                         |
| `tests/integration/auth.test.ts`   | unauthenticated access, Origin/CSRF rejection, `Sec-Fetch-Site`, invalid TOTP, valid login and session, tampered cookie, logout-all revocation, backup-code single use, IP rate limiting |

Run with `npm test`. The suite uses `@cloudflare/vitest-plugin@1.10.2` inside Workerd with real D1
bindings, applies the production migrations, and resets D1 before each test. Result on 2026-12-03:
4 files, 18 tests passed. The domain, application and UI layers described below are future work.

## 1. Test pyramid

```
        ┌──────────────────────────┐
        │ E2E (Playwright)         │  few, critical journeys, optional
        ├──────────────────────────┤
        │ Integration (Workers+D1) │  route → repo → D1, migrations
        ├──────────────────────────┤
        │ Application (Vitest)     │  use cases with in-memory fakes
        ├──────────────────────────┤
        │ Domain unit (Vitest)     │  money, FIFO, TWR, XIRR — the bulk
        ├──────────────────────────┤
        │ Property / golden        │  invariants, real-world fixtures
        └──────────────────────────┘
```

Target distribution: ~70 % domain unit, ~20 % application/integration, ~10 % UI/E2E.

## 2. Domain unit tests

### 2.1 Money

- parse/format round-trip for: `0`, `-0`, `0.1`, `1e-8` as string, max scale, long integers.
- rejects: `1e10`, `+1`, `.5`, `1.`, `01.2`, empty, whitespace, NaN, Infinity.
- addition/multiplication exactness: `0.1 + 0.2 === 0.3`.
- currency mismatch throws.
- allocation: 100.00 split 3 ways → `33.34, 33.33, 33.33` (largest remainder), sums exactly.
- rounding: half-even at persist, half-up at display.

### 2.2 FIFO

- single buy / single sell.
- partial sells across multiple lots (the §10 worked example).
- sell exactly equal to total quantity leaves zero open lots.
- sell exceeding holdings is rejected (`INSUFFICIENT_LOTS`).
- fees on buy increase basis; fees/taxes on sell reduce proceeds.
- multiple buys same day preserve insertion order.
- zero-quantity and negative-price rejected.
- cost/proceeds allocations sum exactly for awkward quantities (e.g. 1/3).
- short positions remain unsupported: a sell exceeding open lots returns `INSUFFICIENT_LOTS`.
- derived-in-memory replay produces the same lots as a second independent replay (no hidden state).

### 2.3 Corporate actions

Splits are v1. Mergers, spinoffs and return-of-capital tests are added only when those features are
explicitly enabled; the engine must reject unimplemented action types rather than guess.

- 2:1 split doubles quantity, halves unit cost, preserves total cost.
- reverse split.
- fractional share → cash-in-lieu sale.
- merger ratio and cash boot.
- spinoff cost allocation (known fair value and unknown → estimated).
- return of capital reduces basis, excess becomes gain, basis never negative.
- ordering: action before same-day trade.

### 2.4 Cash

- every transaction type's `cash_effect`.
- FX conversion moves between buckets with zero net base change (except fees).
- negative cash allowed and flagged.
- deposits/withdrawals do not create realized gains.

### 2.5 Valuation

- single instrument, single currency.
- multi-currency with FX.
- carried-forward price on weekend.
- missing price → `unavailable`, excluded from total, warning emitted.
- manual unit price overrides an automatic price on the same date.
- manual total value overrides `quantity × price` and is labelled `manual`.
- deleting a manual value falls back to the next source, never to zero.
- position quantity zero → not in holdings but history retained.

### 2.6 TWR

- no flows: TWR equals simple return.
- deposit at end of day does not create return.
- withdrawal at end of day does not create return.
- dividend is internal (increases return).
- multi-day chaining with exact expected value.
- missing valuation → `TWR not available` with `missingDates[]`; no partial number in v1.
- first funding day excluded.
- annualisation only for ≥ 1 year.

### 2.7 XIRR

- one-year 10 % return → ≈ 0.10.
- multiple flows with known IRR (constructed from a chosen rate).
- all-negative or all-positive flows → `INSUFFICIENT_FLOWS`.
- no sign change → `NO_SOLUTION`.
- non-convergent pathological case → `DID_NOT_CONVERGE`.
- multiple roots → `MULTIPLE_ROOTS` warning.
- same-day flows.
- leap year and actual/365 behaviour.
- results stable across repeated runs (determinism).

### 2.8 Authentication

- TOTP generation/verification against RFC 6238 test vectors (SHA-1, 30 s, 6 digits).
- ±1 time step accepted; ±2 rejected; replay outside the window rejected.
- Constant-time comparison paths (no early return on first differing byte).
- Session payload: valid signature accepted; one-byte payload change rejected; one-byte signature
  change rejected.
- Expired session rejected; `session_version` bump invalidates existing cookies.
- Backup code single-use; reuse rejected; unknown code rejected.
- Rate-limit window and lockout arithmetic with a fake clock.
- `__Host-` attributes present: `Secure`, `Path=/`, no `Domain`, `HttpOnly`, `SameSite=Lax`.

### 2.9 Dates

- business-day arithmetic, weekend/holiday carry-forward.
- date-only strings never shift across DST/timezones (test in `Pacific/Kiritimati` and
  `America/Los_Angeles` process timezones).

## 3. Property-based tests (fast-check)

Invariants that must hold for arbitrary valid inputs:

| Invariant                | Statement                                                          |
| ------------------------ | ------------------------------------------------------------------ |
| Conservation of quantity | Σ buys − Σ sells = Σ remaining lot quantities                      |
| Conservation of cost     | Σ consumed cost + Σ remaining cost = Σ original cost + adjustments |
| Allocation exactness     | Σ allocations == total, always                                     |
| Proceeds exactness       | Σ per-lot proceeds == net proceeds                                 |
| FX decomposition         | price_effect + fx_effect == total gain                             |
| TWR chaining             | Π(1+r_d) − 1 == reported cumulative                                |
| Replay determinism       | replay twice → identical lots, cash, positions and gains           |
| Decimal round-trip       | parse(format(x)) == x for canonical x                              |

Property tests run with a fixed seed in CI and a random seed locally; failures print the seed and a
minimal counterexample.

## 4. Golden / fixture tests

`tests/golden/` contains realistic scenarios as JSON:

```
tests/golden/
├─ buy-sell-simple/
│  ├─ transactions.json
│  ├─ prices.json
│  ├─ fx.json
│  └─ expected.json
├─ multi-currency-dividends/
├─ split-and-partial-sell/
├─ deposits-with-twr/
├─ xirr-multi-flow/
└─ missing-price/
```

`expected.json` stores lots, cash, positions, valuations and performance with full precision. A
reviewer can read the fixture and verify the math by hand. Golden files are reviewed like code.

Additionally, a **hand-verified spreadsheet** (kept in `docs/` or as CSV) is the external oracle for
at least: one FIFO scenario, one TWR scenario, one XIRR scenario.

## 5. Application tests

Use in-memory fakes for ports:

- `InMemoryLedgerRepository`, `InMemoryPortfolioRepository`, `FakeClock`, `FakeProvider`.
- `addTransaction`: validation, audit row, **no derived writes**.
- `correctTransaction`: creates a linked pair, original untouched.
- `importCsv`: idempotent on `external_id`, reports skipped duplicates.
- `setManualValuation`: upsert, audit row, precedence over automatic data, deletion falls back.
- `refreshQuotes`: respects quota, marks stale on failure, never overwrites manual or observed history
  with stale data.
- `getDashboard`: derives every value from the ledger; no cache dependency.

## 6. Integration tests (Cloudflare)

Tooling: `@cloudflare/vitest-pool-workers` (runs tests inside `workerd` with a real D1 binding).

Coverage:

- migrations apply cleanly to an empty D1 and are idempotent;
- insert → read round-trip preserves decimal strings exactly;
- `db.batch()` write with a mid-batch failure is atomic;
- foreign keys enforced;
- unique constraints (`external_id`, identifiers) behave;
- route-level tests: auth rejection, validation errors, 404s, pagination;
- TOTP login with a known test secret and fixed clock; adjacent steps accepted, far steps rejected;
- backup code works once, then is rejected;
- tampered, expired and `session_version`-stale cookies rejected;
- login rate limit triggers and resets; foreign `Origin` rejected;
- 50-query-per-invocation budget: a dashboard request issues ≤ N queries (assert via a counting
  wrapper);
- result-size guard: large imports are chunked;
- a performance benchmark asserts a 5,000-transaction replay completes within the CPU budget on the
  target runtime (documented number, not a hard CI gate).

Run locally with Miniflare; in CI with the same versions as production.

## 7. UI tests

- Component tests with Vitest + Testing Library for `QualityBadge`, money formatting, empty states.
- E2E (optional, later) with Playwright against `wrangler dev`:
  1. login with a test TOTP secret → dashboard loads;
  2. add a buy → position appears with correct value;
  3. add a sell → realized gain matches fixture;
  4. deposit → TWR unchanged, value increased;
  5. manual valuation → badge shown and value overrides the automatic price;
  6. provider failure → stale badge shown.

The SPA must be tested to **not** recompute: mock API returns a value and assert it is rendered
verbatim.

## 8. CI pipeline (GitHub Actions, free)

```yaml
# .github/workflows/ci.yml (proposed)
on: [push, pull_request]
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm ci
      - run: npm run typecheck
      - run: npm run lint
      - run: npm run test:unit -- --coverage
      - run: npm run test:integration
      - run: npm run build
```

Coverage gates:

- `domain/**` ≥ 95 % statements and 100 % of the documented invariants;
- overall ≥ 80 %;
- no decrease on PRs (soft gate initially).

## 9. What is _not_ tested automatically

- Live provider responses (they change and are rate-limited). Instead, record fixtures and replay
  them; add a manual, opt-in `npm run provider:smoke` script.
- Real D1 production limits (documented; monitored via logs).
- Legal/terms compliance (manual checklist, see 05).

## 10. Regression policy

Any bug in a financial calculation must produce:

1. a failing test that reproduces it (added first),
2. a fix,
3. a note in the changelog if it changed historical numbers,
4. re-verification of affected derived values (and a cache rebuild only if a cache exists).

No fix is accepted with only a manual verification.
