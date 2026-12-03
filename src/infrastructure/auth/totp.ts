import * as OTPAuth from 'otpauth';

const TOTP_DIGITS = 6;
const TOTP_PERIOD_SECONDS = 30;
const TOTP_WINDOW = 1;

const totpCache = new Map<string, OTPAuth.TOTP>();

function normalizeSecret(secret: string): string {
  return secret.replaceAll(/\s+/gu, '').toUpperCase();
}

function getTotp(secret: string): OTPAuth.TOTP {
  const normalized = normalizeSecret(secret);
  const cached = totpCache.get(normalized);
  if (cached) {
    return cached;
  }

  const totp = new OTPAuth.TOTP({
    algorithm: 'SHA1',
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_SECONDS,
    secret: OTPAuth.Secret.fromBase32(normalized),
  });
  totpCache.set(normalized, totp);
  return totp;
}

/**
 * Verifies a 6-digit TOTP code with a +/- 1 step window. `otpauth` performs a
 * constant-time comparison of the generated and supplied codes.
 */
export function verifyTotp(
  secret: string,
  token: string,
  nowMs = Date.now(),
  window = TOTP_WINDOW,
): boolean {
  const normalizedToken = token.replaceAll(/\s+/gu, '');
  if (!/^\d{6}$/u.test(normalizedToken)) {
    return false;
  }

  try {
    const totp = getTotp(secret);
    return (
      totp.validate({
        token: normalizedToken,
        timestamp: nowMs,
        window,
      }) !== null
    );
  } catch {
    return false;
  }
}

/**
 * Generates a code for the given timestamp. Used by tests and provisioning
 * scripts; the production login path only verifies codes.
 */
export function generateTotp(secret: string, nowMs = Date.now()): string {
  return getTotp(secret).generate({ timestamp: nowMs });
}
