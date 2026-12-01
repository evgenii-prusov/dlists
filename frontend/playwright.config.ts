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

// Keep in sync with vite.config.ts.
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
   *
   * Stopgap: dtasks runs the backend through `make e2e-backend`. Until the
   * dlists Makefile exists (dlists-bf5.5), the command lives here; move it
   * there and call the make target instead.
   */
  webServer: [
    {
      command:
        'uv sync && uv run alembic upgrade head && ' +
        `exec uv run litestar --app app.main:app run --port ${BACKEND_PORT}`,
      cwd: '../backend',
      env: {
        DLISTS_DB_PATH: join(e2eDataDir, 'dlists.sqlite'),
        DLISTS_INVITE_CODE: 'test-invite-code',
        // Reruns sign up and log in many times a minute; don't trip the limiter.
        DLISTS_AUTH_RATE_LIMIT: '1000',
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
