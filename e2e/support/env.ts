// Dedicated ports so the suite never collides with (or attaches to) the dev
// servers on 3000/3100. `127.0.0.1` everywhere keeps the browser origin, the
// backend CORS allowlist and the cookie host identical.
export const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT ?? 3200)
export const FRONTEND_PORT = Number(process.env.E2E_FRONTEND_PORT ?? 3210)

if ([3000, 3100].includes(BACKEND_PORT) || [3000, 3100].includes(FRONTEND_PORT)) {
  throw new Error('E2E ports must not be the dev-server ports 3000/3100.')
}

export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`
export const FRONTEND_URL = `http://127.0.0.1:${FRONTEND_PORT}`
