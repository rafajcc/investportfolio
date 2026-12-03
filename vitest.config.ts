import path from 'node:path';
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

const TEST_TOTP_SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
const TEST_SESSION_KEY = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY';

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations(
        path.join(import.meta.dirname, 'src/infrastructure/db/migrations'),
      );

      return {
        wrangler: { configPath: './wrangler.jsonc' },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            APP_ENV: 'test',
            APP_VERSION: '0.1.0-test',
            BASE_CURRENCY: 'EUR',
            AUTH_TOTP_SECRET: TEST_TOTP_SECRET,
            AUTH_SESSION_KEY: TEST_SESSION_KEY,
            AUTH_USER_EMAIL: 'owner@example.com',
            AUTH_USER_NAME: 'Test Owner',
            AUTH_SESSION_TTL_SECONDS: '2592000',
          },
        },
      };
    }),
  ],
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['./tests/setup.ts'],
    testTimeout: 20_000,
    hookTimeout: 20_000,
  },
});
