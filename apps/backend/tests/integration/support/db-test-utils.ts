import { describe } from 'bun:test'

import { db } from '@/infrastructure/database/prisma'

// Shared plumbing for the Postgres-backed repository suites under
// `tests/integration`.
//
// These tests need a seeded database (`bun run db:seed:demo`) and are opt-in,
// so the default `bun run test` stays database-free. `bun run test:db` sets
// `RUN_DB_TESTS=1`; without it every suite here is reported as skipped, and a
// notice says so (a bare "N skip" does not).
export const RUN_DB_TESTS = process.env.RUN_DB_TESTS === '1'
export const describeDb = RUN_DB_TESTS ? describe : describe.skip

// Bun never fires `process.on('exit')` in `bun test`, so the notice cannot
// follow the summary. This module loads once per run, so the first integration
// file to import it prints the notice.
if (!RUN_DB_TESTS) {
  console.warn(
    '\nNOTE: database suites (tests/integration) are SKIPPED, so the "skip" count below is those suites. ' +
      'Seed first (`bun run db:seed:demo`), then run `bun run test:db` (or `bun run test:db:coverage`).\n',
  )
}

export type OccurrenceKey = { id: number; year: number }

/**
 * Occurrences from the seeded catalog, one per Sigarra id so a test never gets
 * two rows that differ only by year (which would make "pick two occurrences"
 * flaky). Fails loudly when the database is not seeded instead of letting the
 * suite pass vacuously.
 */
export async function listOccurrences(limit = 2): Promise<OccurrenceKey[]> {
  const occurrences = await db.orm.public.Occurrence.select('id', 'year')
    .orderBy([(occurrence) => occurrence.id.asc(), (occurrence) => occurrence.year.asc()])
    .all()

  const seen = new Set<number>()
  const picked: OccurrenceKey[] = []
  for (const occurrence of occurrences) {
    if (seen.has(occurrence.id)) continue
    seen.add(occurrence.id)
    picked.push({ id: occurrence.id, year: occurrence.year })
    if (picked.length === limit) break
  }

  if (picked.length < limit) throw new Error('Run `bun run db:seed:demo` before the database tests')
  return picked
}

export type OccurrenceRow = OccurrenceKey & { courseId: number }

/**
 * Every occurrence row, including the same Sigarra id in different years.
 * Use this when the test must match a query that fans out over occurrence
 * rows (e.g. opening a course period); `listOccurrenceDetails` dedupes by id.
 */
export async function listOccurrenceRows(): Promise<OccurrenceRow[]> {
  return db.orm.public.Occurrence.select('id', 'year', 'courseId')
    .orderBy([(occurrence) => occurrence.id.asc(), (occurrence) => occurrence.year.asc()])
    .all()
}

export type OccurrenceDetails = OccurrenceKey & {
  courseId: number
  courseUnitId: number
  courseUnitYear: number
}

/**
 * Occurrence rows joined with the values the admin filters compare: the course
 * and the course unit's curricular year. One row per Sigarra id, same rule as
 * `listOccurrences`. Deduped by id — use `listOccurrenceRows` when every
 * `(id, year)` row matters.
 */
export async function listOccurrenceDetails(): Promise<OccurrenceDetails[]> {
  const occurrences = await db.orm.public.Occurrence.include('courseUnit', (unit) => unit.select('courseUnitYear'))
    .orderBy([(occurrence) => occurrence.id.asc(), (occurrence) => occurrence.year.asc()])
    .all()

  const seen = new Set<number>()
  const picked: OccurrenceDetails[] = []
  for (const occurrence of occurrences) {
    if (seen.has(occurrence.id)) continue
    seen.add(occurrence.id)

    const courseUnitYear = occurrence.courseUnit?.courseUnitYear
    if (courseUnitYear === undefined) {
      throw new Error(`Occurrence ${occurrence.id}:${occurrence.year} has no course unit`)
    }

    picked.push({
      id: occurrence.id,
      year: occurrence.year,
      courseId: occurrence.courseId,
      courseUnitId: occurrence.courseUnitId,
      courseUnitYear,
    })
  }
  return picked
}

export type ClassRow = { id: number; occurrenceId: number; occurrenceYear: number; name: string }

/** Every class in the catalog, ordered by id. */
export async function listClasses(): Promise<ClassRow[]> {
  return db.orm.public.Class.select('id', 'occurrenceId', 'occurrenceYear', 'name')
    .orderBy((classRow) => classRow.id.asc())
    .all()
}

/** Rows for the `User` table; tests use unique ids they delete in `afterAll`. */
export async function createTestUsers(
  users: Array<{ id: string; name: string; email?: string | null }>,
): Promise<void> {
  await db.orm.public.User.createAll(users.map((user) => ({ id: user.id, name: user.name, email: user.email ?? null })))
}

/**
 * Deletes users by id. Callers must remove their dependent rows first: the
 * request/user foreign keys are `Restrict`, not `Cascade`.
 */
export async function deleteTestUsers(ids: string[]): Promise<void> {
  if (ids.length === 0) return
  await db.orm.public.User.where((user) => user.id.in(ids)).deleteAll()
}

export type TestCourseInput = { id: number; acronym: string; name?: string; year?: number }

/** A course row the test owns; pair with `deleteTestCourses` in `afterAll`. */
export async function createTestCourse(input: TestCourseInput): Promise<void> {
  await db.orm.public.Course.create({
    id: input.id,
    acronym: input.acronym,
    name: input.name ?? `${input.acronym} test course`,
    courseType: 'L',
    year: input.year ?? 1900,
    url: `https://sigarra.up.pt/test/${input.id}`,
  })
}

export type TestOccurrenceInput = {
  id: number
  year: number
  courseId: number
  /** Distinct per `(year, courseId, semester)`: the occurrence unique key. */
  unit: { acronym: string; name: string; courseUnitYear: number }
  semester?: 1 | 2
  ects?: number
}

/**
 * Creates a course unit and one occurrence of it in a test-owned course, and
 * returns the course unit id. Every call makes a fresh unit, so two occurrences
 * of the same academic year never collide on the occurrence unique key.
 */
export async function createTestOccurrence(input: TestOccurrenceInput): Promise<number> {
  const unit = await db.orm.public.CourseUnit.create({ courseId: input.courseId, ...input.unit })
  await db.orm.public.Occurrence.create({
    id: input.id,
    year: input.year,
    courseUnitId: unit.id,
    courseId: input.courseId,
    semester: input.semester ?? 1,
    ects: input.ects ?? 6,
    url: `https://sigarra.up.pt/test/occurrence/${input.id}/${input.year}`,
  })
  return unit.id
}

/**
 * Deletes test-owned courses with everything under them. `Class` has no
 * cascade from `Occurrence`, so classes go first (their enrollments cascade);
 * the course then takes its units, occurrences, periods and admin links along.
 */
export async function deleteTestCourses(courseIds: number[]): Promise<void> {
  if (courseIds.length === 0) return
  const occurrences = await db.orm.public.Occurrence.where((occurrence) => occurrence.courseId.in(courseIds))
    .select('id', 'year')
    .all()
  for (const occurrence of occurrences) {
    await db.orm.public.Class.where({ occurrenceId: occurrence.id, occurrenceYear: occurrence.year }).deleteAll()
  }
  await db.orm.public.Course.where((course) => course.id.in(courseIds)).deleteAll()
}
