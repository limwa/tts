import { describe, expect, it } from 'bun:test'

import type { UserRole } from '@/core/auth/user'
import { parseSetRoleArgs, setUserRole, type UserRoleStore } from '@/scripts/set-user-role-core'

type Row = { id: string; name: string; email: string; role: UserRole }

function createMemoryStore(rows: Row[] = []) {
  const table = new Map(rows.map((row) => [row.id, { ...row }]))
  let writes = 0
  const store: UserRoleStore = {
    findRole: async (id) => table.get(id)?.role ?? null,
    upsertRole: async (user) => {
      writes++
      const existing = table.get(user.id)
      table.set(user.id, existing ? { ...existing, role: user.role } : { ...user })
    },
  }
  return { store, table, writes: () => writes }
}

describe('parseSetRoleArgs', () => {
  it('reads nmec and role, normalising the up prefix and the role case', () => {
    expect(parseSetRoleArgs(['--nmec', 'up202008169', '--role', 'admin'])).toEqual({
      nmec: '202008169',
      role: 'ADMIN',
      name: undefined,
    })
  })

  it('accepts an optional name for a user that has to be created', () => {
    expect(parseSetRoleArgs(['--nmec', '202008169', '--role', 'USER', '--name', ' Ana Silva '])).toMatchObject({
      name: 'Ana Silva',
    })
  })

  it('rejects missing, malformed and unknown arguments', () => {
    expect(() => parseSetRoleArgs(['--role', 'ADMIN'])).toThrow('--nmec is required')
    expect(() => parseSetRoleArgs(['--nmec', '202008169'])).toThrow('--role is required')
    expect(() => parseSetRoleArgs(['--nmec', '2020', '--role', 'ADMIN'])).toThrow('9 digits')
    expect(() => parseSetRoleArgs(['--nmec', '202008169', '--role', 'ROOT'])).toThrow('USER, ADMIN, SUPERUSER')
    expect(() => parseSetRoleArgs(['--nmec'])).toThrow('--nmec expects a value')
    expect(() => parseSetRoleArgs(['--nmec', '202008169', '--role', 'ADMIN', '--force'])).toThrow('Unknown argument')
  })
})

describe('setUserRole', () => {
  const alice: Row = { id: '202300999', name: 'Alice Ferreira', email: 'alice@fe.up.pt', role: 'USER' }

  it('changes only the role of an existing user', async () => {
    const { store, table } = createMemoryStore([alice])

    const result = await setUserRole(store, { nmec: '202300999', role: 'ADMIN', name: 'Ignored' })

    expect(result).toEqual({ nmec: '202300999', role: 'ADMIN', previousRole: 'USER' })
    expect(table.get('202300999')).toEqual({ ...alice, role: 'ADMIN' })
  })

  it('creates a missing user with defaults', async () => {
    const { store, table } = createMemoryStore()

    const result = await setUserRole(store, { nmec: '202008169', role: 'ADMIN' })

    expect(result.previousRole).toBeNull()
    expect(table.get('202008169')).toEqual({
      id: '202008169',
      name: 'Student',
      email: '202008169@fe.up.pt',
      role: 'ADMIN',
    })
  })

  it('is idempotent: a second run writes nothing and changes nothing', async () => {
    const { store, table, writes } = createMemoryStore()
    const args = { nmec: '202008169', role: 'SUPERUSER' as const }

    await setUserRole(store, args)
    const afterFirst = structuredClone([...table.values()])
    const second = await setUserRole(store, args)

    expect(second.previousRole).toBe('SUPERUSER')
    expect(writes()).toBe(1)
    expect([...table.values()]).toEqual(afterFirst)
  })

  it('can demote as well as promote', async () => {
    const { store, table } = createMemoryStore([{ ...alice, role: 'ADMIN' }])

    await setUserRole(store, { nmec: '202300999', role: 'USER' })

    expect(table.get('202300999')?.role).toBe('USER')
  })
})
