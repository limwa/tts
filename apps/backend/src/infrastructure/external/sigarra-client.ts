import { SigarraClient, SigarraError } from '@tts/sigarra'

/** Every Sigarra module the backend reads lives under FEUP's Portuguese pages. */
export const SIGARRA_FACULTY = 'feup'
export const SIGARRA_LANGUAGE = 'pt'

// Sigarra's WAF rejects clients without a browser-like User-Agent.
export const SIGARRA_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'

export type Fetch = typeof fetch

/**
 * A `@tts/sigarra` client that sends the browser User-Agent. The SDK has no
 * session handling, so callers pass the session cookie through `headers`.
 */
export function createSigarraClient({
  fetch: fetchImpl,
  timeoutMs,
  headers,
}: {
  /** Injected in tests; defaults to the runtime `fetch`. */
  fetch?: Fetch
  /** The SDK's own default (60 s) applies when omitted. */
  timeoutMs?: number
  headers?: Record<string, string>
} = {}): SigarraClient {
  return new SigarraClient({
    fetch: fetchImpl,
    timeoutInSeconds: timeoutMs === undefined ? undefined : timeoutMs / 1000,
    headers: { 'User-Agent': SIGARRA_USER_AGENT, ...headers },
  })
}

/** The HTTP status of a failed SDK call, or `null` when the request never got an answer. */
export function sigarraStatus(error: unknown): number | null {
  return error instanceof SigarraError && error.statusCode !== undefined ? error.statusCode : null
}
