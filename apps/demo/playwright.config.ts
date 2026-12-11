import { defineConfig } from '@playwright/test';
import { E2E_AUDIT_LOG } from './e2e/paths';

// Spend runs sign with the real dev wallet; default runs use a throwaway key and send nothing.
const spend = process.env.SODAX_DEV_WALLET_SPEND === '1';
const signerUrl = `http://127.0.0.1:${process.env.SODAX_DEV_WALLET_PORT ?? '9010'}`;

export default defineConfig({
  testDir: './e2e',
  testIgnore: spend ? [] : ['**/*.spend.spec.ts'],
  globalSetup: spend ? undefined : './e2e/globalSetup.ts',
  timeout: 180_000,
  expect: { timeout: 30_000 },
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3000',
    channel: process.env.PLAYWRIGHT_CHANNEL ?? 'chrome',
    // Traces are zipped, so the post-run key scan could not read them; spend runs leave only plain-text output.
    trace: spend ? 'off' : 'retain-on-failure',
  },
  webServer: [
    {
      command: spend ? 'pnpm dev-wallet' : 'pnpm dev-wallet --ephemeral',
      env: spend ? {} : { SODAX_DEV_WALLET_AUDIT_LOG: E2E_AUDIT_LOG },
      url: `${signerUrl}/health`,
      reuseExistingServer: true,
      stdout: 'pipe',
    },
    {
      command: 'pnpm dev',
      url: 'http://localhost:3000',
      env: { VITE_SODAX_DEV_WALLET: '1', VITE_SODAX_DEV_WALLET_URL: signerUrl, BROWSER: 'none' },
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
});
