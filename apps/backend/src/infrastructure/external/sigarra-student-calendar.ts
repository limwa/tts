import type { Sigarra } from '@tts/sigarra'

import type { ScheduleEnrollment } from '@/domain/ports/schedule-sync'

/**
 * Sigarra's student schedule page renders the URL of the whole-semester
 * calendar in `data-evt-source-url`. That URL already carries the student's
 * classes as `pv_turma_ocorr=FEUP_<occurrence>_<class>`, so one page read plus
 * one events read replaces the 22 weekly calls to `mob_hor_geral.estudante`,
 * which took ~45 s and did not fit in the API's proxy timeout.
 *
 * The page (`student.getSchedulePage`) only renders the container when a period
 * is selected (`pv_periodos`); the URL it embeds still covers every period of
 * the academic year. The events read is `calendar.getStudentEvents`.
 */

const SIGARRA_HOST = 'sigarra.up.pt'

// Legacy kept only TP/PL sessions: the other lesson types may not carry a
// per-student class, or may carry a composed one ("1LEIC01+1LEIC02").
export const TRACKED_LESSON_TYPES: ReadonlySet<string> = new Set(['TP', 'PL'])

/** A parsed TP/PL event; untracked lesson types never reach this type. */
export type TrackedCalendarEvent = {
  /** The first instance of the lesson, as `YYYY-MM-DDTHH:mm:ss`. */
  start: string
  ucs: Array<{ id: number }>
  classes: Array<{ id: number; acronym: string }>
}

export type StudentCalendarSource = {
  /** The events URL from the page, with the student's class allow-list. */
  url: URL
  /** The same read as an SDK call for `calendar.getStudentEvents`. */
  request: Sigarra.GetStudentEventsCalendarRequest
  /** Query parameters of `url` beyond the ones `request` models, to send along unchanged. */
  extraQuery: Record<string, string[]>
  /** `${occurrenceId}:${classId}` pairs the student is enrolled in. */
  allowedClasses: ReadonlySet<string>
}

const EVENTS_PATH = /^\/calendarios-api\/api\/v1\/events\/([\w-]+)\/student\/([\w-]+)\/$/

const MODELED_QUERY = new Set(['academic_year', 'pv_turma_ocorr', 'period'])

/**
 * Takes the embedded events URL apart into the SDK's request. A URL of another
 * shape is out of contract; the caller treats it like a page without one.
 * Anything the request does not model is kept in `extraQuery`, so the call
 * still asks Sigarra the question the page asked.
 */
function toEventsRequest(
  url: URL,
): { request: Sigarra.GetStudentEventsCalendarRequest; extraQuery: Record<string, string[]> } | null {
  const path = url.pathname.match(EVENTS_PATH)
  if (!path) return null

  const academicYear = url.searchParams.get('academic_year')
  const periods = url.searchParams.getAll('period')
  if (!academicYear || ![academicYear, ...periods].every((value) => /^\d+$/.test(value))) return null

  const extraQuery: Record<string, string[]> = {}
  for (const key of new Set(url.searchParams.keys())) {
    if (!MODELED_QUERY.has(key)) extraQuery[key] = url.searchParams.getAll(key)
  }

  return {
    request: {
      faculty: path[1]!,
      nmec: path[2]!,
      academic_year: Number(academicYear),
      pv_turma_ocorr: url.searchParams.getAll('pv_turma_ocorr'),
      period: periods.map(Number),
    },
    extraQuery,
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function positiveInteger(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : Number.NaN
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed === '' ? null : trimmed
}

/**
 * Reads `data-evt-source-url` and its `pv_turma_ocorr` allow-list. A page
 * without the attribute or without a usable pair is out of contract, so the
 * caller can fall back instead of wiping the student's enrollments.
 */
export function parseStudentCalendarPage(html: string): StudentCalendarSource | null {
  const match = html.match(/data-evt-source-url=(?:"([^"]+)"|'([^']+)')/)
  const raw = match?.[1] ?? match?.[2]
  if (!raw) return null

  let url: URL
  try {
    url = new URL(raw.replaceAll('&amp;', '&'))
  } catch {
    return null
  }

  // The session sends the service account's cookies to this URL, so never
  // follow a link pointing anywhere but Sigarra.
  if (url.protocol !== 'https:' || url.hostname !== SIGARRA_HOST) return null

  const allowedClasses = new Set<string>()
  for (const entry of url.searchParams.getAll('pv_turma_ocorr')) {
    const parts = entry.split('_')
    if (parts.length !== 3) continue

    const occurrenceId = positiveInteger(parts[1])
    const classId = positiveInteger(parts[2])
    if (occurrenceId !== null && classId !== null) allowedClasses.add(`${occurrenceId}:${classId}`)
  }

  if (allowedClasses.size === 0) return null

  const events = toEventsRequest(url)
  return events && { url, allowedClasses, ...events }
}

/**
 * Validates the events payload defensively. A tracked event without a usable
 * start, course unit or class fails the whole sync: silently dropping it would
 * let a Sigarra contract change clear enrollments while the refresh reports
 * success. Untracked lesson types are skipped before those checks, because the
 * sync never consumes their class assignment.
 */
export function parseStudentCalendar(body: unknown): TrackedCalendarEvent[] {
  if (!isRecord(body) || !Array.isArray(body.data)) {
    throw new Error('Sigarra student calendar response has no data array')
  }

  const events: TrackedCalendarEvent[] = []
  for (const raw of body.data) {
    if (!isRecord(raw)) throw new Error('Sigarra student calendar event is not an object')

    const typology = isRecord(raw.typology) ? raw.typology : null
    const lessonType = nonEmptyString(typology?.acronym)
    if (!lessonType) throw new Error('Sigarra student calendar event has no lesson type')
    if (!TRACKED_LESSON_TYPES.has(lessonType)) continue

    const start = nonEmptyString(raw.start)
    if (!start || !/^\d{4}-\d{2}-\d{2}/.test(start)) {
      throw new Error(`Sigarra ${lessonType} calendar event has no usable start date`)
    }

    if (!Array.isArray(raw.ucs) || raw.ucs.length === 0) {
      throw new Error(`Sigarra ${lessonType} calendar event has no course units`)
    }
    const ucs = raw.ucs.map((uc) => {
      if (!isRecord(uc)) throw new Error(`Sigarra ${lessonType} calendar event has a malformed course unit`)
      const id = positiveInteger(uc.sigarra_id)
      if (id === null) throw new Error(`Sigarra ${lessonType} calendar event has a course unit without an id`)
      return { id }
    })

    if (!Array.isArray(raw.classes) || raw.classes.length === 0) {
      throw new Error(`Sigarra ${lessonType} calendar event has no classes`)
    }
    const classes = raw.classes.map((classRow) => {
      if (!isRecord(classRow)) throw new Error(`Sigarra ${lessonType} calendar event has a malformed class`)
      const id = positiveInteger(classRow.sigarra_id)
      const acronym = nonEmptyString(classRow.acronym)
      if (id === null || !acronym) {
        throw new Error(`Sigarra ${lessonType} calendar event has a class without an id or acronym`)
      }
      return { id, acronym }
    })

    events.push({ start, ucs, classes })
  }

  return events
}

/**
 * Maps the parsed calendar events onto the same class assignments the weekly
 * walk produces. Only events in `semester` are kept, because the calendar URL
 * covers both semesters of the academic year.
 */
export function toScheduleEnrollments(
  events: readonly TrackedCalendarEvent[],
  semester: { academicYear: number; firstDay: Date; lastDay: Date },
  allowedClasses: ReadonlySet<string>,
): ScheduleEnrollment[] {
  // The calendar URL covers both semesters of the academic year. Keep the
  // semester in session; `until` is exclusive because the day after `lastDay`
  // starts the next semester.
  const from = semester.firstDay.toISOString().slice(0, 10)
  const until = new Date(semester.lastDay.getTime() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  const unique = new Map<string, ScheduleEnrollment>()
  for (const event of events) {
    const day = event.start.slice(0, 10)
    if (day < from || day >= until) continue

    for (const uc of event.ucs) {
      const isStudentClass = event.classes.some((classRow) => allowedClasses.has(`${uc.id}:${classRow.id}`))
      if (!isStudentClass) continue

      // Sigarra reports a shared lesson as a composed class
      // ("1LEIC01+1LEIC02"). The weekly endpoint returns that whole string and
      // the existing sync keeps its first component, so the calendar path takes
      // the first class too. `classes[]` is ordered like the composed string;
      // the fixture test pins that order. A silent reorder between the two
      // Sigarra modules would pick a different composed class.
      const className = event.classes[0]!.acronym
      unique.set(`${uc.id}:${className}`, {
        occurrenceId: uc.id,
        occurrenceYear: semester.academicYear,
        className,
      })
    }
  }

  return [...unique.values()]
}
