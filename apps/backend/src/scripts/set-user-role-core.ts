// Argument parsing and the role change itself for `users:set-role` (the runnable
// entry is set-user-role.ts). Kept free of Postgres so the rules can be tested
// with an in-memory store.

import { normalizeNmec } from '@/core/auth/nmec'
import type { UserRole } from '@/core/auth/user'

export const USER_ROLES: readonly UserRole[] = ['USER', 'ADMIN', 'SUPERUSER']

export const USAGE =
  'Usage: bun run users:set-role --nmec <up202012345|202012345> --role <USER|ADMIN|SUPERUSER> [--name <name>]'

export type SetRoleArgs = {
  nmec: string
  role: UserRole
  /** Display name for a user that has to be created; ignored for an existing one. */
  name?: string
}

export type UserRoleStore = {
  /** The user's current role, or `null` when there is no such user. */
  findRole(id: string): Promise<UserRole | null>
  /** Create the user, or set `role` on the existing row without touching its other fields. */
  upsertRole(user: { id: string; name: string; email: string; role: UserRole }): Promise<void>
}

export type SetRoleResult = {
  nmec: string
  role: UserRole
  /** `null` when the user did not exist and was created. */
  previousRole: UserRole | null
}

const isUserRole = (value: string): value is UserRole => (USER_ROLES as readonly string[]).includes(value)

export function parseSetRoleArgs(argv: readonly string[]): SetRoleArgs {
  let nmec: string | undefined
  let role: string | undefined
  let name: string | undefined

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]!
    const next = () => {
      const value = argv[++index]
      if (value === undefined) throw new Error(`${arg} expects a value\n${USAGE}`)
      return value
    }

    switch (arg) {
      case '--nmec':
        nmec = next()
        break
      case '--role':
        role = next().toUpperCase()
        break
      case '--name':
        name = next().trim() || undefined
        break
      default:
        throw new Error(`Unknown argument "${arg}"\n${USAGE}`)
    }
  }

  if (nmec === undefined) throw new Error(`--nmec is required\n${USAGE}`)
  if (role === undefined) throw new Error(`--role is required\n${USAGE}`)

  const id = normalizeNmec(nmec)
  if (!/^[0-9]{9}$/.test(id)) throw new Error(`--nmec must be 9 digits, optionally prefixed with "up" (got "${nmec}")`)
  if (!isUserRole(role)) throw new Error(`--role must be one of ${USER_ROLES.join(', ')} (got "${role}")`)

  return { nmec: id, role, name }
}

/**
 * Give `nmec` the requested role, creating the user when there is none. Safe to
 * repeat: running it again with the same arguments leaves the same row, and an
 * existing user keeps its name and email.
 */
export async function setUserRole(store: UserRoleStore, args: SetRoleArgs): Promise<SetRoleResult> {
  const previousRole = await store.findRole(args.nmec)

  if (previousRole !== args.role) {
    await store.upsertRole({
      id: args.nmec,
      name: args.name ?? 'Student',
      email: `${args.nmec}@fe.up.pt`,
      role: args.role,
    })
  }

  return { nmec: args.nmec, role: args.role, previousRole }
}
