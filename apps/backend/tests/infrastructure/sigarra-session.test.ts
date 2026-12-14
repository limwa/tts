import { describe, expect, it } from 'bun:test'

import type { SigarraClient } from '@tts/sigarra'

import { createSigarraSession } from '@/infrastructure/external/sigarra-session'

// Any SDK call works here; the test only needs requests it can tell apart.
const getSchedule = (pvCodigo: string) => (sigarra: SigarraClient) =>
  sigarra.student.getSchedule({
    faculty: 'feup',
    language: 'pt',
    pv_codigo: pvCodigo,
    pv_semana_ini: '20260201',
    pv_semana_fim: '20260207',
  })

describe('sigarra session', () => {
  it('does not throw away a freshly refreshed cookie when a late 403 arrives', async () => {
    let logins = 0
    let releaseLate403 = () => {}
    const late403Gate = new Promise<void>((resolve) => {
      releaseLate403 = resolve
    })

    const stub = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof URL ? input : new URL(typeof input === 'string' ? input : input.url)
      const cookie = new Headers(init?.headers).get('cookie')
      const student = url.searchParams.get('pv_codigo')

      if (url.pathname.endsWith('/vld_validacao.validacao')) {
        logins++
        return new Response(null, {
          status: 200,
          headers: { 'Set-Cookie': `SI_SECURITY=secret-${logins}; Path=/` },
        })
      }

      if (cookie === 'SI_SECURITY=secret-1') {
        if (student === 'late') {
          await late403Gate
          return new Response(null, { status: 403 })
        }
        return new Response(null, { status: 403 })
      }

      return Response.json({ horario: [] })
    }) as typeof fetch

    const session = createSigarraSession({ username: 'up202000001', password: 'secret', fetchImpl: stub })

    const first = session.request('first', getSchedule('first'))
    const late = session.request('late', getSchedule('late'))

    await expect(first).resolves.toBeDefined()
    releaseLate403()
    await expect(late).resolves.toBeDefined()

    // One login for the first use, one for the expired session. The late 403
    // was sent with the old cookie, so it must not invalidate the new one.
    expect(logins).toBe(2)
  })
})
