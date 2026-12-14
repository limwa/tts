import { afterAll, beforeEach, expect, it } from 'bun:test'

import { db } from '@/infrastructure/database/prisma'
import { createUserRepository } from '@/infrastructure/database/repositories/user.repository'

import { deleteTestUsers, describeDb } from './support/db-test-utils'

// Exercises the real Prisma implementation of the user repository: the
// first-login create, the refresh on later logins (which must not touch the
// role), and the lookup by id. Needs a seeded PostgreSQL database; run with
// `bun run test:db`.
const NEW_USER_ID = '900800001'
const CONCURRENT_USER_ID = '900800002'
const OTHER_USER_ID = '900800003'
const USER_IDS = [NEW_USER_ID, CONCURRENT_USER_ID, OTHER_USER_ID]

describeDb('user repository against the database', () => {
  const users = createUserRepository({ db })

  beforeEach(async () => {
    await deleteTestUsers(USER_IDS)
  })

  afterAll(async () => {
    await deleteTestUsers(USER_IDS)
  })

  it('creates the user on first login with the default role', async () => {
    const user = await users.upsertFromClaims({ nmec: NEW_USER_ID, name: 'Ada Lovelace', email: 'ada-9008@up.pt' })

    expect(user).toEqual({ id: NEW_USER_ID, name: 'Ada Lovelace', email: 'ada-9008@up.pt', role: 'USER' })
    expect(await users.findById(NEW_USER_ID)).toEqual(user)
  })

  it('refreshes name and email on a later login without duplicating the row', async () => {
    await users.upsertFromClaims({ nmec: NEW_USER_ID, name: 'Ada Lovelace', email: 'ada-9008@up.pt' })

    const refreshed = await users.upsertFromClaims({ nmec: NEW_USER_ID, name: 'Ada King', email: 'ada-new-9008@up.pt' })

    expect(refreshed).toEqual({ id: NEW_USER_ID, name: 'Ada King', email: 'ada-new-9008@up.pt', role: 'USER' })
    const rows = await db.orm.public.User.where({ id: NEW_USER_ID }).all()
    expect(rows).toHaveLength(1)
  })

  it('keeps the role a user was granted when they log in again', async () => {
    await users.upsertFromClaims({ nmec: NEW_USER_ID, name: 'Ada Lovelace', email: 'ada-9008@up.pt' })
    await db.orm.public.User.where({ id: NEW_USER_ID }).update({ role: 'ADMIN' })

    const refreshed = await users.upsertFromClaims({ nmec: NEW_USER_ID, name: 'Ada King', email: 'ada-9008@up.pt' })

    expect(refreshed.role).toBe('ADMIN')
    expect((await users.findById(NEW_USER_ID))?.role).toBe('ADMIN')
  })

  it('stores a missing email as null and can later fill it in', async () => {
    const first = await users.upsertFromClaims({ nmec: NEW_USER_ID, name: 'Ada Lovelace', email: null })
    expect(first.email).toBeNull()

    const second = await users.upsertFromClaims({ nmec: NEW_USER_ID, name: 'Ada Lovelace', email: 'ada-9008@up.pt' })
    expect(second.email).toBe('ada-9008@up.pt')
  })

  it('survives two simultaneous first logins for the same user', async () => {
    // No email on purpose: with one, the racing insert can trip the `email`
    // unique index instead of the primary key the upsert arbitrates on.
    const claims = { nmec: CONCURRENT_USER_ID, name: 'Grace Hopper', email: null }

    const results = await Promise.all([users.upsertFromClaims(claims), users.upsertFromClaims(claims)])

    expect(results[0]).toEqual(results[1])
    const rows = await db.orm.public.User.where({ id: CONCURRENT_USER_ID }).all()
    expect(rows).toHaveLength(1)
  })

  it('finds a user by id and returns null for an unknown id', async () => {
    await users.upsertFromClaims({ nmec: NEW_USER_ID, name: 'Ada Lovelace', email: 'ada-9008@up.pt' })
    await users.upsertFromClaims({ nmec: OTHER_USER_ID, name: 'Alan Turing', email: 'alan-9008@up.pt' })

    expect(await users.findById(OTHER_USER_ID)).toEqual({
      id: OTHER_USER_ID,
      name: 'Alan Turing',
      email: 'alan-9008@up.pt',
      role: 'USER',
    })
    expect(await users.findById('900899999')).toBeNull()
  })
})
