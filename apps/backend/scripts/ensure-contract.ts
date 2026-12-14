// Regenerate the git-ignored `contract.json` / `contract.d.ts` from
// `contract.prisma`, printing nothing unless the emit fails.
//
// Wired into package.json as `pre<script>` hooks (Bun runs them before the
// script itself) so tests and DB commands never run against a contract left
// over from before a pull. `prisma db verify` cannot catch this on its own: it
// compares the database to the same stale contract.json it is given.
//
// `prisma contract emit` is offline and takes ~1.5 s, so it always runs
// instead of comparing timestamps. A timestamp check would miss a prisma
// upgrade or a config change.

import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const result = spawnSync('prisma', ['contract', 'emit'], { cwd: BACKEND_DIR, encoding: 'utf8' })

if (result.error) {
  console.error(`Could not run \`prisma contract emit\`: ${result.error.message}`)
  process.exit(1)
}

if (result.status !== 0) {
  process.stdout.write(result.stdout)
  process.stderr.write(result.stderr)
  console.error('\n`prisma contract emit` failed, so contract.json is not up to date.')
  process.exit(result.status ?? 1)
}
