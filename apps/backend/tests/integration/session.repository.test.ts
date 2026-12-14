import { createHash } from 'node:crypto'

import { afterAll, beforeEach, expect, it } from 'bun:test'

import { db } from '@/infrastructure/database/prisma'
import { createSessionRepository } from '@/infrastructure/database/repositories/session.repository'

import { createTestUsers, deleteTestUsers, describeDb } from './support/db-test-utils'

// Exercises the real Prisma implementation of the session repository: only a
// hash of the token is stored, an expired token resolves to nothing and its
// row is swept, and revoking removes exactly one session. Needs a seeded
// PostgreSQL database; run with `bun run test:db`.
const USER_ID = '900800011'
const OTHER_USER_ID = '900800012'
const USER_IDS = [USER_ID, OTHER_USER_ID]
const HOUR_MS = 60 * 60 * 1000

const sha256 = (token: string) => createHash('sha256').update(token).digest('hex')
const sessionsOf = (userId: string) => db.orm.public.Session.where({ userId }).all()

describeDb('session repository against the database', () => {
  const sessions = createSessionRepository({ db })

  beforeEach(async () => {
    await deleteTestUsers(USER_IDS)
    await createTestUsers([
      { id: USER_ID, name: 'Session Test', email: 'session-9008@up.pt' },
      { id: OTHER_USER_ID, name: 'Other Session Test', email: 'other-session-9008@up.pt' },
    ])
  })

  afterAll(async () => {
    await deleteTestUsers(USER_IDS)
  })

  it('stores only the hash of the token it hands out', async () => {
    const token = await sessions.issue(USER_ID, HOUR_MS)

    const rows = await sessionsOf(USER_ID)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.tokenHash).toBe(sha256(token))
    expect(rows[0]?.tokenHash).not.toBe(token)
    expect(rows[0]?.expiresAt.epochMilliseconds).toBeGreaterThan(Date.now())
  })

  it('resolves a live token to its own user with their role', async () => {
    await db.orm.public.User.where({ id: OTHER_USER_ID }).update({ role: 'ADMIN' })
    const token = await sessions.issue(USER_ID, HOUR_MS)
    const otherToken = await sessions.issue(OTHER_USER_ID, HOUR_MS)

    expect(await sessions.resolve(token)).toEqual({
      id: USER_ID,
      name: 'Session Test',
      email: 'session-9008@up.pt',
      role: 'USER',
    })
    expect(await sessions.resolve(otherToken)).toMatchObject({ id: OTHER_USER_ID, role: 'ADMIN' })
  })

  it('mints a distinct token for every session of a user', async () => {
    const first = await sessions.issue(USER_ID, HOUR_MS)
    const second = await sessions.issue(USER_ID, HOUR_MS)

    expect(first).not.toBe(second)
    expect(await sessionsOf(USER_ID)).toHaveLength(2)
    expect(await sessions.resolve(first)).toMatchObject({ id: USER_ID })
    expect(await sessions.resolve(second)).toMatchObject({ id: USER_ID })
  })

  it('resolves an unknown token to null', async () => {
    expect(await sessions.resolve('not-a-token-9008')).toBeNull()
  })

  it('rejects an expired token and sweeps its row without touching live sessions', async () => {
    const expired = await sessions.issue(USER_ID, -1_000)
    const live = await sessions.issue(USER_ID, HOUR_MS)
    expect(await sessionsOf(USER_ID)).toHaveLength(2)

    expect(await sessions.resolve(expired)).toBeNull()

    const remaining = await sessionsOf(USER_ID)
    expect(remaining.map((row) => row.tokenHash)).toEqual([sha256(live)])
    expect(await sessions.resolve(live)).toMatchObject({ id: USER_ID })
  })

  it('revokes only the session behind the token', async () => {
    const revoked = await sessions.issue(USER_ID, HOUR_MS)
    const kept = await sessions.issue(USER_ID, HOUR_MS)
    const otherUsers = await sessions.issue(OTHER_USER_ID, HOUR_MS)

    await sessions.revoke(revoked)

    expect(await sessions.resolve(revoked)).toBeNull()
    expect(await sessions.resolve(kept)).toMatchObject({ id: USER_ID })
    expect(await sessions.resolve(otherUsers)).toMatchObject({ id: OTHER_USER_ID })
  })

  it('revokes idempotently', async () => {
    const token = await sessions.issue(USER_ID, HOUR_MS)

    await sessions.revoke(token)
    await sessions.revoke(token)
    await sessions.revoke('not-a-token-9008')

    expect(await sessionsOf(USER_ID)).toHaveLength(0)
  })

  it('drops a user’s sessions when the user is deleted', async () => {
    const token = await sessions.issue(USER_ID, HOUR_MS)

    await deleteTestUsers([USER_ID])

    expect(await sessions.resolve(token)).toBeNull()
    expect(await sessionsOf(USER_ID)).toHaveLength(0)
  })
})
