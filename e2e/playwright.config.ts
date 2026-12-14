import { defineConfig, devices } from '@playwright/test'

import { BACKEND_PORT, BACKEND_URL, FRONTEND_PORT, FRONTEND_URL, requireDatabaseUrl } from './support/env'

const DATABASE_URL = requireDatabaseUrl()
const isCI = !!process.env.CI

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

  // Both servers run on dedicated ports against the dedicated database, and are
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
      env: {
        PORT: String(BACKEND_PORT),
        DATABASE_URL,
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
