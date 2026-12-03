# 13 — Authentication Decision (replaces Cloudflare Access)

> **Phase 0 as-built (2026-12-03):** this design is implemented. TOTP uses `otpauth@9.6.0` (one
> runtime dependency, Workers-compatible). Provisioning uses `npm run auth:generate` instead of manual
> `openssl` conversion. The table and flow below are current; the concrete schema is in
> [14-phase-0.md](./14-phase-0.md).

## 1. The finding that changes the design

Cloudflare Access **works on a `*.workers.dev` URL without a custom domain**: Access can be attached to
the Worker itself (`destinations[].type = "worker"`), and the documentation states that a Worker-level
policy protects every domain associated with the Worker, including its `workers.dev` hostname and
preview URLs. So the original concern about needing a custom domain is resolved.

The blocking issue is different: **Cloudflare Zero Trust Free requires payment details at activation**,
even though the plan costs 0 € and is capped at 50 users. Cloudflare's Zero Trust sign-up page states
that a credit card is required for the user-limited Free Plan, and the setup guide says the payment
step is still needed even though the account will not be charged. Some accounts may have the
requirement waived, but a zero-cost design cannot depend on that exception.

Given the hard constraint **"no credit card"**, **Cloudflare Access is rejected for v1**.

> If a card on file is ever acceptable, Access becomes the lowest-effort and strongest option: attach a
> Worker-scoped Access application, choose email OTP, and verify the `Cf-Access-Jwt-Assertion` header
> in the Worker. Keep this as a documented alternative, not the default.

## 2. Decision: self-hosted single-user TOTP + signed session cookie

- **No external service, no account, no card, 0 €.**
- One shared secret (TOTP) and one signing key, both stored as Worker secrets.
- Sessions are stateless HMAC-signed cookies; the database only stores a `session_version` for
  revocation.
- TOTP is implemented with `otpauth@9.6.0`; HMAC session signing uses Web Crypto. No Node built-ins
  and no `nodejs_compat` are required.

This is appropriate for a private, single-user app. It is **not** a general-purpose identity system and
must not be opened to public signup. Multiuser access (Phase 6) requires per-user TOTP secrets or a
different identity provider; the current design intentionally has one owner secret.

## 3. Registration and secret provisioning

There is no signup flow. The owner provisions credentials once:

```bash
# Prints AUTH_TOTP_SECRET, a 32-byte AUTH_SESSION_KEY, AUTH_USER_EMAIL and the otpauth URI.
npm run auth:generate

# Store the values as Worker secrets (production).
npx wrangler secret put AUTH_TOTP_SECRET
npx wrangler secret put AUTH_SESSION_KEY
npx wrangler secret put AUTH_USER_EMAIL
# Optional: npx wrangler secret put AUTH_USER_NAME
```

For local development, paste the generated values into `.dev.vars` (git-ignored). The `otpauth://`
URI is generated **locally**, scanned into an authenticator app, and never committed. Losing the
secret means generating a new one and re-enrolling; data is unaffected.

Backup codes (10 single-use codes, 16 characters from a 32-symbol alphabet) are generated once, shown
once, and stored as SHA-256 hashes in D1. Consumption uses a conditional update so a code cannot be
used twice.

On the first successful TOTP login, if no `users` row exists, the Worker creates the owner from
`AUTH_USER_EMAIL` with `session_version = 1`, `base_currency = 'EUR'`, `locale = 'en-IE'` and
`timezone = 'Europe/Dublin'`. There is no other bootstrap path. If a user row exists with a different
email, login fails with a configuration error. Re-running the app never creates a second user.

## 4. Login flow

```
GET  /login                  → static login page (no data)
POST /api/auth/login         → { code } or { backupCode }
POST /api/auth/logout        → clears cookie
GET  /api/auth/session       → { authenticated: true, email } or 401
```

`POST /api/auth/login`:

1. Check `Origin` matches the deployment origin and `X-Requested-With: fetch` (CSRF).
2. Rate limit by HMAC-SHA256 of `CF-Connecting-IP`: 5 failures / 15 minutes, 10 failures / 1 hour,
   plus a global cap of 30 failures / 1 hour. Limits are fixed windows, not an exponential lockout.
3. Verify the code:
   - TOTP: `otpauth`, HMAC-SHA1, 30 s step, accept `t-1`, `t`, `t+1`, constant-time comparison.
   - Backup code: normalize, SHA-256 lookup, consume with `UPDATE ... WHERE used_at IS NULL`.
4. On success, issue a session cookie and record `last_login_at`.

### 4.1 TOTP implementation details

- Decode the base32 secret to bytes once per isolate (cache by secret version).
- `counter = floor(unixSeconds / 30)`.
- HMAC-SHA1 over the 8-byte big-endian counter.
- Dynamic truncation: offset = last nibble; take 4 bytes; mask the high bit; `% 10^6`; zero-pad to
  6 digits.
- Accept `counter - 1`, `counter`, `counter + 1` to tolerate clock skew.
- Compare the expected and supplied codes with a constant-time byte comparison, after parsing both as
  fixed-width strings.
- Do **not** store used codes: TOTP is time-based, and a code is naturally valid for its window.
  Replay protection is provided by the rate limit and the short window; a code cannot be reused after
  the window closes.
- If the Worker clock is wrong, every login fails. Cloudflare's clock is NTP-synchronised; no action
  needed.

## 5. Session cookie

```
__Host-pcc_session = v1.<base64url(payload)>.<base64url(HMAC-SHA256(payload))>
payload = { sub: "<user id>", iat, exp, sv: <session_version> }
```

Cookie attributes:

- `HttpOnly` — not readable by JavaScript.
- `Secure` — HTTPS only (`workers.dev` is HTTPS).
- `SameSite=Lax` — allows top-level navigation, blocks cross-site POSTs.
- `Path=/` — required by the `__Host-` prefix.
- No `Domain` attribute — required by `__Host-`.
- `Max-Age=2592000` (30 days) by default; configurable.

Verification on every request:

1. Parse and check the format.
2. Recompute HMAC with `AUTH_SESSION_KEY`, constant-time compare.
3. Check `exp`.
4. Load `users.session_version` from D1 and compare `sv`. Phase 0 does not cache this lookup; one
   small indexed read per authenticated request is acceptable for a single user.
5. Reject with 401 and clear the cookie on any failure.

Revocation: increment `session_version` (logs out every device). Logout clears the cookie; it does not
need to touch the DB unless "log out everywhere" is requested.

## 6. What is protected

| Route                 | Protected                                                             | Rationale                                                                            |
| --------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `/api/*`              | **Yes** (except `/api/auth/login`, `/api/auth/logout`, `/api/health`) | All data lives here                                                                  |
| `/` and client routes | No (shell only)                                                       | The SPA bundle contains no data; the app calls `/api/auth/session` and renders login |
| `/assets/*`           | No                                                                    | Static JS/CSS; no secrets                                                            |
| `/api/health`         | No (minimal)                                                          | Liveness only; no sensitive detail                                                   |

This is the simplest secure configuration and keeps Worker invocations low. If full-page privacy is
desired, set `run_worker_first: true` and require the session for every path except `/login` and
`/assets/*`; this costs one Worker invocation per asset request, still far below the free limit for a
single user.

The SPA must never embed data in the bundle. All numbers come from authenticated API calls.

## 7. CSRF and abuse protection

- `SameSite=Lax` blocks most cross-site requests.
- Mutating endpoints require `X-Requested-With: fetch` and a matching `Origin`.
- `POST /api/auth/login` is rate-limited and origin-checked.
- Responses use `Cache-Control: no-store` for authenticated data.
- Security headers: `Content-Security-Policy` (no inline script except the Vite bundle),
  `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`.
- Optional: a per-IP ban after repeated failures, stored in `auth_attempts`.

## 8. Compared alternatives

| Option                    | Cost | Card         | Complexity  | Verdict                                                             |
| ------------------------- | ---- | ------------ | ----------- | ------------------------------------------------------------------- |
| Cloudflare Access         | 0 €  | **Required** | Very low    | Rejected by the no-card constraint; keep as fallback                |
| Self-hosted TOTP + cookie | 0 €  | No           | Low–medium  | **Recommended for v1**                                              |
| GitHub OAuth app          | 0 €  | No           | Medium      | Viable; adds an external dependency and account requirement         |
| Passkeys / WebAuthn       | 0 €  | No           | Medium–high | Best security; consider for Phase 6 (verify RP ID on `workers.dev`) |
| HTTP Basic auth           | 0 €  | No           | Very low    | Simplest, but no logout/session UX and credentials on every request |

## 9. Risks and mitigations

| Risk                      | Mitigation                                                        |
| ------------------------- | ----------------------------------------------------------------- |
| TOTP secret leaked        | Stored only as a Worker secret; rotate by re-enrolling            |
| Session key leaked        | Rotate `AUTH_SESSION_KEY` (invalidates all sessions)              |
| Brute force               | Rate limit + lockout + 6-digit code with ±1 step                  |
| Phishing                  | TOTP is phishable; passkeys later if this matters                 |
| Lost authenticator        | Backup codes; otherwise rotate the secret                         |
| Cookie theft              | `HttpOnly`, `Secure`, `SameSite=Lax`, short-ish lifetime          |
| Open redirect after login | Only allow same-origin relative `returnTo`                        |
| Timing attacks            | Constant-time comparisons for HMAC and TOTP                       |
| Session fixation          | New random payload per login; no server-side session ID to fixate |

## 10. What must be tested

- Valid TOTP accepted; adjacent steps accepted; far steps rejected.
- Replay of an old code outside the window rejected.
- Backup code works once and only once.
- Tampered cookie rejected (payload and signature).
- Expired cookie rejected.
- `session_version` bump invalidates existing cookies.
- Rate limit triggers after N failures and resets after the window.
- Login endpoint rejects a foreign `Origin`.
- Protected API returns 401 without a cookie; 200 with a valid one.
- Security headers present.
