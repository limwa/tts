import type { Page } from '@playwright/test'
import { test } from '@playwright/test'

/**
 * Flip to `true` once the dev-only "sign in as a seeded user" backend route
 * (task 9009, separate PR) is merged and `loginAs` below is implemented. Every
 * logged-in journey is declared through `journey`, so this is the only change
 * needed to enable them.
 *
 * `POST /v1/auth/dev-login` cannot be used meanwhile: it validates against the
 * live Sigarra with real credentials, which the suite must never use.
 */
export const LOGIN_AVAILABLE = false

export type SeededRole = 'student' | 'admin'

/** Signs the browser in as a seeded demo user. The single login seam for all journeys. */
export const loginAs = async (_page: Page, _role: SeededRole): Promise<void> => {
  throw new Error('loginAs is not implemented yet: waiting for the dev "sign in as seeded user" route (task 9009).')
}

/** `test` when login works, `test.fixme` (reported as skipped) until then. */
export const journey = LOGIN_AVAILABLE ? test : test.fixme
