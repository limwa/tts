// Dev-only credential check against Sigarra, used by `POST /v1/auth/dev-login`
// and the `/sigarra_login/` shim when federated (OIDC) auth is off.
//
// Once logged in, the mobile profile endpoint (`mob_fest_geral.perfil`) returns
// the student's real name.

import type { DevAuthenticator, DevIdentity } from '@/domain/ports/dev-authenticator'
import { SIGARRA_FACULTY, SIGARRA_LANGUAGE, type Fetch, createSigarraClient } from './sigarra-client'
import { sigarraLogin } from './sigarra-login'

async function fetchStudentName(fetchImpl: Fetch, nmec: string, cookieHeader: string): Promise<string | null> {
  try {
    const sigarra = createSigarraClient({ fetch: fetchImpl, headers: { Cookie: cookieHeader } })
    const profile = (await sigarra.student.getProfile({
      faculty: SIGARRA_FACULTY,
      language: SIGARRA_LANGUAGE,
      pv_codigo: nmec,
    })) as { nome?: unknown }
    return typeof profile.nome === 'string' && profile.nome.trim() ? profile.nome.trim() : null
  } catch {
    // Name is best-effort — a scrape failure must not break the login.
    return null
  }
}

export function createSigarraDirectAuth(fetchImpl: Fetch = fetch): DevAuthenticator {
  return {
    async authenticate(username, password): Promise<DevIdentity | null> {
      const cookieHeader = await sigarraLogin({ username, password, fetch: fetchImpl })
      if (!cookieHeader) return null

      return { name: await fetchStudentName(fetchImpl, username, cookieHeader) }
    },
  }
}
