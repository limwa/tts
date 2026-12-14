import type { SigarraClient } from '@tts/sigarra'

import { type Fetch, createSigarraClient, sigarraStatus } from './sigarra-client'
import { sigarraLogin } from './sigarra-login'

export const SIGARRA_REQUEST_TIMEOUT_MS = 10_000

export type SigarraSession = {
  /**
   * Runs `call` with a client that carries the service account's cookies,
   * signing in on first use and once more on 403.
   *
   * An HTTP failure surfaces as `${what} returned ${status}`, so callers keep
   * one message per request instead of the SDK's generic one.
   */
  request<T>(what: string, call: (sigarra: SigarraClient) => Promise<T>): Promise<T>
}

/**
 * A small cookie cache around Sigarra's username/password login. The service
 * account is the same one the legacy backend used; the mobile endpoints answer
 * 403 without a session, so every request carries its cookies.
 */
export function createSigarraSession({
  username,
  password,
  fetchImpl,
  timeoutMs = SIGARRA_REQUEST_TIMEOUT_MS,
}: {
  username: string
  password: string
  fetchImpl: Fetch
  timeoutMs?: number
}): SigarraSession {
  type SignedIn = { sigarra: SigarraClient }

  // One client per sign-in. A 403 only invalidates the session it was sent
  // with; otherwise a late 403 from a request made with the old cookie would
  // clear the fresh one and trigger a login storm.
  let current: SignedIn | null = null
  let signInPromise: Promise<SignedIn> | null = null

  async function signIn(): Promise<SignedIn> {
    if (!username || !password) {
      throw new Error('Sigarra service account is not configured (SIGARRA_USERNAME / SIGARRA_PASSWORD)')
    }

    const cookie = await sigarraLogin({ username, password, fetch: fetchImpl, timeoutMs })
    if (!cookie) throw new Error('Sigarra service account login failed')

    return {
      sigarra: createSigarraClient({
        fetch: fetchImpl,
        timeoutMs,
        headers: { Accept: 'application/json', Cookie: cookie },
      }),
    }
  }

  function ensureSignedIn(): Promise<SignedIn> {
    if (current) return Promise.resolve(current)

    signInPromise ??= signIn()
      .then((signedIn) => {
        current = signedIn
        return signedIn
      })
      .finally(() => {
        signInPromise = null
      })

    return signInPromise
  }

  /** An HTTP failure reads as `${what} returned ${status}`; anything else passes through. */
  function describeFailure(what: string, error: unknown): unknown {
    const status = sigarraStatus(error)
    return status === null ? error : new Error(`${what} returned ${status}`)
  }

  return {
    async request(what, call) {
      const signedIn = await ensureSignedIn()

      try {
        return await call(signedIn.sigarra)
      } catch (error) {
        if (sigarraStatus(error) !== 403) throw describeFailure(what, error)

        // The service-account session expired: sign in again and retry once.
        // Only clear the cache if no concurrent request has refreshed it since
        // this one was sent, so a late 403 cannot throw away a fresh session.
        if (current === signedIn) current = null

        try {
          return await call((await ensureSignedIn()).sigarra)
        } catch (retryError) {
          throw describeFailure(what, retryError)
        }
      }
    },
  }
}
