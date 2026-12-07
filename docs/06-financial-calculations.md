# 06 — Financial Calculation Specification

This document is normative. Tests must encode these rules exactly. Any change requires a versioned
note in [11-decisions-and-questions.md](./11-decisions-and-questions.md).

## 0. Progressive implementation and gating

FIFO, TWR, XIRR and multi-currency are all required, but they are delivered in verifiable tiers. A
higher tier is not exposed until its inputs are complete and its tests pass.

| Tier | Delivered                                                                                           | Gate                                                                                                                  |
| ---- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| 1    | Multi-currency cash, FIFO lots, realized/unrealized gains, valuation from manual or observed prices | Golden FIFO + FX fixtures pass; sells cannot exceed holdings                                                          |
| 2    | Daily portfolio value series, external-flow classification, TWR                                     | Every day in the requested window is valued (`observed`, `manual` or `carried_forward`); `unavailable` days block TWR |
| 3    | XIRR                                                                                                | At least one negative and one positive flow; solver diagnostics implemented; matches oracle                           |
| 4    | Corporate actions beyond splits, volatility, benchmark comparison                                   | Required data exists; otherwise feature hidden                                                                        |

The UI must not show a metric whose tier is not yet enabled. A missing prerequisite is reported as
`not_available` with the reason, never as `0`.

## 1. Numeric foundation

- Library: `decimal.js` with `precision: 80`, `rounding: Decimal.ROUND_HALF_EVEN`,
  `toExpPos: 100`, `toExpNeg: -100`. Internal precision is wider than any accepted input (28
  significant digits) so products and sums do not lose digits before persistence.
- All accepted inputs use canonical decimal strings. No `parseFloat`, no `Number()` on monetary
  values, no unary `+`.
- User input is rejected before calculation when it exceeds the field scale (quantity 12, price 10,
  money 8, FX 12 decimal places) or 28 significant digits. Accepted input is never silently rounded.
- Intermediate results are **never rounded**. Rounding happens only:
  1. when persisting a computed value to a column with a declared scale (half-even),
  2. when rendering to the user (half-up, currency-specific minor units).
- Division must specify a scale where the result is stored (e.g. unit cost 10 dp, FX 12 dp).
- Comparison uses `Decimal#cmp`, never `===`.

## 2. Transaction semantics

| Type                  | Quantity | Gross amount | Cash effect                                                           |
| --------------------- | -------- | ------------ | --------------------------------------------------------------------- |
| BUY                   | +q       | q × price    | −(gross + fees + taxes)                                               |
| SELL                  | −q       | q × price    | +(gross − fees − taxes)                                               |
| DIVIDEND              | 0        | dividend     | +gross                                                                |
| INTEREST / COUPON     | 0        | amount       | +gross                                                                |
| FEE                   | 0        | 0            | −fees (or −gross)                                                     |
| TAX / WITHHOLDING_TAX | 0        | 0            | −taxes                                                                |
| DEPOSIT               | 0        | amount       | +gross                                                                |
| WITHDRAWAL            | 0        | amount       | −gross                                                                |
| FX_CONVERSION         | 0        | 0            | −source amount, +target amount (two ledger rows or one row with both) |
| SPLIT / REVERSE_SPLIT | ratio    | 0            | 0                                                                     |
| TRANSFER_IN           | +q       | cost basis   | 0 (or cash if in-kind + cash)                                         |
| TRANSFER_OUT          | −q       | cost basis   | 0                                                                     |
| RETURN_OF_CAPITAL     | 0        | amount       | +gross, reduces cost basis                                            |
| CORRECTION            | —        | —            | linked reversal + replacement                                         |

`gross_amount`, `fees`, `taxes` are non-negative magnitudes. `cash_effect` is signed and is the
authoritative cash movement. A domain validator asserts consistency per type before insert. Cash
effects are derived from the **rounded gross, commission and tax components that are persisted**, so
`gross ± fees/taxes = cash_effect` holds exactly at the storage scale (money 8 dp).

An `ADJUSTMENT` is a **technical correction**, not a new economic trade. A negative quantity reduces
the corrected acquisition's own remaining lot at its original FIFO unit cost and recognizes no
realized result. A positive quantity correcting a sale restores the units that sale consumed and
reverses the recognized result proportionally; it does not create a new lot at the correction price,
and cumulative reversals cannot exceed the quantity originally sold. The original row and its links
remain visible. Genuine economic changes are recorded as new trades, not as corrections.

Only a **negative quantity delta on a `BUY`** and a **positive quantity delta on a `SELL`** are
supported quantity corrections. Positive `BUY` deltas, negative `SELL` deltas, and quantity deltas on
`DIVIDEND`, `DEPOSIT`, `WITHDRAWAL`, `FEE`, `TAX` or `FX_CONVERSION` are rejected; those types accept
cash-only corrections. Corrections use the dedicated endpoint and one shared validation path, so the
original must exist in the same portfolio, must not be an `ADJUSTMENT`, and the correction cannot
predate the original. A sale reversal is rejected when a later disposal exists on the same account and
asset, because restoring earlier units would change the FIFO attribution of that later disposal. A new
compensating trade is then required; Phase 1 does not rebuild history.

A correction with a quantity is a **mechanical reversal**, so its cash effect is not free-form. For a
buy reduction the correction refunds `gross + fees`; for a sale reversal it pays back
`gross − fees`. A supplied `cashEffect` that contradicts the quantity, price and gross is rejected
with `INVALID_CORRECTION`, and an omitted value is derived. Cash-only corrections have no quantity to
derive from, so they keep a deliberate manual signed delta. The transaction row, its version guard and
its audit event are inserted in one D1 batch: a failed audit write rolls the financial row back, so
there is never a ledger entry without its audit record. A transaction that supplies an `external_ref` is
idempotent per portfolio: an identical retry returns the stored row, while a conflicting payload under
the same reference is rejected.

## 3. FIFO lot engine

### 3.1 Acquisition

For a BUY of quantity `q` at unit price `p`, currency `c`, fees `f`, taxes `t`:

```
total_cost   = q × p + f + t          (in c)
unit_cost    = total_cost / q          (scale 10, half-even on persist)
base_cost    = total_cost × fx(c→base at trade_date)
base_unit    = base_cost / q
```

A lot records `quantity_original`, `quantity_remaining`, `unit_cost`, `cost_currency`,
`fx_rate_to_base`, `base_unit_cost`, `acquired_date`, `open_tx_id`.

### 3.2 Disposal (FIFO)

For a SELL of quantity `q_s` with net proceeds:

```
gross_proceeds = q_s × p
net_proceeds   = gross_proceeds − fees − taxes
```

Consume open lots ordered by `(acquired_date ASC, open_tx_id ASC)`:

```
for each lot with remaining > 0:
  take = min(lot.remaining, q_left)
  cost_alloc   = take × lot.unit_cost
  base_cost    = take × lot.base_unit_cost
  proceeds_alloc = net_proceeds × (take / q_s)
  base_proceeds  = proceeds_alloc × fx(sell currency→base at sell_date)
  realized       = proceeds_alloc − cost_alloc
  base_realized  = base_proceeds − base_cost
  lot.remaining -= take
  q_left        -= take
```

Rules:

- `take` values must sum **exactly** to `q_s`; the last allocation absorbs any residual so the sum is
  exact (largest-remainder style).
- `proceeds_alloc` sums exactly to `net_proceeds`.
- If `q_left > 0` after all lots, the sell is rejected with `INSUFFICIENT_LOTS`. Short positions are
  out of scope for v1 (`allow_short = false`); adding them later requires an explicit ADR, a negative-lot
  P&L model and new tests.
- Cost basis is never averaged across lots for tax purposes. FIFO is mandatory; average cost may be
  shown as a display-only metric and must be labelled.

### 3.3 Fees and partial fills

- Buy fees increase cost basis.
- Sell fees and taxes reduce proceeds.
- Multiple fills on the same day are separate transactions and therefore separate lots (this matches
  FIFO by trade date and keeps the ledger faithful).

### 3.4 FX treatment

Two figures are computed per request (neither is persisted in v1):

1. **Local-currency realized gain**: `proceeds_local − cost_local`. This is what a local tax report
   would use.
2. **Base-currency total gain**: `proceeds_local × fx_sell − cost_local × fx_acquire`. This includes
   the currency effect.

The dashboard reports the base-currency figure by default and offers a decomposition:

```
price_effect = (proceeds_local − cost_local) × fx_acquire
fx_effect    = proceeds_local × (fx_sell − fx_acquire)
total        = price_effect + fx_effect
```

The identity is exact by construction and must be unit-tested.

## 4. Corporate actions

Splits are required for correct long-term FIFO. Mergers, spinoffs and return-of-capital are specified
for completeness but are **not v1 features**; until they are implemented the UI does not offer them
and the engine rejects unknown corporate actions rather than guessing.

### 4.1 Splits

A 2:1 split with ratio `2`:

```
quantity_new   = quantity_old × 2
unit_cost_new  = unit_cost_old / 2
total_cost     = unchanged
```

Fractional result: round quantity down to the instrument's trading precision; the residual is settled
as cash-in-lieu (`corporate_action.cash_amount`) and recorded as a sale with proceeds = cash.

### 4.2 Reverse splits

Same formula with ratio < 1.

### 4.3 Mergers / spinoffs

- Merger: quantity converts by `ratio_to / ratio_from`; total cost basis carries over; cash boot is
  treated as a partial disposal with realized gain.
- Spinoff: allocate a share of the original cost basis to the new instrument (pro rata by fair value
  on the effective date if provided, otherwise user-specified). If fair value is unknown, mark the
  allocation `estimated` and warn.
- Return of capital: reduces cost basis, never below zero. Excess becomes realized capital gain.

### 4.4 Ordering

Corporate actions are applied **before** transactions on the same date, in this order:
split → merger/spinoff → trades → dividends → fees. The engine sorts by
`(effective_date, priority, id)` and this ordering is tested.

## 5. Cash

Cash is derived per `(account, currency)`:

```
balance = Σ cash_effect of all transactions in that account/currency up to date d
```

- No separate mutable balance table is authoritative in v1; cash is derived from the ledger on every
  read. If a cache is ever added, it must be deletable and rebuildable.
- FX conversions move value between two currency buckets; the total base value changes only by fees.
- Negative cash is allowed but flagged (`cash_negative` warning), because brokers may lend.

## 6. Valuation

For portfolio `P`, date `d`, base currency `B`:

```
securities_value = Σ_i  qty_i(d) × price_i(d) × fx(price_ccy_i → B, d)
cash_value       = Σ_a   cash_a(d) × fx(account_ccy_a → B, d)
total_value      = securities_value + cash_value
```

Price selection per instrument, in order:

1. exact-date manual **total value** (`manual_valuations.total_value`) — overrides unit-price math,
2. exact-date manual **unit price** (`prices.source='manual'`), `quality='manual'`,
3. exact-date observed `prices` row from the configured provider priority, `quality='observed'`,
4. previous trading day's price, `quality='carried_forward'`,
5. else `market_value = null`, position excluded from totals, `quality='unavailable'`, warning
   emitted.

Manual values are authoritative for the date they cover and are never overwritten by a refresh. A
manual value must not be silently replaced by a later automatic value for the same date.

Never use a future price. Never interpolate across a corporate action without adjusting quantity.

## 7. Time-weighted return (TWR)

### 7.1 Definition

Daily sub-period return, assuming external flows occur at the **end of the day**:

```
r_d = (V_d − F_d) / V_{d−1} − 1
```

where:

- `V_d` = total portfolio value at close of day `d`,
- `F_d` = net external flow during day `d` (deposits − withdrawals, including transfers in/out of
  cash or securities valued at `d`),
- `V_{d−1}` = total value at close of previous day.

Cumulative:

```
TWR = Π (1 + r_d) − 1
```

### 7.2 What counts as an external flow

| Event                              | External?                          |
| ---------------------------------- | ---------------------------------- |
| Deposit / withdrawal of cash       | yes                                |
| Transfer in/out of securities      | yes (valued at market on the date) |
| Buy / sell                         | no                                 |
| Dividend / interest / coupon       | no                                 |
| Fee / tax                          | no                                 |
| FX conversion between own accounts | no                                 |
| Corporate action                   | no                                 |

### 7.3 Missing valuations

If a daily valuation is missing (e.g. no price), do **not** silently skip the day:

1. Recompute the day with carried-forward prices (`observed`/`carried_forward`), and flag it.
2. If the day still cannot be valued, v1 does **not** produce a TWR number. Return
   `TWR not available` with `missingDates[]` and the reason.

A later tier may offer Modified Dietz for a gap, explicitly labelled `estimated`:

```
r = (V_end − V_start − F) / (V_start + Σ w_i F_i)
w_i = (days remaining in period) / (total days)
```

Modified Dietz is never used silently and is never presented as exact.

### 7.4 First day

`V_0` is the value at the start of the first day with a complete valuation. The initial deposit is
**not** a return. If the portfolio starts at zero, the first sub-period begins after the first
funding.

### 7.5 Annualisation

Only annualise when the window ≥ 1 year:

```
annualised = (1 + TWR)^(365 / days) − 1
```

Show cumulative for shorter windows; label annualised explicitly.

## 8. Money-weighted return (XIRR)

### 8.1 Cash flow convention

Build flows from the investor's perspective:

- deposit / transfer in: negative,
- withdrawal / transfer out: positive,
- final portfolio value at `asOf`: positive.

Dividends, fees, trades are internal and excluded.

### 8.2 Equation

```
NPV(r) = Σ_i CF_i / (1 + r)^(t_i) = 0
t_i = (date_i − date_0) / 365
```

Using actual/365 (documented; not 30/360).

### 8.3 Solver

1. Newton–Raphson with analytic derivative:
   `NPV'(r) = Σ −t_i × CF_i × (1+r)^(−t_i−1)`.
2. Initial guess: 10 %.
3. Max 100 iterations, tolerance 1e-10.
4. If it diverges or leaves `(-0.9999, 1000)`, fall back to bisection on a bracketed interval found
   by scanning `-0.9999 … 10` for a sign change.
5. If no sign change exists, return `{ ok: false, reason: 'NO_SOLUTION' }`.
6. If multiple sign changes exist, return the root closest to the initial guess **and** a
   `MULTIPLE_ROOTS` warning with the other candidates. Never present a single number without the
   warning.

### 8.4 Required flows

- At least one negative and one positive flow.
- Span ≥ 1 day.
- All flows in base currency, using the FX rate of their date.

### 8.5 Output

```ts
type XirrResult =
  | {
      ok: true;
      rate: string;
      iterations: number;
      method: 'newton' | 'bisection';
      warnings: string[];
    }
  | {
      ok: false;
      reason: 'NO_SOLUTION' | 'INSUFFICIENT_FLOWS' | 'DID_NOT_CONVERGE';
      detail?: string;
    };
```

The UI shows "not meaningful" rather than a fabricated number when `ok: false`.

## 9. Other metrics

### 9.1 Unrealized gain

```
unrealized_local = qty × price − Σ remaining lot cost_local
unrealized_base  = qty × price × fx_d − Σ remaining lot base_cost
```

### 9.2 Realized gain

Sum of in-memory `LotConsumption.realizedGain` (local) and `baseRealizedGain` (base) per period.

### 9.3 Total return

```
total_return_base = (V_end − V_start − net_external_flows) / V_start
```

This is a simple return, not TWR; label it clearly and do not confuse the two.

### 9.4 Max drawdown

On the daily total-value series adjusted for external flows (use the TWR index, not raw value):

```
index_d = Π_{k≤d} (1 + r_k)
drawdown_d = index_d / max(index_{≤d}) − 1
max_drawdown = min(drawdown_d)
```

### 9.5 Volatility (optional)

Sample standard deviation of daily `r_d`, annualised by `× √252`. Only shown when ≥ 30 observations;
otherwise "insufficient data".

### 9.6 Allocation

By instrument, asset class, sector, country, currency. Weights use base-currency market value.
Unavailable prices are excluded and the excluded amount is disclosed.

## 10. Worked FIFO example (must be a test fixture)

Transactions:

| #   | Date       | Type | Qty | Price  | Fee  | Currency |
| --- | ---------- | ---- | --- | ------ | ---- | -------- |
| 1   | 2026-01-10 | BUY  | 10  | 100.00 | 5.00 | EUR      |
| 2   | 2026-02-10 | BUY  | 5   | 120.00 | 5.00 | EUR      |
| 3   | 2026-03-10 | SELL | 12  | 130.00 | 6.00 | EUR      |

Lot 1 unit cost = (1000 + 5) / 10 = **100.50**
Lot 2 unit cost = (600 + 5) / 5 = **121.00**

Sale net proceeds = 12 × 130 − 6 = **1554.00**

FIFO consumption:

- 10 from lot 1: cost 1005.00, proceeds 1554 × 10/12 = 1295.00, realized **+290.00**
- 2 from lot 2: cost 242.00, proceeds 1554 × 2/12 = 259.00, realized **+17.00**

Total realized = **+307.00**. Remaining lot 2: 3 units at 121.00 = 363.00.

If base currency ≠ EUR, multiply each leg by its date's FX rate, as in §3.4.

## 11. Precision and rounding checklist

- [ ] No `number` arithmetic on amounts, quantities, prices, rates.
- [ ] No `toFixed` on `number`.
- [ ] Rounding only at persistence and display.
- [ ] Allocations sum exactly (largest remainder).
- [ ] Percentages computed from exact ratios, rounded at display (2 dp).
- [ ] Negative zero normalised to zero.
- [ ] Currency mismatch throws, never coerces.
- [ ] Dates are date-only strings; no timezone conversion.
- [ ] Fiscal-year boundaries use the portfolio's configured start.

## 12. Known limitations (documented in the UI)

- TWR assumes end-of-day external flows; intraday flows are approximated.
- XIRR can be undefined or non-unique; the app reports this.
- Historical FX on non-business days is carried forward.
- Short positions and options are out of scope for v1.
- Tax lots are FIFO only; jurisdiction-specific rules (e.g. average cost, specific identification) are
  not implemented.
- TWR and XIRR are only shown when their prerequisites are complete; a partial history produces
  `not_available`, not a fabricated return.
- Manual values are user assertions, not market observations; they are always labelled.
