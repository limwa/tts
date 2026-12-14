import { describe, expect, it } from 'bun:test'
import { Elysia } from 'elysia'
import { authRoutes } from '@/interface/routes/auth/auth.routes'
import { errorHandler } from '@/interface/middleware/error-handler'
import {
  createFakeDevAuthenticator,
  createFakeIdentityProvider,
  createFakeUserDirectory,
  createFakeUserSessions,
  createTestAuthConfig,
  getCookie,
  getSetCookie,
} from '../support/auth-test-utils'
import { VALIDATION_ERROR_BODY } from '../support/catalog-test-utils'
import { createRequester } from '../support/http-test-utils'

// `POST /v1/auth/dev-login/as` signs in as a user that already exists, with no
// Sigarra check. The fakes hold two seeded users; the sessions fake remembers
// who each token was issued for, so `/me` shows which one we ended up as.

const ALICE = { id: '202300999', name: 'Alice Ferreira', email: 'alice@fe.up.pt', role: 'USER' as const }
const SEEDED_ADMIN = { id: '202600000', name: 'Admin TTS', email: null, role: 'ADMIN' as const }

function buildApp(config = createTestAuthConfig({ devLoginAsEnabled: true })) {
  const seeded = [ALICE, SEEDED_ADMIN]
  return new Elysia().use(errorHandler).use(
    authRoutes({
      provider: createFakeIdentityProvider(),
      users: createFakeUserDirectory(seeded),
      sessions: createFakeUserSessions(seeded),
      // A Sigarra check that would accept anyone: proves the route never calls it.
      sigarraDirect: {
        authenticate: async () => {
          throw new Error('dev-login/as must not contact Sigarra')
        },
      },
      config,
    }),
  )
}

describe('auth routes: dev-login/as', () => {
  it('signs in as an existing student and sets the session cookie', async () => {
    const { post, get } = createRequester(buildApp())

    const res = await post('/v1/auth/dev-login/as', { body: { username: '202300999' } })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      signed: true,
      id: '202300999',
      name: 'Alice Ferreira',
      email: 'alice@fe.up.pt',
      isAdmin: false,
      role: 'USER',
    })

    const token = getCookie(res, 'session')
    expect(token).toBeTruthy()
    const session = getSetCookie(res, 'session')
    expect(session).toContain('HttpOnly')
    expect(session).toContain('SameSite=Lax')
    expect(session).toContain('Path=/')
    expect(session).toContain(`Max-Age=${createTestAuthConfig().sessionTtlSeconds}`)

    const me = await get('/v1/auth/me', { cookie: `session=${token}` })
    expect(me.status).toBe(200)
    expect(me.body).toMatchObject({ id: '202300999', role: 'USER' })
  })

  it('signs in as the seeded admin and keeps the admin role', async () => {
    const { post, get } = createRequester(buildApp())

    const res = await post('/v1/auth/dev-login/as', { body: { username: 'up202600000' } })
    expect(res.status).toBe(200)

    const me = await get('/v1/auth/me', { cookie: `session=${getCookie(res, 'session')}` })
    expect(me.body).toMatchObject({ id: '202600000', name: 'Admin TTS', isAdmin: true, role: 'ADMIN' })
  })

  it('refuses a user that does not exist, without setting a cookie', async () => {
    const { post } = createRequester(buildApp())

    const res = await post('/v1/auth/dev-login/as', { body: { username: '209999999' } })

    expect(res.status).toBe(401)
    expect(res.body).toEqual({ error: 'No user with that NMEC', code: 'unknown-user' })
    expect(getCookie(res, 'session')).toBeNull()
  })

  it('rejects a request without a username', async () => {
    const { post } = createRequester(buildApp())

    for (const body of [{}, { username: '' }]) {
      const res = await post('/v1/auth/dev-login/as', { body })
      expect(res.status).toBe(422)
      expect(res.body).toEqual(VALIDATION_ERROR_BODY)
    }
  })

  it('is hidden with a 404 when disabled, even for a user that exists', async () => {
    const { post } = createRequester(buildApp(createTestAuthConfig({ devLoginAsEnabled: false })))

    const res = await post('/v1/auth/dev-login/as', { body: { username: '202300999' } })

    expect(res.status).toBe(404)
    expect(res.body).toEqual({ error: 'Not found', code: 'not-found' })
    expect(getCookie(res, 'session')).toBeNull()
  })

  it('is not enabled just because the Sigarra dev login is', async () => {
    const { post } = createRequester(buildApp(createTestAuthConfig({ devLoginEnabled: true })))

    const res = await post('/v1/auth/dev-login/as', { body: { username: '202300999' } })

    expect(res.status).toBe(404)
  })

  it('leaves the Sigarra-validated dev-login untouched', async () => {
    const config = createTestAuthConfig({
      devLoginEnabled: true,
      devLoginAsEnabled: true,
      devAccount: { username: '202300999', password: 'pw' },
    })
    const { post } = createRequester(
      new Elysia().use(errorHandler).use(
        authRoutes({
          provider: createFakeIdentityProvider(),
          users: createFakeUserDirectory([ALICE]),
          sessions: createFakeUserSessions([ALICE]),
          sigarraDirect: createFakeDevAuthenticator(null),
          config,
        }),
      ),
    )

    const res = await post('/v1/auth/dev-login')

    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ id: '202300999' })
  })
})
