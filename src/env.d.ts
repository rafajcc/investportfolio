/**
 * Runtime bindings and configuration.
 *
 * Secrets are provisioned with `wrangler secret put` in production and through
 * `.dev.vars` locally. They must never be committed or bundled into the client.
 */
interface Env {
  DB: D1Database;
  ASSETS: Fetcher;

  APP_ENV: string;
  APP_VERSION: string;
  BASE_CURRENCY: string;

  AUTH_TOTP_SECRET: string;
  AUTH_SESSION_KEY: string;
  AUTH_USER_EMAIL: string;
  AUTH_USER_NAME?: string;
  AUTH_SESSION_TTL_SECONDS?: string;
  AUTH_IP_HASH_KEY?: string;
}
