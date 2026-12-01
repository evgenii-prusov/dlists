import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

/**
 * Some sandboxes (Claude Code's cloud containers, CI images that pre-bake
 * browsers) ship a Chromium whose build number does not match the one this
 * Playwright version downloads, so the default lookup fails with "Executable
 * doesn't exist". Point this at the binary and it is used instead. Unset —
 * the normal case — Playwright resolves the browser itself.
 */
const browserPath = process.env.PLAYWRIGHT_BROWSER_PATH;

// Keep in sync with vite.config.ts and the Makefile.
const FRONTEND_PORT = 5180;
const BACKEND_PORT = 8020;

// The e2e database (and the session files the backend keeps next to it) live
// outside the repo. Each run adds a uniquely named user, so it can be reused.
const e2eDataDir = join(tmpdir(), 'dlists-e2e');
mkdirSync(e2eDataDir, { recursive: true });

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${FRONTEND_PORT}`,
    locale: 'en-US',
    trace: 'on-first-retry',
    ...(browserPath ? { launchOptions: { executablePath: browserPath } } : {}),
  },
  /**
   * The specs need a migrated database, the dev invite code and both servers.
   * Starting them here means `npx playwright test` is the whole procedure.
   * `make e2e-backend` migrates the database, sets the invite code and lifts
   * the login rate limit; DLISTS_DB_PATH below passes through to it.
   */
  webServer: [
    {
      // The port comes from the Makefile's DEV_BACKEND_PORT.
      command: 'make e2e-backend',
      cwd: '..',
      env: {
        DLISTS_DB_PATH: join(e2eDataDir, 'dlists.sqlite'),
      },
      // Public endpoint: 200 without a session, unlike the rest of /api.
      url: `http://localhost:${BACKEND_PORT}/api/health`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'npm run dev',
      url: `http://localhost:${FRONTEND_PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
  ],
  projects: [
    {
      // Mobile first: release 1.0 is built for a phone (docs/ui.md).
      name: 'mobile-chromium',
      use: { ...devices['Pixel 7'] },
    },
  ],
});
