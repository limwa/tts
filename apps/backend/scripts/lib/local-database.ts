// Loopback guard shared by the scripts that write to a developer database
// (`db:sync`, `test:db`). Neither may ever be pointed at staging or production.

import { isIP } from 'node:net'

/** Every host a connection string can reach, or `null` when it does not parse. */
export function databaseHosts(raw: string | undefined): string[] | null {
  if (!raw) return null

  try {
    const url = new URL(raw)
    // `pg-connection-string` lets a query parameter override the URL host, so
    // the guard must inspect both forms.
    return [url.hostname, ...url.searchParams.getAll('host'), ...url.searchParams.getAll('hostaddr')].filter(
      (host) => host.trim() !== '',
    )
  } catch {
    return null
  }
}

export function isLoopbackHost(value: string): boolean {
  const host = value
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
  if (host === 'localhost' || host === '0.0.0.0') return true
  if (host.startsWith('/')) return true // Unix socket path.

  if (isIP(host) === 4) return host.startsWith('127.')
  if (isIP(host) === 6) return host === '::1' || host.startsWith('::ffff:127.')
  return false
}

/** The first host in the connection string that is not loopback, if any. */
export function nonLoopbackHost(raw: string | undefined): string | null {
  const hosts = databaseHosts(raw)
  if (!hosts) return null
  return hosts.find((host) => !isLoopbackHost(host)) ?? null
}
