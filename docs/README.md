# Investment Portfolio Control Center — Architecture Documentation

Status: **Phase 1 implemented and locally verified**. The infrastructure skeleton, authentication gate,
append-only ledger, account-scoped FIFO engine, multi-currency cash, manual valuations, positions, API
and functional UI exist. No market-data provider, automatic price, TWR, XIRR, chart or importer is
implemented yet. See [14-phase-0.md](./14-phase-0.md) and [15-phase-1.md](./15-phase-1.md) for the
as-built records.

This documentation set describes a private, single-user (multiuser-ready) investment portfolio
control center that runs entirely on free Cloudflare plans with **0 € recurring infrastructure and
service cost**, **no credit card**, and **no paid plan or trial**.

## Reading order

| #   | Document                                                         | What it answers                                |
| --- | ---------------------------------------------------------------- | ---------------------------------------------- |
| 1   | [01-architecture.md](./01-architecture.md)                       | System shape, request flow, key decisions      |
| 2   | [02-project-structure.md](./02-project-structure.md)             | Directory layout and ownership of code         |
| 3   | [03-data-model.md](./03-data-model.md)                           | Tables, types, constraints, decimal strategy   |
| 4   | [04-modules.md](./04-modules.md)                                 | Modules, responsibilities, boundaries          |
| 5   | [05-market-data.md](./05-market-data.md)                         | `MarketDataProvider` contract and free sources |
| 6   | [06-financial-calculations.md](./06-financial-calculations.md)   | FIFO, cash, TWR, XIRR, rounding rules          |
| 7   | [07-testing.md](./07-testing.md)                                 | Test pyramid, golden datasets, invariants      |
| 8   | [08-deployment.md](./08-deployment.md)                           | Cloudflare Workers + D1 + self-hosted auth     |
| 9   | [09-roadmap.md](./09-roadmap.md)                                 | Phased delivery plan                           |
| 10  | [10-risks-and-limits.md](./10-risks-and-limits.md)               | Platform limits, risks, mitigations            |
| 11  | [11-decisions-and-questions.md](./11-decisions-and-questions.md) | Confirmed decisions, ADR log, open questions   |
| 12  | [12-dependencies.md](./12-dependencies.md)                       | Verified dependency compatibility              |
| 13  | [13-authentication.md](./13-authentication.md)                   | Self-hosted TOTP + session cookie design       |
| 14  | [14-phase-0.md](./14-phase-0.md)                                 | What was actually built and verified in Ph 0   |
| 15  | [15-phase-1.md](./15-phase-1.md)                                 | What was actually built and verified in Ph 1   |

## One-paragraph summary

The system is a **transaction-ledger-first** portfolio tracker. Users enter trades, dividends, fees,
taxes, deposits, withdrawals, splits and FX conversions manually; there is no broker integration.
Every other number — FIFO cost lots, cash balances, positions, realized and unrealized gains,
portfolio valuation, TWR and XIRR — is **derived deterministically** from that ledger plus dated
market/FX/manual data. In v1 the database stores only authoritative data and derived values are
computed in memory per request, with explicit work limits. A single Cloudflare Worker serves both the
React SPA (Static Assets) and a small JSON API, backed by one D1 (SQLite) database through Drizzle ORM.
Market data is fetched by pluggable, documented `MarketDataProvider` implementations; missing data is
surfaced as `unavailable`, never invented, and any instrument can be valued manually. Monetary
arithmetic uses exact decimal strings and a decimal library in the domain layer, never raw JavaScript
floats.

## Scope confirmed on 2026-12-02

| Area               | Confirmed decision                                                                     |
| ------------------ | -------------------------------------------------------------------------------------- |
| Markets            | Global; no broker integration; all transactions entered manually                       |
| Base currency      | EUR; assets and transactions may use other currencies                                  |
| Asset classes (v1) | Stocks, ETFs, mutual funds, cash; schema allows more later                             |
| Cost method        | FIFO                                                                                   |
| Short positions    | Not supported initially                                                                |
| Manual valuations  | First-class and mandatory fallback for any instrument                                  |
| Tax reporting      | Out of scope; not tax advice                                                           |
| Auth               | Self-hosted TOTP + signed session cookie (Cloudflare Access rejected: requires a card) |
| URL                | `*.workers.dev`                                                                        |
| Dependencies       | Stable versions only                                                                   |
| Total cost         | **0 €**, no card, no paid plan, no trial                                               |

## Non-goals (current scope)

- No trading, order routing, or broker connectivity.
- No tax filing or legal reporting.
- No paid AI, no LLM-generated financial explanations.
- No Investment Radar implementation (only the seams for it, see §Future work).
- Not a public/multi-tenant SaaS. Multiuser is a schema-and-boundary concern, not a launch feature.

## Cost model

| Component                        | Plan        | Cost | Notes                                                           |
| -------------------------------- | ----------- | ---- | --------------------------------------------------------------- |
| Cloudflare Workers               | Free        | 0 €  | 100k req/day, 10 ms CPU/request                                 |
| Cloudflare Workers Static Assets | Free        | 0 €  | SPA hosting, unlimited static requests                          |
| Cloudflare D1                    | Free        | 0 €  | 500 MB/db, 5M row reads/day, 100k row writes/day                |
| Authentication                   | Self-hosted | 0 €  | TOTP + HMAC cookie; no external account, no card                |
| GitHub                           | Free        | 0 €  | Source + CI trigger                                             |
| Workers Builds                   | Free        | 0 €  | 3,000 build minutes/month                                       |
| Market data providers            | Free tiers  | 0 €  | See [05-market-data.md](./05-market-data.md); no card, no trial |
| Domain (optional)                | —           | 0 €  | `*.workers.dev`; custom domain is the only possible cost        |

Everything above is subject to provider terms changing; see
[10-risks-and-limits.md](./10-risks-and-limits.md).

## Verification rule for every new service

Before adding a provider, library, or Cloudflare product, confirm all of the following:

1. It has a permanent free tier.
2. It does **not** require a credit card, purchase order, or paid plan to activate.
3. Its terms permit private, non-commercial, single-user use.
4. There is no unavoidable indirect cost (paid domain, paid TLS, paid build minutes beyond the free
   quota, data egress, etc.).
5. The integration can be disabled without breaking the core ledger or valuation.
