// Grant a role to a user without wiping the database. `db:seed:demo` is the only
// other way to become an admin locally, and it truncates every table; this
// touches one row.
//
// It creates the user if there is none (name defaults to `Student`, email to
// `<nmec>@fe.up.pt`; the first real login refreshes both) and otherwise changes
// only `role`. Running it twice with the same arguments is a no-op. It runs
// against any DATABASE_URL, so check which database `.env` points at.
//
// Run: bun run users:set-role --nmec 202012345 --role ADMIN

import { pathToFileURL } from 'node:url'
import { db } from '@/infrastructure/database/prisma'
import { parseSetRoleArgs, setUserRole, type UserRoleStore } from './set-user-role-core'

function createDbUserRoleStore(): UserRoleStore {
  return {
    async findRole(id) {
      const row = await db.orm.public.User.where({ id }).first()
      return row ? row.role : null
    },
    async upsertRole({ id, name, email, role }) {
      await db.orm.public.User.upsert({
        create: { id, name, email, role },
        update: { role },
      })
    },
  }
}

async function main(): Promise<void> {
  const args = parseSetRoleArgs(process.argv.slice(2))
  const result = await setUserRole(createDbUserRoleStore(), args)

  if (result.previousRole === null) {
    console.log(`Created user ${result.nmec} with role ${result.role}.`)
  } else if (result.previousRole === result.role) {
    console.log(`User ${result.nmec} already has role ${result.role}; nothing to do.`)
  } else {
    console.log(`User ${result.nmec}: role ${result.previousRole} -> ${result.role}.`)
  }
}

const isMain =
  'Bun' in globalThis
    ? (import.meta as { main?: boolean }).main === true
    : import.meta.url === pathToFileURL(process.argv[1] ?? '').href

if (isMain) {
  try {
    await main()
  } finally {
    await db.close()
  }
}
