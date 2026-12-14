import { describe, expect, it } from 'bun:test'

import { createDevLoginAs } from '@/application/use-cases/auth/dev-login-as'
import type { AuthUser } from '@/core/auth/user'
import type { SessionRepository } from '@/domain/ports/session.repository'
import type { UserRepository } from '@/domain/ports/user.repository'

const ALICE: AuthUser = { id: '202300999', name: 'Alice Ferreira', email: 'alice@fe.up.pt', role: 'USER' }
const ADMIN: AuthUser = { id: '202600000', name: 'Admin TTS', email: null, role: 'ADMIN' }

function setup() {
  const issued: Array<{ userId: string; ttlMs: number }> = []
  const created: unknown[] = []
  const users: UserRepository = {
    findById: async (id) => [ALICE, ADMIN].find((user) => user.id === id) ?? null,
    upsertFromClaims: async (claims) => {
      created.push(claims)
      throw new Error('dev-login-as must never create a user')
    },
  }
  const sessions: SessionRepository = {
    issue: async (userId, ttlMs) => {
      issued.push({ userId, ttlMs })
      return `token-for-${userId}`
    },
    resolve: async () => null,
    revoke: async () => {},
  }
  return { devLoginAs: createDevLoginAs({ users, sessions, sessionTtlMs: 1000 }), issued, created }
}

describe('createDevLoginAs', () => {
  it('issues a session for an existing user', async () => {
    const { devLoginAs, issued } = setup()

    expect(await devLoginAs('202300999')).toEqual({ ok: true, token: 'token-for-202300999', user: ALICE })
    expect(issued).toEqual([{ userId: '202300999', ttlMs: 1000 }])
  })

  it('returns the stored role, so an admin stays an admin', async () => {
    const { devLoginAs } = setup()

    const result = await devLoginAs('202600000')

    expect(result).toMatchObject({ ok: true, user: { role: 'ADMIN' } })
  })

  it('accepts the up-prefixed form of an NMEC', async () => {
    const { devLoginAs } = setup()

    expect(await devLoginAs(' up202300999 ')).toMatchObject({ ok: true, user: { id: '202300999' } })
  })

  it('refuses an unknown user without creating one or issuing a session', async () => {
    const { devLoginAs, issued, created } = setup()

    expect(await devLoginAs('209999999')).toEqual({ ok: false, reason: 'unknown-user' })
    expect(await devLoginAs('   ')).toEqual({ ok: false, reason: 'unknown-user' })
    expect(issued).toEqual([])
    expect(created).toEqual([])
  })
})
