// Run the PostgreSQL-backed integration suites against a throwaway database.
//
// The suites under `tests/integration` expect the pristine `db:seed:demo`
// state and clean up only the rows they create, so they must never share a
// database with day-to-day development. Each run therefore:
//
//   1. starts a fresh `postgres:16` container (Docker or Podman)
//   2. creates the tables from the contract (`db:init`) and seeds the demo data
//   3. runs `bun test tests/integration` with `DATABASE_URL` pointing at it
//   4. removes the container, whether the tests passed, failed or were interrupted
//
// The app reads `DATABASE_URL` when its modules load, so the container has to
// exist before `bun test` starts; that is why this is a wrapper script.
// The development database is never connected to. Run from apps/backend:
//   bun run test:db
//   bun run test:db -- -t 'admin enrollment'   # extra args go to `bun test`

import { type ChildProcess, spawn } from 'node:child_process'

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql'

const POSTGRES_IMAGE = 'postgres:16' // Keep in step with docker-compose.yml and CI.
const TEST_SUITES = 'tests/integration'
const PREPARE_STEPS = [
  ['Emit Prisma contract', 'contract:emit'],
  ['Create tables', 'db:init'],
  ['Seed demo data', 'db:seed:demo'],
] as const
const EXIT_SIGINT = 130
const EXIT_SIGTERM = 143

let child: ChildProcess | undefined
let interruptedBy: NodeJS.Signals | undefined

// Ctrl-C reaches this process and, from a terminal, its children. A bare
// `kill` only reaches us, so forward the signal; the `finally` in `main` then
// still gets to remove the container.
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    interruptedBy ??= signal
    child?.kill(signal)
  })
}

function exited(proc: ChildProcess): Promise<number> {
  return new Promise((resolve, reject) => {
    proc.once('error', reject)
    proc.once('close', (code, signal) => resolve(code ?? (signal ? 128 : 1)))
  })
}

/** Runs one preparation step quietly; its output is only shown when it fails. Resolves to its exit status. */
async function runStep(label: string, args: string[], env: NodeJS.ProcessEnv): Promise<number> {
  child = spawn(process.execPath, args, { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let output = ''
  child.stdout?.on('data', (chunk) => (output += chunk))
  child.stderr?.on('data', (chunk) => (output += chunk))

  const status = await exited(child)
  child = undefined
  if (status === 0) {
    console.log(`› ${label}  done`)
    return 0
  }

  console.error(`✗ ${label} failed.`)
  console.error(output.trim().split('\n').slice(-12).join('\n'))
  return status
}

async function startDatabase(): Promise<StartedPostgreSqlContainer> {
  try {
    return await new PostgreSqlContainer(POSTGRES_IMAGE).start()
  } catch (error) {
    console.error('✗ Could not start the PostgreSQL container.')
    console.error('  test:db needs a Docker-compatible engine (Docker or Podman) that is running.')
    console.error(`  (${(error as Error).message})`)
    return process.exit(1)
  }
}

async function main(): Promise<number> {
  console.log(`TTS · database tests on a throwaway ${POSTGRES_IMAGE} container`)
  const database = await startDatabase()

  try {
    // Every child resolves its own varlock environment, and a variable that is already set wins
    // over `.env`: this is how the container reaches the app, whatever DATABASE_URL says elsewhere.
    const env = { ...process.env, DATABASE_URL: database.getConnectionUri(), RUN_DB_TESTS: '1' }

    for (const [label, script] of PREPARE_STEPS) {
      const status = await runStep(label, ['run', script], env)
      if (status !== 0) return status
    }

    child = spawn(
      process.execPath,
      ['run', 'varlock', 'run', '--', process.execPath, 'test', TEST_SUITES, ...process.argv.slice(2)],
      {
        env,
        stdio: 'inherit',
      },
    )
    return await exited(child)
  } finally {
    await database.stop()
  }
}

const status = await main()
process.exit(interruptedBy ? (interruptedBy === 'SIGINT' ? EXIT_SIGINT : EXIT_SIGTERM) : status)
