# End-to-end smoke tests

[Playwright](https://playwright.dev) drives a real Chromium against the real backend and frontend, both booted by
Playwright's `webServer` on dedicated ports (backend `3200`, frontend `3210`, never the dev ports `3000`/`3100`)
against a dedicated, seeded PostgreSQL database. Servers are never reused (`reuseExistingServer: false`).

Why Playwright: first-class multi-server start-up (`webServer`), auto-waiting locators, traces for CI failures, and
it runs the same way locally and in GitHub Actions.

## Run it

```bash
# 1. a dedicated database (NOT the default `tts` dev database: seeding truncates every table)
export E2E_DATABASE_URL='postgresql://tts:tts@localhost:5432/tts_e2e'

# 2. one-off per database: schema + demo seed
bun run --cwd e2e db:prepare

# 3. one-off per machine: a browser
(cd e2e && bunx playwright install chromium)   # not on NixOS, see below

# 4. run
bun run test:e2e            # from the repo root
```

`E2E_BACKEND_PORT` / `E2E_FRONTEND_PORT` override the ports. The suite refuses to start without `E2E_DATABASE_URL`,
and `db:prepare` and the suite refuse a database called `tts`.

The backend runs with the Sigarra and OIDC credentials blanked, so the suite never reaches the real Sigarra. The
frontend is a production-style `vite build` + `vite preview` with the backend URL baked in.

### NixOS

Browsers downloaded by Playwright do not run on NixOS. Use the nixpkgs build, whose version must match the
`@playwright/test` pin in `package.json` (currently `1.64.1`; bump both together):

```bash
export PLAYWRIGHT_BROWSERS_PATH=$(nix build nixpkgs#playwright-driver.browsers --no-link --print-out-paths)
export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=true
bun run test:e2e
```

## What is covered

- **Runs now (no login):** backend health, CORS allowlist, the catalog being gated behind a session, the app shell
  (planner redirect, header navigation, About/FAQs/privacy pages, 404), and the signed-out planner and exchange pages.
- **`fixme` until login works:** the journeys from `docs/all-issues-guide.md` (Issue I-4): browse the seeded
  catalog, student schedule/exchange/logout, admin period/approve/statistics, enrollment request approval. They live in
  `tests/journeys.spec.ts`. Catalog routes answer `401` without a session, so catalog browsing is among them.

### Enabling the logged-in journeys

`POST /v1/auth/dev-login` validates against the live Sigarra, so it cannot be used. When the dev "sign in as a seeded
user" route lands (task 9009), implement `loginAs` in `support/login.ts` and set `LOGIN_AVAILABLE = true`. Every
journey goes through `journey`, so nothing else changes.

## CI

The `e2e` job in `.github/workflows/codeanalysis.yaml` starts Postgres 16, runs `db:prepare`, installs Chromium with
`bunx playwright install --with-deps chromium`, runs the suite and uploads `playwright-report/` and `test-results/`
(traces) when it fails.
