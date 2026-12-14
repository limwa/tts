import { normalizeNmec } from '@/core/auth/nmec'
import type { AuthUser } from '@/core/auth/user'
import type { SessionRepository } from '@/domain/ports/session.repository'
import type { UserRepository } from '@/domain/ports/user.repository'

export type DevLoginAsResult = { ok: true; token: string; user: AuthUser } | { ok: false; reason: 'unknown-user' }

/**
 * Dev-only login as a user that already exists in the database, with no
 * Sigarra check. It never creates an account: an NMEC with no row is refused,
 * so it can only reach users that a seed, a previous login or `users:set-role`
 * put there.
 *
 * Whether it is allowed at all is the caller's decision (`AuthConfig.devLoginAsEnabled`).
 * It must never be reachable in production — anyone who can call it becomes any
 * user, including an admin.
 */
export function createDevLoginAs(deps: { users: UserRepository; sessions: SessionRepository; sessionTtlMs: number }) {
  return async function devLoginAs(username: string): Promise<DevLoginAsResult> {
    const id = normalizeNmec(username)
    const user = id ? await deps.users.findById(id) : null
    if (!user) return { ok: false, reason: 'unknown-user' }

    const token = await deps.sessions.issue(user.id, deps.sessionTtlMs)
    return { ok: true, token, user }
  }
}
