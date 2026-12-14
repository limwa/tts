import { SIGARRA_FACULTY, SIGARRA_LANGUAGE, type Fetch, createSigarraClient, sigarraStatus } from './sigarra-client'

/**
 * Signs in to Sigarra and returns the `Cookie` header to send on the following
 * requests, or `null` when Sigarra rejects the credentials.
 *
 * A successful login answers `200` with `SI_SECURITY` and `SI_SESSION`; a
 * failed one answers `200` with only `HTTP_SESSION`, so the presence of
 * `SI_SECURITY` is the success marker. Shared by the dev login and the
 * schedule refresh service account.
 */
export async function sigarraLogin({
  username,
  password,
  fetch: fetchImpl = fetch,
  timeoutMs,
}: {
  username: string
  password: string
  /** Injected in tests; defaults to the runtime `fetch`. */
  fetch?: Fetch
  /** Optional request timeout, in milliseconds. */
  timeoutMs?: number
}): Promise<string | null> {
  // The cookies live on the login response itself, so a redirect must not be
  // followed: the SDK does not expose `redirect`, and the intermediate
  // response is the one carrying `Set-Cookie`.
  const withoutRedirects = ((input, init) => fetchImpl(input, { ...init, redirect: 'manual' })) as Fetch
  const sigarra = createSigarraClient({ fetch: withoutRedirects, timeoutMs })

  let rawResponse
  try {
    ;({ rawResponse } = await sigarra.auth
      .loginPage({ faculty: SIGARRA_FACULTY, language: SIGARRA_LANGUAGE, p_user: username, p_pass: password })
      .withRawResponse())
  } catch (error) {
    // An error status carries no session cookie, so it reads as a rejection.
    // Transport failures and timeouts still propagate.
    if (sigarraStatus(error) !== null) return null
    throw error
  }

  const cookie = rawResponse.headers
    .getSetCookie()
    .map((header) => header.split(';')[0])
    .join('; ')

  return cookie.includes('SI_SECURITY') ? cookie : null
}
