#!/usr/bin/env node
/**
 * Generates the secrets and otpauth URI for the single-owner login.
 *
 * Output is intentionally stdout-only: never commit the generated values.
 * Copy them to `.dev.vars` for local development, or feed them to
 * `wrangler secret put` for production.
 */
import { randomBytes } from 'node:crypto';
import * as OTPAuth from 'otpauth';

const email = (process.argv[2] ?? 'owner@example.com').trim().toLowerCase();
const issuer = 'Portfolio Control Center';

const totpSecret = new OTPAuth.Secret({ size: 20 });
const sessionKey = randomBytes(32).toString('base64');

const totp = new OTPAuth.TOTP({
  issuer,
  label: email,
  algorithm: 'SHA1',
  digits: 6,
  period: 30,
  secret: totpSecret,
});

const uri = totp.toString();

console.log('# Generated locally. Store these values as secrets; do not commit them.');
console.log(`AUTH_TOTP_SECRET=${totpSecret.base32}`);
console.log(`AUTH_SESSION_KEY=${sessionKey}`);
console.log(`AUTH_USER_EMAIL=${email}`);
console.log(`AUTH_USER_NAME=${email.split('@')[0]}`);
console.log(`AUTH_SESSION_TTL_SECONDS=2592000`);
console.log('');
console.log('# Add this URI to your authenticator app:');
console.log(uri);
