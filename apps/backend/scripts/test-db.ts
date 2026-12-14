// Run the PostgreSQL-backed integration suites against their own database.
//
// The suites under `tests/integration` expect the pristine `db:seed:demo`
// state and clean up only the rows they create, so they must never share a
// database with day-to-day development: a request created by hand in the app
// shows up in their assertions, and the only fix would be re-seeding (which
// truncates everything). This script keeps them apart:
//
//   1. resolve `TEST_DATABASE_URL` (default: `DATABASE_URL` + `_test` database)
//   2. refuse a remote host, the dev database itself, or a non-`test` name
//   3. drop and recreate the schemas inside it (no CREATEDB needed), create
//      the tables from the contract (`db:init`) and seed the demo catalog
//   4. run `bun test tests/integration` with `DATABASE_URL` pointing at it
//
// The development database is never connected to. Run from apps/backend:
//   bun run test:db
//   bun run test:db -- -t 'admin enrollment'   # extra args go to `bun test`

import { spawnSync } from 'node:child_process'
import { SQL } from 'bun'

import { nonLoopbackHost } from './lib/local-database.ts'

const TEST_SUITES = 'tests/integration'
// Schemas Prisma 8 owns: the tables, and the marker/ledger it signs them with.
const MANAGED_SCHEMAS = ['public', 'prisma_contract']

const LOOPBACK_ALIASES = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '0.0.0.0'])

function fail(message: string, ...details: string[]): never {
  console.error(`✗ ${message}`)
  for (const detail of details) console.error(`  ${detail}`)
  process.exit(1)
}

function parse(name: string, raw: string): URL {
  try {
    return new URL(raw)
  } catch {
    return fail(`${name} is not a valid connection URL.`)
  }
}

// libpq falls back to the user name when the URL carries no database.
function databaseName(url: URL): string {
  return decodeURIComponent(url.pathname.replace(/^\//, '')) || decodeURIComponent(url.username)
}

// Loopback hosts and unix sockets all collapse to `local`: two URLs that only
// differ in how they reach the same machine must still count as the same
// database, so the dev/test comparison errs towards refusing.
function identity(url: URL): string {
  const host = (url.searchParams.get('host') ?? url.hostname).toLowerCase()
  const port = url.searchParams.get('port') ?? (url.port || '5432')
  const where = LOOPBACK_ALIASES.has(host) || host.startsWith('/') ? 'local' : host
  return `${where}:${port}/${databaseName(url)}`
}

function resolveTestUrl(devRaw: string): string {
  const explicit = process.env.TEST_DATABASE_URL?.trim()
  if (explicit) return explicit

  const url = parse('DATABASE_URL', devRaw)
  url.pathname = `/${databaseName(url)}_test`
  return url.toString()
}

function assertSafeTarget(devRaw: string, testRaw: string): void {
  const remote = nonLoopbackHost(testRaw)
  if (remote) {
    fail(
      `TEST_DATABASE_URL points at ${remote}, which is not a loopback address.`,
      'test:db drops and reseeds its database, so it only runs against a local one.',
    )
  }

  const dev = parse('DATABASE_URL', devRaw)
  const test = parse('TEST_DATABASE_URL', testRaw)
  if (identity(dev) === identity(test)) {
    fail(
      `TEST_DATABASE_URL resolves to the development database (${identity(dev)}).`,
      'test:db resets its database, so it needs one of its own, e.g. the `tts_test` database next to `tts`.',
    )
  }

  const name = databaseName(test)
  if (!/^[A-Za-z0-9_]*test[A-Za-z0-9_]*$/i.test(name)) {
    fail(
      `Refusing to reset database "${name}": its name must contain "test" (letters, digits and _ only).`,
      'test:db drops every table in its database; the name check keeps it away from real data.',
    )
  }
}

const DATABASE_MISSING = '3D000'

function isMissingDatabase(error: unknown): boolean {
  const { errno, message } = error as { errno?: string; message?: string }
  return errno === DATABASE_MISSING || /database .* does not exist/.test(message ?? '')
}

// The test database is created once per machine. Where the role may create
// databases (Docker's superuser, CI) that happens here; otherwise it is a
// documented one-time setup step.
async function createDatabase(testRaw: string): Promise<void> {
  const url = new URL(testRaw)
  const name = databaseName(url)
  url.pathname = '/postgres'

  const admin = new SQL(url.toString())
  try {
    await admin.unsafe(`CREATE DATABASE "${name}"`)
    console.log(`› Created database ${name}`)
  } catch (error) {
    fail(
      `Database "${name}" does not exist and this role cannot create it.`,
      'Create it once and run test:db again:',
      `  Docker:  docker compose exec postgres createdb -U tts ${name}`,
      `  devenv:  psql -h "$PGHOST" -U "$USER" -d postgres -c 'CREATE DATABASE ${name} OWNER <role>'`,
      `  other:   createdb ${name}  (as a user that may, owned by the role in TEST_DATABASE_URL)`,
      `(${(error as Error).message})`,
    )
  } finally {
    await admin.close()
  }
}

async function resetSchemas(testRaw: string): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const sql = new SQL(testRaw)
    try {
      for (const schema of MANAGED_SCHEMAS) await sql.unsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`)
      await sql.unsafe('CREATE SCHEMA "public"')
      return
    } catch (error) {
      if (attempt === 0 && isMissingDatabase(error)) {
        await createDatabase(testRaw)
        continue
      }
      return fail(`Could not reset the test database: ${(error as Error).message}`)
    } finally {
      await sql.close()
    }
  }
}

// Children must resolve their own environment: the varlock blob this script
// runs under holds the development `DATABASE_URL` and would win over ours.
function childEnv(testRaw: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, DATABASE_URL: testRaw, RUN_DB_TESTS: '1' }
  delete env.__VARLOCK_ENV
  delete env.__VARLOCK_RUN
  return env
}

function runStep(label: string, args: string[], env: NodeJS.ProcessEnv): void {
  const result = spawnSync(process.execPath, args, { env, encoding: 'utf8' })
  if (result.status === 0) {
    console.log(`› ${label}  done`)
    return
  }

  const detail = `${result.stderr ?? ''}${result.stdout ?? ''}`.trim().split('\n').slice(-12).join('\n')
  fail(`${label} failed.`, detail)
}

async function main(): Promise<void> {
  const devRaw = process.env.DATABASE_URL
  if (!devRaw) fail('DATABASE_URL is not set.')

  const testRaw = resolveTestUrl(devRaw)
  assertSafeTarget(devRaw, testRaw)

  const test = new URL(testRaw)
  console.log(`TTS · database tests on ${test.hostname}/${databaseName(test)}`)

  await resetSchemas(testRaw)
  console.log('› Reset schemas  done')

  const env = childEnv(testRaw)
  runStep('Emit Prisma contract', ['run', 'contract:emit'], env)
  runStep('Create tables', ['run', 'db:init'], env)
  runStep('Seed demo data', ['run', 'db:seed:demo'], env)

  const extraArgs = process.argv.slice(2)
  const tests = spawnSync(
    process.execPath,
    ['run', 'varlock', 'run', '--', process.execPath, 'test', TEST_SUITES, ...extraArgs],
    { env, stdio: 'inherit' },
  )
  process.exit(tests.status ?? 1)
}

await main()
