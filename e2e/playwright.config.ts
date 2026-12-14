import { defineConfig, devices } from '@playwright/test'

import { BACKEND_PORT, BACKEND_URL, FRONTEND_PORT, FRONTEND_URL } from './support/env'

const isCI = !!process.env.CI

// `test:e2e` runs Playwright through apps/backend/scripts/with-test-db.ts, which starts a throwaway,
// seeded postgres container and sets DATABASE_URL (and RUN_DB_TESTS=1) for this process. Started
// any other way, the backend below would fall back to the DATABASE_URL in your .env: the dev database.
if (process.env.RUN_DB_TESTS !== '1') {
  throw new Error('Run the suite with `bun run test:e2e`: it provides the throwaway database (see e2e/README.md).')
}

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: FRONTEND_URL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],

  // Both servers run on dedicated ports (the backend against the throwaway database), and are
  // never reused: attaching to whatever already listens there could point the
  // suite at a developer's dev server (3000/3100) or a stale build.
  webServer: [
    {
      name: 'backend',
      command: 'bun run start',
      cwd: '../apps/backend',
      url: `${BACKEND_URL}/health`,
      reuseExistingServer: false,
      // SIGTERM (not the default SIGKILL) lets the wrapper processes stop their children.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      timeout: 120_000,
      // DATABASE_URL is inherited from the runner: the throwaway container.
      env: {
        PORT: String(BACKEND_PORT),
        FRONTEND_URL,
        ALLOWED_ORIGINS: FRONTEND_URL,
        OIDC_REDIRECT_URI: `${BACKEND_URL}/v1/auth/callback`,
        // Never talk to the real Sigarra from tests, whatever the caller's shell exports.
        OIDC_CLIENT_ID: '',
        OIDC_CLIENT_SECRET: '',
        SIGARRA_USERNAME: '',
        SIGARRA_PASSWORD: '',
      },
    },
    {
      name: 'frontend',
      // A production-style build served by `vite preview`: no dev-server dependency
      // re-optimisation reloads mid-test. The backend URL is baked in at build time.
      command:
        'bunx --bun vite build --outDir ../../e2e/.frontend-build --emptyOutDir && ' +
        `bunx --bun vite preview --outDir ../../e2e/.frontend-build --host 127.0.0.1 --port ${FRONTEND_PORT} --strictPort`,
      cwd: '../apps/frontend',
      url: FRONTEND_URL,
      reuseExistingServer: false,
      // SIGTERM (not the default SIGKILL) lets the wrapper processes stop their children.
      gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      timeout: 180_000,
      env: {
        VITE_APP_BACKEND_URL: BACKEND_URL,
      },
    },
  ],
})
