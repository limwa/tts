import { describe, expect, it } from 'bun:test'

import { createSigarraDirectAuth } from '@/infrastructure/external/sigarra-direct-auth'
import { sigarraLogin } from '@/infrastructure/external/sigarra-login'
import { createSigarraScheduleSync } from '@/infrastructure/external/sigarra-schedule-sync'
import { createSigarraSession } from '@/infrastructure/external/sigarra-session'

/**
 * What the adapters put on the wire now that the `@tts/sigarra` SDK builds the
 * requests: URLs, headers, redirect handling and the status-code messages the
 * rest of the sync reports.
 */

type Call = { url: URL; init: RequestInit | undefined }

const headerOf = (call: Call, name: string) => new Headers(call.init?.headers).get(name)

const loginResponse = (cookie = 'SI_SECURITY=secret; Path=/') =>
  new Response(null, { status: 200, headers: { 'Set-Cookie': cookie } })

function recordingFetch(respond: (url: URL, calls: Call[]) => Response | Promise<Response>) {
  const calls: Call[] = []
  const stub = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof URL ? input : new URL(typeof input === 'string' ? input : input.url)
    calls.push({ url, init })
    return respond(url, calls)
  }) as typeof fetch

  return { stub, calls }
}

describe('sigarra sdk transport', () => {
  describe('login', () => {
    it('posts the credentials as a form with the browser User-Agent and without following redirects', async () => {
      const { stub, calls } = recordingFetch(() => loginResponse('SI_SESSION=a; Path=/'))

      await sigarraLogin({ username: 'up202000001', password: 'p&ss word', fetch: stub })

      expect(calls).toHaveLength(1)
      const [call] = calls
      expect(call!.url.toString()).toBe('https://sigarra.up.pt/feup/pt/vld_validacao.validacao')
      expect(call!.init?.method).toBe('POST')
      expect(call!.init?.redirect).toBe('manual')
      expect(headerOf(call!, 'content-type')).toBe('application/x-www-form-urlencoded')
      expect(headerOf(call!, 'user-agent')).toMatch(/^Mozilla\/5\.0 /)
      expect(new URLSearchParams(String(call!.init?.body)).get('p_pass')).toBe('p&ss word')
      expect(new URLSearchParams(String(call!.init?.body)).get('p_user')).toBe('up202000001')
    })

    it('joins every Set-Cookie into one Cookie header and requires SI_SECURITY', async () => {
      const both = new Response(null, { status: 200 })
      both.headers.append('Set-Cookie', 'SI_SESSION=a; Path=/; HttpOnly')
      both.headers.append('Set-Cookie', 'SI_SECURITY=b; Path=/; Secure')

      expect(
        await sigarraLogin({ username: 'u', password: 'p', fetch: (async () => both) as unknown as typeof fetch }),
      ).toBe('SI_SESSION=a; SI_SECURITY=b')
    })

    it('reads an error status as rejected credentials, as it did before the SDK', async () => {
      const { stub } = recordingFetch(() => new Response(null, { status: 500 }))

      expect(await sigarraLogin({ username: 'u', password: 'p', fetch: stub })).toBeNull()
    })

    it('lets transport failures through', async () => {
      const fetchImpl = (async () => {
        throw new Error('network down')
      }) as unknown as typeof fetch

      await expect(sigarraLogin({ username: 'u', password: 'p', fetch: fetchImpl })).rejects.toThrow('network down')
    })
  })

  describe('direct auth', () => {
    it('reads the profile of the signed-in student with the login cookie and browser User-Agent', async () => {
      const { stub, calls } = recordingFetch((url) =>
        url.pathname.endsWith('/vld_validacao.validacao') ? loginResponse() : Response.json({ nome: 'Ana Silva' }),
      )

      await createSigarraDirectAuth(stub).authenticate('up202012345', 'password')

      const profile = calls[1]!
      expect(profile.url.origin + profile.url.pathname).toBe('https://sigarra.up.pt/feup/pt/mob_fest_geral.perfil')
      expect(headerOf(profile, 'cookie')).toBe('SI_SECURITY=secret')
      expect(headerOf(profile, 'user-agent')).toMatch(/^Mozilla\/5\.0 /)
    })
  })

  describe('session', () => {
    it('reports the failing request and status once the retry after a 403 fails too', async () => {
      let logins = 0
      const { stub } = recordingFetch((url) => {
        if (url.pathname.endsWith('/vld_validacao.validacao')) return loginResponse(`SI_SECURITY=s${++logins}; Path=/`)
        return new Response(null, { status: 403 })
      })

      const session = createSigarraSession({ username: 'u', password: 'p', fetchImpl: stub })

      await expect(
        session.request('Sigarra schedule', (sigarra) =>
          sigarra.student.getSchedule({
            faculty: 'feup',
            language: 'pt',
            pv_codigo: '1',
            pv_semana_ini: '20260201',
            pv_semana_fim: '20260207',
          }),
        ),
      ).rejects.toThrow('Sigarra schedule returned 403')
      expect(logins).toBe(2)
    })

    it('sends the service-account cookie, the JSON Accept header and the browser User-Agent', async () => {
      const { stub, calls } = recordingFetch((url) =>
        url.pathname.endsWith('/vld_validacao.validacao') ? loginResponse() : Response.json({ horario: [] }),
      )

      const session = createSigarraSession({ username: 'u', password: 'p', fetchImpl: stub })
      await session.request('Sigarra schedule', (sigarra) =>
        sigarra.courseUnit.getSchedule({
          faculty: 'feup',
          language: 'pt',
          pv_ocorrencia_id: '587177',
          pv_semana_ini: '20260201',
          pv_semana_fim: '20260207',
        }),
      )

      const request = calls[1]!
      expect(request.url.pathname).toBe('/feup/pt/mob_hor_geral.ucurr')
      expect(Object.fromEntries(request.url.searchParams)).toEqual({
        pv_ocorrencia_id: '587177',
        pv_semana_ini: '20260201',
        pv_semana_fim: '20260207',
      })
      expect(headerOf(request, 'cookie')).toBe('SI_SECURITY=secret')
      expect(headerOf(request, 'accept')).toBe('application/json')
      expect(headerOf(request, 'user-agent')).toMatch(/^Mozilla\/5\.0 /)
    })
  })

  describe('calendar events', () => {
    const EVENTS =
      '/calendarios-api/api/v1/events/feup/student/202207150/?academic_year=2026' +
      '&pv_turma_ocorr=FEUP_587179_216294&pv_turma_ocorr=FEUP_587177_216294&period=1&period=2&lang=pt'

    it('asks Sigarra for exactly the events URL the schedule page embeds', async () => {
      const { stub, calls } = recordingFetch((url) => {
        if (url.pathname.endsWith('/vld_validacao.validacao')) return loginResponse()
        if (url.pathname.endsWith('/hor_geral.estudantes_view')) {
          return new Response(
            `<div data-evt-source-url="https://sigarra.up.pt${EVENTS.replaceAll('&', '&amp;')}"></div>`,
          )
        }
        return Response.json({ data: [] })
      })

      const sync = createSigarraScheduleSync({
        username: 'u',
        password: 'p',
        fetch: stub,
        source: 'calendar',
        now: () => new Date('2026-09-15T00:00:00Z'),
      })
      await sync.fetchEnrollments('up202207150')

      const embedded = new URL(`https://sigarra.up.pt${EVENTS}`)
      const requested = calls.at(-1)!.url
      expect(requested.pathname).toBe(embedded.pathname)
      expect([...requested.searchParams].sort()).toEqual([...embedded.searchParams].sort())
      expect(headerOf(calls.at(-1)!, 'cookie')).toBe('SI_SECURITY=secret')
    })
  })
})
