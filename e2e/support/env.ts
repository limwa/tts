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

/** Parses the database name out of a PostgreSQL connection string. */
export const databaseName = (databaseUrl: string): string => decodeURIComponent(new URL(databaseUrl).pathname.slice(1))

/**
 * The seeded database the suite runs against. Required (no default) so the
 * suite can never silently fall back to a developer's personal database, and
 * refused when it is the default dev database, because `db:seed:demo` wipes it.
 */
export const requireDatabaseUrl = (): string => {
  const url = process.env.E2E_DATABASE_URL
  if (!url) {
    throw new Error(
      'Set E2E_DATABASE_URL to a dedicated, seeded PostgreSQL database (see e2e/README.md). ' +
        'Prepare it with `E2E_DATABASE_URL=... bun run --cwd e2e db:prepare`.',
    )
  }
  if (databaseName(url) === 'tts') {
    throw new Error('Refusing to use the `tts` database for E2E: it is the default dev database. Use a dedicated one.')
  }
  return url
}
