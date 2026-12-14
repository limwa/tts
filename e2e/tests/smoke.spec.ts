import { expect, test } from '@playwright/test'

import { BACKEND_URL, FRONTEND_URL } from '../support/env'

test.describe('backend', () => {
  test('reports healthy', async ({ request }) => {
    const response = await request.get(`${BACKEND_URL}/health`)

    expect(response.status()).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })

  test('keeps the catalog behind a session', async ({ request }) => {
    for (const path of ['/v1/faculties', '/v1/courses']) {
      const response = await request.get(`${BACKEND_URL}${path}`)

      expect(response.status(), path).toBe(401)
      expect(await response.json()).toMatchObject({ code: 'unauthorized' })
    }
  })

  test('lets the frontend origin, and only it, make credentialed requests', async ({ request }) => {
    const allowed = await request.get(`${BACKEND_URL}/health`, { headers: { Origin: FRONTEND_URL } })
    expect(allowed.headers()['access-control-allow-origin']).toBe(FRONTEND_URL)
    expect(allowed.headers()['access-control-allow-credentials']).toBe('true')

    const other = await request.get(`${BACKEND_URL}/health`, { headers: { Origin: 'http://evil.example' } })
    expect(other.headers()['access-control-allow-origin']).toBeUndefined()
  })
})

test.describe('app shell', () => {
  test('opens on the planner and calls the backend it was built against', async ({ page }) => {
    const health = page.waitForResponse((response) => response.url() === `${BACKEND_URL}/health`)

    await page.goto('/')

    await expect(page).toHaveURL(/\/planner$/)
    await expect(page).toHaveTitle(/Horários/)
    expect((await health).status()).toBe(200)
  })

  test('navigates between the public pages from the header', async ({ page }) => {
    await page.goto('/')
    const nav = page.getByRole('navigation')

    await nav.getByText('Sobre', { exact: true }).click()
    await expect(page).toHaveURL(/\/about$/)
    await expect(page.getByText('O que é o TTS?', { exact: true }).filter({ visible: true })).toBeVisible()

    await nav.getByText('FAQs', { exact: true }).click()
    await expect(page).toHaveURL(/\/faqs$/)
    await expect(page.getByText(/^Perguntas mais frequentes$/i).filter({ visible: true })).toBeVisible()

    await nav.getByText('Horários', { exact: true }).click()
    await expect(page).toHaveURL(/\/planner$/)
  })

  test('serves the privacy policy', async ({ page }) => {
    await page.goto('/privacy-policy')

    await expect(page.getByRole('heading', { name: 'Privacy Policy', exact: true })).toBeVisible()
  })

  test('shows a way back from an unknown page', async ({ page }) => {
    await page.goto('/this-page-does-not-exist')

    await expect(page.getByRole('heading', { name: 'Página não encontrada' })).toBeVisible()
    await page.getByRole('link', { name: 'Voltar ao Horário' }).click()
    await expect(page).toHaveURL(/\/planner$/)
  })
})

test.describe('signed out', () => {
  test('the planner shows an empty week and asks for a sign-in', async ({ page }) => {
    await page.goto('/planner')

    for (const day of ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta']) {
      await expect(page.getByText(day, { exact: true })).toBeVisible()
    }
    await expect(page.getByText('Tens de iniciar sessão para poderes usar o Horário')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Entrar' }).first()).toBeVisible()
  })

  test('the exchange page asks for a sign-in', async ({ page }) => {
    await page.goto('/exchange')

    await expect(page.getByText('Tens de iniciar sessão para começares a trocar de turmas')).toBeVisible()
  })
})
