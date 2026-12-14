// Run a command against a throwaway, freshly seeded PostgreSQL database.
//
//   bun scripts/with-test-db.ts <command> [args...]
//
// Each run:
//   1. starts a fresh `postgres:16` container (Docker or Podman, via testcontainers)
//   2. creates the tables from the contract (`db:init`) and seeds the demo data
//   3. runs <command> with `DATABASE_URL` pointing at the container and `RUN_DB_TESTS=1`
//   4. removes the container, whether the command passed, failed or was interrupted
//
// The app reads `DATABASE_URL` when its modules load, so the database has to
// exist before the command starts; that is why this is a wrapper and not a
// test preload. The development database is never connected to. `test:db` in
// apps/backend uses it, and so can anything else that needs a seeded database
// (for example the end-to-end suite):
//   bun run test:db
//   bun run test:db -- -t 'admin enrollment'   # extra args reach the command

import { type ChildProcess, spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql'

const POSTGRES_IMAGE = 'postgres:16' // Keep in step with docker-compose.yml and CI.
const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const PREPARE_STEPS = [
  ['Emit Prisma contract', 'contract:emit'],
  ['Create tables', 'db:init'],
  ['Seed demo data', 'db:seed:demo'],
] as const
const EXIT_SIGINT = 130
const EXIT_SIGTERM = 143

const [command, ...commandArgs] = process.argv.slice(2)
if (!command) {
  console.error('Usage: bun scripts/with-test-db.ts <command> [args...]')
  process.exit(2)
}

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
async function runStep(label: string, script: string, env: NodeJS.ProcessEnv): Promise<number> {
  child = spawn(process.execPath, ['run', script], { cwd: BACKEND_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] })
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
    console.error('  This needs a Docker-compatible engine (Docker or Podman) that is running.')
    console.error(`  (${(error as Error).message})`)
    return process.exit(1)
  }
}

async function main(): Promise<number> {
  console.log(`TTS · throwaway ${POSTGRES_IMAGE} database`)
  const database = await startDatabase()

  try {
    // Every child resolves its own varlock environment, and a variable that is already set wins
    // over `.env`: this is how the container reaches the app, whatever DATABASE_URL says elsewhere.
    const env = { ...process.env, DATABASE_URL: database.getConnectionUri(), RUN_DB_TESTS: '1' }

    for (const [label, script] of PREPARE_STEPS) {
      const status = await runStep(label, script, env)
      if (status !== 0) return status
    }

    child = spawn(command, commandArgs, { env, stdio: 'inherit' })
    return await exited(child)
  } finally {
    await database.stop()
  }
}

const status = await main()
process.exit(interruptedBy ? (interruptedBy === 'SIGINT' ? EXIT_SIGINT : EXIT_SIGTERM) : status)
