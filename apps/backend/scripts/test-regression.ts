// Run only the `regression #<issue>` tests (see AGENTS.md) and fail when none
// match. `bun test -t <pattern>` exits 0 with "0 pass" for a pattern that
// matches nothing, so a misspelled tag would otherwise look like a green run.

import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { fileURLToPath } from 'node:url'

const BACKEND_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TAG = 'regression #'

// bun prints its summary to stderr, so stderr is captured to read the pass
// count and then replayed.
const result = spawnSync('varlock', ['run', '--', 'bun', 'test', '-t', TAG, ...process.argv.slice(2)], {
  cwd: BACKEND_DIR,
  encoding: 'utf8',
  stdio: ['inherit', 'inherit', 'pipe'],
})

if (result.error) {
  console.error(`Could not run the regression tests: ${result.error.message}`)
  process.exit(1)
}

process.stderr.write(result.stderr)

if (result.status !== 0) process.exit(result.status ?? 1)

const summary = stripVTControlCharacters(result.stderr).match(/^\s*(\d+) pass$/m)

if (!summary || Number(summary[1]) === 0) {
  console.error(`\nNo tests matched '${TAG}'. Name them \`regression #<issue>\`, as AGENTS.md requires.`)
  process.exit(1)
}
