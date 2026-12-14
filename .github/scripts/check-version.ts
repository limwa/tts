// Fails unless the PR's app version is strictly greater than the base branch's.
// Usage: bun .github/scripts/check-version.ts [base-ref]   (default: origin/main)
//
// The app version lives in apps/frontend/package.json. `main` still has the
// pre-monorepo layout, where it lives in the root package.json, so that is the
// fallback until the monorepo reaches `main`.

const PATHS = ['apps/frontend/package.json', 'package.json']

async function readFile(path: string, ref?: string): Promise<string> {
  if (!ref)
    return Bun.file(path)
      .text()
      .catch(() => '')
  return Bun.$`git show ${`${ref}:${path}`}`.nothrow().quiet().text()
}

async function readVersion(ref?: string): Promise<string> {
  for (const path of PATHS) {
    const text = await readFile(path, ref)
    const version = text ? (JSON.parse(text) as { version?: string }).version : undefined
    if (version) return version
  }
  throw new Error(`no version in ${PATHS.join(' or ')}${ref ? ` at ${ref}` : ''}`)
}

const baseRef = Bun.argv[2] ?? 'origin/main'
const prVersion = await readVersion()
const baseVersion = await readVersion(baseRef)
console.log(`${baseRef} version: ${baseVersion}`)
console.log(`PR version: ${prVersion}`)

// Throws "Invalid SemVer" on anything that isn't a version, so a missing or
// malformed field fails the check instead of comparing equal.
if (Bun.semver.order(prVersion, baseVersion) !== 1) {
  console.log(
    `::error::PR version (${prVersion}) is not greater than ${baseRef} version (${baseVersion}). Bump the version in apps/frontend/package.json.`,
  )
  process.exit(1)
}

console.log('Version is correct!')
