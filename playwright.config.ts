import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIST_INDEX = path.join(ROOT_DIR, 'apps', 'web', 'dist', 'index.html');
const PORT = 4173;
const BASE_URL = `http://localhost:${PORT}`;
const IS_CI = Boolean(process.env.CI);

// Serves the production build (`apps/web/dist`), never `vite dev`.
// `pnpm e2e` expects `pnpm build` to have run beforehand (CI runs `pnpm build` right before).
if (!existsSync(DIST_INDEX)) {
  throw new Error(
    `Production build missing at ${DIST_INDEX}. Run "pnpm build" before running "pnpm e2e".`,
  );
}

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: IS_CI,
  retries: IS_CI ? 1 : 0,
  reporter: IS_CI
    ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]]
    : 'list',
  use: {
    baseURL: BASE_URL,
    trace: 'retain-on-failure',
    serviceWorkers: 'allow',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: `pnpm --filter @estante/web exec vite preview --port ${PORT} --strictPort`,
    url: BASE_URL,
    // Always a fresh preview of the current build: never reuse a stale server on the port.
    reuseExistingServer: false,
  },
});
