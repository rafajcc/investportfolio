# 05 — Market Data Integration Strategy (Free Sources)

Verified on **2026-12-02** unless stated otherwise. Provider terms and limits change; the app treats
every limit as configuration and every source as replaceable.

## 1. Non-negotiable rules

1. **No scraping.** Only documented APIs, published CSV endpoints and official bulk files. If a site's
   terms forbid automated access, it is not a provider.
2. **No card, no trial, no paid add-on.** A provider is admissible only if its free tier activates
   without payment details and permits the intended use.
3. **Provenance is mandatory.** Every stored price/FX/manual value records `source`, `fetched_at` and
   `quality`. A value without provenance is not displayed.
4. **Absence is a value.** Missing data is `unavailable` with a reason; never zero-filled, silently
   interpolated, or guessed.
5. **Manual data is first-class.** Any instrument can be valued manually, permanently. This is not a
   workaround; it is the guaranteed path for uncovered markets.
6. **Free tier is the ceiling.** No provider is required for the core product to work.
7. **One interface, many adapters.** The application depends only on `MarketDataProvider`.

## 2. Provider admission checklist

Before writing an adapter, confirm and record all of the following in the provider catalogue:

- [ ] Free tier exists and is permanent (not a time-limited trial).
- [ ] Sign-up does **not** require a credit card or purchase order.
- [ ] Terms permit private, non-commercial, single-user use.
- [ ] Automated access is explicitly allowed (API or published CSV).
- [ ] Rate limits and daily/monthly quotas are documented.
- [ ] Coverage includes the assets/markets actually held.
- [ ] Data licence allows storing the data locally for personal analysis.
- [ ] Attribution requirements are known.
- [ ] A failure or shutdown does not block the ledger or manual valuation.
- [ ] The adapter can be disabled by configuration without a deploy.

If any item fails, the source is documented but **not implemented**.

## 3. The provider contract

```ts
export type Quality =
  | 'observed' // fetched from a source and used as-is
  | 'derived' // computed from observed values (e.g. cross FX)
  | 'estimated' // model/interpolation, must be labelled
  | 'carried_forward' // previous value reused for a non-trading day
  | 'stale' // older than the configured freshness threshold
  | 'manual' // entered by the user
  | 'unavailable'; // no value; `value` is null

export interface DataPoint<T> {
  value: T | null;
  asOf: string; // ISO date or timestamp of the underlying observation
  source: string; // provider id, e.g. 'ecb', 'manual'
  quality: Quality;
  note?: string;
}

export interface QuoteRequest {
  instruments: InstrumentRef[]; // { id, figi?, isin?, ticker?, exchange?, currency, kind }
  date?: string; // omit for latest
}

export interface HistoryRequest {
  instrument: InstrumentRef;
  from: string;
  to: string;
  interval: 'daily' | 'weekly' | 'monthly';
}

export interface FxRequest {
  pairs: Array<{ base: string; quote: string }>;
  from: string;
  to: string;
}

export interface ProviderCapabilities {
  quotes: boolean;
  eodHistory: boolean;
  intraday: boolean;
  fx: boolean;
  fundamentals: boolean;
  filings: boolean;
  instrumentLookup: boolean;
  assetKinds: Array<'stock' | 'etf' | 'fund' | 'bond' | 'crypto' | 'cash'>;
  markets: string[]; // ISO countries or MICs
  historyFrom: string; // earliest supported date
  maxSymbolsPerRequest: number;
  rateLimit: { calls: number; per: 'minute' | 'day' | 'month' };
  licence: string; // short human-readable terms summary
  requiresKey: boolean;
  requiresCard: false;
  attribution?: string;
}

export interface MarketDataProvider {
  readonly id: string;
  readonly capabilities: ProviderCapabilities;

  getQuotes(req: QuoteRequest): Promise<DataPoint<Quote>[]>;
  getHistory(req: HistoryRequest): Promise<DataPoint<PriceBar>[]>;
  getFxRates(req: FxRequest): Promise<DataPoint<FxRate>[]>;
  lookupInstrument?(query: InstrumentQuery): Promise<InstrumentCandidate[]>;
  getFundamentals?(req: FundamentalsRequest): Promise<DataPoint<Fundamentals>>;
}
```

`Quote = { price: string; currency: string }` — decimal strings, never `number`.

Adapters are **pure I/O**: no database writes, no business rules. The application service decides what
to persist and how to resolve conflicts. `capabilities.requiresCard` is typed as `false` on purpose:
a provider that needs a card is not admissible.

## 4. Source decision matrix

| Source                                  | Role                    | Free limits                           | Card? | Terms / licence                                                         | Status                          |
| --------------------------------------- | ----------------------- | ------------------------------------- | ----- | ----------------------------------------------------------------------- | ------------------------------- |
| ECB                                     | Primary FX              | Fair use; ~1 req/day                  | No    | Free reuse with attribution; no warranty                                | **Approved**                    |
| Frankfurter                             | FX mirror               | No key; fair use                      | No    | MIT software; underlying central-bank terms apply                       | **Approved fallback**           |
| OpenFIGI                                | Instrument identity     | Free; optional key raises throughput  | No    | Free mapping; no resale                                                 | **Approved**                    |
| SEC EDGAR                               | US filings/fundamentals | 10 req/s; declared User-Agent         | No    | Public filing data; fair-access policy                                  | **Approved (US only)**          |
| CoinGecko Demo                          | Crypto                  | 10k calls/month, 100/min, 1 y history | No    | Attribution required; Demo for personal/testing; commercial needs paid  | **Conditional (crypto only)**   |
| Twelve Data Basic                       | EOD equities/ETFs       | 8 credits/min, 800/day                | No    | Personal/internal use; not licensed for commercial use; limited markets | **Conditional**                 |
| EODHD Free                              | Global EOD secondary    | 20 calls/day, 1 y history             | No    | Personal use; no fundamentals/intraday                                  | **Conditional (backfill only)** |
| Alpha Vantage                           | Diagnostic              | 25 req/day                            | No    | Personal use                                                            | **Rejected as primary**         |
| Finnhub                                 | Quote diagnostic        | 60 calls/min                          | No    | Historical candles premium; personal use                                | **Rejected for history**        |
| Financial Modeling Prep                 | Diagnostic              | 250 calls/day                         | No    | Basic is testing-oriented; licence restrictions                         | **Rejected as primary**         |
| Marketstack                             | Diagnostic              | 100 req/month, 1 y                    | No    | Non-commercial                                                          | **Rejected (quota too small)**  |
| Stooq                                   | Experimental            | Unverified; CSV gated since ~Mar 2026 | No    | Automated access unclear                                                | **Disabled by default**         |
| Google Finance                          | —                       | No public API                         | —     | Scraping prohibited                                                     | **Excluded**                    |
| Yahoo Finance                           | —                       | Unofficial endpoint                   | —     | Terms restrict automated use                                            | **Excluded**                    |
| Investing.com / MarketWatch / Bloomberg | —                       | No free API                           | —     | Scraping prohibited / paid                                              | **Excluded**                    |

"Conditional" means: the adapter may exist, but it is disabled unless the user's actual instruments are
covered and the quota is sufficient. The app must remain fully usable with manual data when a
conditional provider is unavailable.

## 5. Detailed catalogue

### 5.1 ECB — euro reference rates (FX)

| Field            | Value                                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| Coverage         | EUR vs ~30 currencies (USD, GBP, CHF, SEK, NOK, DKK, PLN, CZK, HUF, JPY, …)                          |
| Data             | Daily reference rate, published around 16:00 CET on working days                                     |
| Access           | Public CSV/XML/SDMX; no key                                                                          |
| Update frequency | Once per working day                                                                                 |
| History          | Long (back to 1999 for EUR)                                                                          |
| Limitations      | No weekends/holidays (carry forward is explicit); no crypto; EUR-based only                          |
| Terms            | ECB data is free to reuse with attribution; ECB accepts no liability; check the current legal notice |
| Role             | **Primary FX source**                                                                                |

### 5.2 Frankfurter — central-bank mirror (FX)

| Field            | Value                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coverage         | 219 currencies and 39 other assets from 112 central banks, including ECB                                                                                |
| Data             | Daily reference rates, JSON API; history back to 1948 for some providers                                                                                |
| Access           | `https://api.frankfurter.dev` — no key                                                                                                                  |
| Update frequency | Daily, after each provider publishes                                                                                                                    |
| Limitations      | Mirror/blended data, not an independent market quote; gaps follow the provider; not for commercial redistribution without checking the underlying terms |
| Terms            | Software MIT; data remains subject to each central bank's terms; API provided "as is"                                                                   |
| Role             | **Fallback / convenience for historical ranges and non-ECB currencies**                                                                                 |

### 5.3 OpenFIGI — instrument identifier mapping

| Field       | Value                                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------- |
| Coverage    | Global equities, ETFs, bonds, derivatives identifiers                                                   |
| Data        | FIGI ↔ ISIN/CUSIP/SEDOL/ticker/exchange mapping                                                         |
| Access      | `api.openfigi.com`; free API key optional but raises throughput                                         |
| Limits      | Free, no published daily cap; unauthenticated requests are rate-limited per IP; batch mapping supported |
| Limitations | Mapping only — no prices; some instruments unmapped; occasional ambiguity                               |
| Terms       | Free to use; comply with API terms; do not resell mappings                                              |
| Role        | **Instrument identity resolution** on first add and on import                                           |

### 5.4 SEC EDGAR — US filings and XBRL fundamentals

| Field       | Value                                                                               |
| ----------- | ----------------------------------------------------------------------------------- |
| Coverage    | US-listed registrants (10-K, 10-Q, 8-K, XBRL company facts)                         |
| Data        | Filings metadata, company facts (revenue, EPS, shares outstanding, …)               |
| Access      | `data.sec.gov` JSON APIs; requires a declared `User-Agent` with contact info        |
| Rate limit  | **10 requests/second**                                                              |
| Limitations | US only; XBRL taxonomy mapping is not trivial; filing lag; no prices; no EU issuers |
| Terms       | Public filing data; fair-access policy; must not overload                           |
| Role        | Fundamentals/filings for US instruments; future Investment Radar inputs             |

### 5.5 CoinGecko — Demo plan (crypto)

| Field       | Value                                                                                                    |
| ----------- | -------------------------------------------------------------------------------------------------------- |
| Coverage    | Crypto prices, market caps, metadata                                                                     |
| Free limits | **10,000 calls/month, 100 calls/minute**, 1 year of daily history                                        |
| Access      | Demo API key (`x-cg-demo-api-key`) or keyless public API with lower limits                               |
| Limitations | Attribution required on Demo; only 1 year of daily history; no equities; Demo is not the commercial plan |
| Terms       | Demo plan requires attribution/link to CoinGecko; commercial use requires a paid plan                    |
| Role        | **Crypto price source**, personal use only                                                               |

### 5.6 Twelve Data — Basic plan

| Field       | Value                                                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coverage    | Small free market set (US equities/ETFs, forex, crypto); global exchange coverage is not guaranteed on Basic                                                                |
| Data        | Quotes, EOD time series, FX, crypto, reference data                                                                                                                         |
| Free limits | **8 credits/minute, 800 credits/day**                                                                                                                                       |
| History     | Daily, subject to plan and symbol                                                                                                                                           |
| Limitations | Basic is **not licensed for commercial use**; fundamentals/splits/dividends not included; small daily quota forces batching and caching; some exchanges require a paid plan |
| Terms       | Personal/internal use; attribution per terms                                                                                                                                |
| Role        | **Conditional EOD source** for a small watchlist that is confirmed to be covered; otherwise manual                                                                          |

### 5.7 EODHD — Free plan

| Field       | Value                                                                         |
| ----------- | ----------------------------------------------------------------------------- |
| Coverage    | Global EOD prices, splits and dividends; no fundamentals or intraday on Free  |
| Free limits | **20 API calls/day**, 20 requests/minute, 500 welcome-bonus calls             |
| History     | **1 year** on Free                                                            |
| Card        | Not required                                                                  |
| Limitations | Quota is too small for daily portfolio refresh; no fundamentals; personal use |
| Terms       | Personal use; paid plans for full history and commercial use                  |
| Role        | **Optional one-off backfill / cross-check**, never the sole daily source      |

### 5.8 Alpha Vantage — free tier

| Field       | Value                                                                  |
| ----------- | ---------------------------------------------------------------------- |
| Free limit  | **25 requests/day**                                                    |
| Limitations | Far too small for a portfolio of more than a few symbols; personal use |
| Role        | Optional diagnostic adapter, disabled by default                       |

### 5.9 Finnhub — free tier

| Field       | Value                                                                                  |
| ----------- | -------------------------------------------------------------------------------------- |
| Free limits | 60 calls/minute                                                                        |
| Coverage    | Real-time quotes, basic financials, insider transactions, SEC filings                  |
| Limitations | **Historical candles and standardised financial statements are premium**; personal use |
| Role        | Optional quote fallback for US symbols; not for history                                |

### 5.10 Financial Modeling Prep — Basic

| Field       | Value                                                               |
| ----------- | ------------------------------------------------------------------- |
| Free limit  | **250 calls/day**                                                   |
| Coverage    | End-of-day historical data, profiles, 150+ endpoints; mostly US     |
| Limitations | Basic is testing-oriented; full history and commercial use are paid |
| Role        | Optional fallback for US EOD and profiles, disabled by default      |

### 5.11 Marketstack — Free

| Field       | Value                                                         |
| ----------- | ------------------------------------------------------------- |
| Free limit  | **100 requests/month**, 1 year history                        |
| Limitations | Non-commercial; monthly quota is unusable for regular refresh |
| Role        | Not implemented; documented for completeness                  |

### 5.12 Stooq — historical CSVs (experimental)

| Field       | Value                                                                                                                                                                |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coverage    | Global indices, equities, FX, commodities; daily                                                                                                                     |
| Access      | Historically `stooq.com/q/d/l/?s=...&i=d`; as of ~March 2026 the plain CSV URL reportedly returns a browser-check/`Access denied` page unless a code/key is supplied |
| Limitations | **Unverified availability**; our own fetch attempts returned no data during research; automated-access terms unclear                                                 |
| Role        | **Experimental adapter, disabled by default, behind a feature flag.** Never the only source                                                                          |

### 5.13 Explicitly excluded sources

| Source                                      | Reason                                                                          |
| ------------------------------------------- | ------------------------------------------------------------------------------- |
| Google Finance                              | No public API; scraping violates terms; UI is only a behavioural reference      |
| Yahoo Finance (`query1.finance.yahoo.com`)  | Unofficial, undocumented; ToS restricts automated use; can break without notice |
| Investing.com, MarketWatch, Bloomberg       | Scraping prohibited / no free API                                               |
| Morningstar, Refinitiv, Bloomberg terminals | Paid                                                                            |
| Any "free API" requiring a credit card      | Violates the 0 € / no-card constraint                                           |

If a user wants one of these, it must be a **manual CSV import**, not an automated adapter.

## 6. Manual data (guaranteed path)

Manual data is the product's safety net and is always available:

| Input                              | Stored in                                       | Quality  | Precedence                                                   |
| ---------------------------------- | ----------------------------------------------- | -------- | ------------------------------------------------------------ |
| Unit price for an instrument/date  | `prices` with `source='manual'`                 | `manual` | Overrides automatic data for that date                       |
| Total value for an instrument/date | `manual_valuations.total_value`                 | `manual` | Overrides `quantity × price`                                 |
| FX rate for a pair/date            | `fx_rates` with `source='manual'`               | `manual` | Overrides provider rate for that date                        |
| Portfolio-level value              | `manual_valuations` with `instrument_id = NULL` | `manual` | Used for reconciliation only; not a substitute for positions |

Rules:

- Manual values are never overwritten by a refresh.
- The UI always shows a `manual` badge and the note.
- Deleting a manual value falls back to the next source, never to zero.
- Manual values are included in exports and backups.
- No automatic estimation or interpolation is performed unless the user explicitly records an
  `estimated` value.

## 7. Data quality rules

| Situation                                                  | Stored quality                          | UI behaviour                                         |
| ---------------------------------------------------------- | --------------------------------------- | ---------------------------------------------------- |
| User-entered value                                         | `manual`                                | Blue/grey badge, note shown                          |
| Fresh fetch, parsed and validated                          | `observed`                              | Normal                                               |
| Price on a weekend/holiday                                 | `carried_forward` from last trading day | Show date + "carried forward"                        |
| FX derived via EUR triangulation                           | `derived`                               | Tooltip explains                                     |
| Value older than freshness threshold (e.g. 3 trading days) | `stale`                                 | Amber badge, banner                                  |
| Interpolated (only if user opts in)                        | `estimated`                             | Prominent label; never used for official reporting   |
| Provider failed / no mapping                               | `unavailable`                           | "—" plus reason; excluded from totals with a warning |

Freshness thresholds per asset class:

- equities/ETFs: 1 trading day,
- funds: 1 week (NAV publication is often weekly),
- crypto: 1 hour for quotes, 1 day for EOD,
- FX: 1 business day.

## 8. Scheduling and quota budget

A single user with 20 instruments, daily refresh:

| Provider    | Calls/day estimate         | Free budget                     | Headroom |
| ----------- | -------------------------- | ------------------------------- | -------- |
| ECB         | 1–2                        | fair use                        | high     |
| Frankfurter | 1–2                        | fair use                        | high     |
| Twelve Data | 20 (1 per symbol)          | 800/day                         | medium   |
| EODHD       | 0–5 (manual backfill only) | 20/day                          | low      |
| CoinGecko   | 1–2                        | ~333/day equivalent (10k/month) | high     |
| SEC EDGAR   | < 100                      | 10 req/s                        | high     |
| OpenFIGI    | < 20 (only on add)         | fair use                        | high     |

Rules:

- Refresh quotes once daily after market close; never poll intraday.
- Backfill history once per instrument, then incremental.
- Cache aggressively: a price row for a past date is immutable and never refetched unless the user
  requests a correction.
- If the quota is exhausted, skip the refresh and mark `stale`; never retry-storm.
- The daily job is bounded and resumable; it must finish within the Worker CPU limit or continue on the
  next scheduled run.

## 9. Instrument onboarding flow

```
user enters ISIN / ticker / name
  → OpenFIGI lookup (batched)
  → candidate list with exchange, currency, type, FIGI
  → user confirms
  → insert instrument + identifiers
  → choose price provider based on kind/market, or "manual only"
  → optional bounded EOD backfill
  → mark price quality per date
```

If no provider covers the instrument, the UI switches to **manual mode** without friction:

- manual unit price, or
- manual total value, or
- both (unit price used for per-share metrics, total value used for portfolio totals).

## 10. Legal and attribution checklist

- ECB: attribute "Source: European Central Bank".
- Frankfurter: attribute the underlying central bank; do not present blended rates as official.
- CoinGecko Demo: display "Data provided by CoinGecko" with a link.
- Twelve Data: comply with the personal-use licence; do not redistribute data.
- EODHD: personal use only on Free; do not redistribute.
- SEC EDGAR: declare contact in `User-Agent`; respect 10 req/s.
- OpenFIGI: comply with API terms; do not resell mappings.
- Keep an in-app "Data sources" page listing every enabled source, its terms link, and its last
  successful refresh.

## 11. Decisions still open

1. **Crypto in v1?** Recommended: not in v1; add CoinGecko in Phase 3 if needed.
2. **Twelve Data coverage check:** confirm the actual exchanges/symbols held before enabling it; if the
   free plan does not cover them, the provider is not used.
3. **EODHD as backfill:** acceptable only for one-off historical fills within the 20 calls/day and
   1-year limits.
4. **Daily refresh time:** recommended 06:15 UTC (after European and US closes in most seasons);
   revisit per exchange calendar.
