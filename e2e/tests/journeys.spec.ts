// Logged-in user journeys from docs/all-issues-guide.md, "Issue I-4 — End-to-end smoke tests".
//
// They are declared through `journey`, which is `test.fixme` until `LOGIN_AVAILABLE`
// (support/login.ts) is flipped. They need the dev "sign in as seeded user" route (task 9009).
import { expect } from '@playwright/test'

import { BACKEND_URL } from '../support/env'
import { journey, loginAs } from '../support/login'

journey('student browses the seeded catalog', async ({ page }) => {
  await loginAs(page, 'student')

  // `db:seed:demo` loads 3 courses and 116 course units.
  const courses = await page.request.get(`${BACKEND_URL}/v1/courses`)
  expect(courses.status()).toBe(200)
  expect(await courses.json()).toHaveLength(3)

  const [firstCourse] = await courses.json()
  const units = await page.request.get(`${BACKEND_URL}/v1/courses/${firstCourse.id}/units`)
  expect(units.status()).toBe(200)
  expect((await units.json()).length).toBeGreaterThan(0)
})

journey('student: log in, view the schedule, create an exchange, log out', async ({ page }) => {
  await loginAs(page, 'student')

  await page.goto('/planner')
  await expect(page.getByText('Tens de iniciar sessão para poderes usar o Horário')).toBeHidden()
  // TODO(I-4): pick courses and assert the schedule grid shows their classes.

  await page.goto('/exchange')
  // TODO(I-4): create an exchange request and assert it appears in "my requests".

  // TODO(I-4): log out from the header profile menu and assert the sign-in prompt is back.
})

journey('admin: log in, open a period, approve an exchange, view statistics', async ({ page }) => {
  await loginAs(page, 'admin')

  await page.goto('/admin')
  // TODO(I-4): open an exchange period, approve a pending exchange and check the statistics dashboard.
})

journey('student submits an enrollment request and an admin approves it', async ({ page }) => {
  await loginAs(page, 'student')
  // TODO(I-4): submit an enrollment request, then loginAs(page, 'admin') and approve it.
})
