// Initialises the schema and loads the demo seed into the E2E database.
// The demo seed TRUNCATES every table, hence the dedicated-database guard.
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

import { requireDatabaseUrl } from '../support/env'

const DATABASE_URL = requireDatabaseUrl()
const backend = resolve(import.meta.dirname, '../../apps/backend')

for (const script of ['db:init', 'db:seed:demo']) {
  const { status } = spawnSync('bun', ['run', script], {
    cwd: backend,
    env: { ...process.env, DATABASE_URL },
    stdio: 'inherit',
  })
  if (status !== 0) process.exit(status ?? 1)
}
