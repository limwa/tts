import { afterAll, beforeAll, describe, expect, it } from 'bun:test'

import { db } from '@/infrastructure/database/prisma'
import { createAdminRepository } from '@/infrastructure/database/repositories/prisma-admin.repository'

import {
  createTestCourse,
  createTestOccurrence,
  createTestUsers,
  deleteTestCourses,
  deleteTestUsers,
  describeDb,
} from './support/db-test-utils'

// Exercises the real Prisma implementation of the admin scope repository: the
// scope comes only from AdminCourse / AdminOccurrence, occurrences match on
// (id, year) because Sigarra reuses ids across years, and results come back
// ordered. Needs a seeded PostgreSQL database; run with `bun run test:db`.
const SCOPED_ADMIN_ID = '900800031'
const WIDE_ADMIN_ID = '900800032'
const EMPTY_ADMIN_ID = '900800033'
const COURSE_ONLY_ADMIN_ID = '900800034'
const OCCURRENCE_ONLY_ADMIN_ID = '900800035'
const USER_IDS = [SCOPED_ADMIN_ID, WIDE_ADMIN_ID, EMPTY_ADMIN_ID, COURSE_ONLY_ADMIN_ID, OCCURRENCE_ONLY_ADMIN_ID]

// Course ids ascend while acronyms descend, so ordering by acronym is
// distinguishable from ordering by id or insertion.
const COURSE_ZULU = { id: 900800031, acronym: 'T9008-ZULU' }
const COURSE_ALFA = { id: 900800032, acronym: 'T9008-ALFA' }
const COURSE_MIKE = { id: 900800033, acronym: 'T9008-MIKE' }
const COURSE_IDS = [COURSE_ZULU.id, COURSE_ALFA.id, COURSE_MIKE.id]

const OLD_YEAR = 1901
const NEW_YEAR = 1902
const SHARED_ID = 900800031
const OTHER_ID = 900800032
const LATE_ID = 900800033
const OUT_OF_SCOPE_ID = 900800034
const UNSCOPED_IN_COURSE_ID = 900800035

const units = {
  shared: { acronym: 'T9008SH', name: 'Shared unit', courseUnitYear: 2 },
  sharedNew: { acronym: 'T9008SN', name: 'Shared unit, later year', courseUnitYear: 2 },
  other: { acronym: 'T9008OT', name: 'Other unit', courseUnitYear: 3 },
  late: { acronym: 'T9008LT', name: 'Late unit', courseUnitYear: 1 },
  outOfScope: { acronym: 'T9008OS', name: 'Out of scope unit', courseUnitYear: 4 },
  unscoped: { acronym: 'T9008UN', name: 'Unscoped unit', courseUnitYear: 5 },
}

describeDb('admin repository against the database', () => {
  const admins = createAdminRepository({ db })
  const unitIds: Record<keyof typeof units, number> = {
    shared: 0,
    sharedNew: 0,
    other: 0,
    late: 0,
    outOfScope: 0,
    unscoped: 0,
  }

  beforeAll(async () => {
    await deleteTestUsers(USER_IDS)
    await deleteTestCourses(COURSE_IDS)

    await createTestUsers(USER_IDS.map((id) => ({ id, name: `Admin Scope Test ${id}` })))
    for (const course of [COURSE_ZULU, COURSE_ALFA, COURSE_MIKE]) await createTestCourse(course)
    const faculty = await db.orm.public.Faculty.select('acronym').first()
    if (!faculty) throw new Error('Run `bun run db:seed:demo` before the database tests')
    await db.orm.public.FacultyCourse.create({ facultyId: faculty.acronym, courseId: COURSE_ZULU.id })

    // The same Sigarra id in two academic years, plus siblings in the first.
    unitIds.shared = await createTestOccurrence({
      id: SHARED_ID,
      year: OLD_YEAR,
      courseId: COURSE_ZULU.id,
      unit: units.shared,
      semester: 1,
      ects: 6,
    })
    unitIds.sharedNew = await createTestOccurrence({
      id: SHARED_ID,
      year: NEW_YEAR,
      courseId: COURSE_ZULU.id,
      unit: units.sharedNew,
      semester: 2,
      ects: 7.5,
    })
    unitIds.other = await createTestOccurrence({
      id: OTHER_ID,
      year: OLD_YEAR,
      courseId: COURSE_ALFA.id,
      unit: units.other,
    })
    unitIds.late = await createTestOccurrence({
      id: LATE_ID,
      year: OLD_YEAR,
      courseId: COURSE_ALFA.id,
      unit: units.late,
    })
    unitIds.outOfScope = await createTestOccurrence({
      id: OUT_OF_SCOPE_ID,
      year: OLD_YEAR,
      courseId: COURSE_MIKE.id,
      unit: units.outOfScope,
    })
    unitIds.unscoped = await createTestOccurrence({
      id: UNSCOPED_IN_COURSE_ID,
      year: OLD_YEAR,
      courseId: COURSE_ALFA.id,
      unit: units.unscoped,
    })

    await db.orm.public.AdminCourse.createAll([
      { userId: SCOPED_ADMIN_ID, courseId: COURSE_ZULU.id },
      { userId: WIDE_ADMIN_ID, courseId: COURSE_ZULU.id },
      { userId: WIDE_ADMIN_ID, courseId: COURSE_ALFA.id },
      { userId: COURSE_ONLY_ADMIN_ID, courseId: COURSE_MIKE.id },
    ])
    // The scoped admin owns only the old-year occurrence of the shared id; the
    // wide admin owns both years of it, plus two more.
    await db.orm.public.AdminOccurrence.createAll([
      { userId: SCOPED_ADMIN_ID, occurrenceId: SHARED_ID, occurrenceYear: OLD_YEAR },
      { userId: WIDE_ADMIN_ID, occurrenceId: LATE_ID, occurrenceYear: OLD_YEAR },
      { userId: WIDE_ADMIN_ID, occurrenceId: SHARED_ID, occurrenceYear: NEW_YEAR },
      { userId: WIDE_ADMIN_ID, occurrenceId: SHARED_ID, occurrenceYear: OLD_YEAR },
      { userId: WIDE_ADMIN_ID, occurrenceId: OTHER_ID, occurrenceYear: OLD_YEAR },
      { userId: OCCURRENCE_ONLY_ADMIN_ID, occurrenceId: OUT_OF_SCOPE_ID, occurrenceYear: OLD_YEAR },
    ])
  })

  afterAll(async () => {
    await deleteTestUsers(USER_IDS)
    await deleteTestCourses(COURSE_IDS)
  })

  describe('findCoursesByAdmin', () => {
    it('returns only the courses in the admin scope', async () => {
      const courses = await admins.findCoursesByAdmin(SCOPED_ADMIN_ID)

      expect(courses.map((course) => course.id)).toEqual([COURSE_ZULU.id])
    })

    it('orders courses by acronym and attaches their faculties', async () => {
      const courses = await admins.findCoursesByAdmin(WIDE_ADMIN_ID)

      expect(courses.map((course) => course.acronym)).toEqual([COURSE_ALFA.acronym, COURSE_ZULU.acronym])
      const [alfa, zulu] = courses
      expect(alfa?.faculties).toEqual([])
      expect(zulu?.faculties).toHaveLength(1)
    })

    it('does not derive course scope from occurrence scope', async () => {
      // This admin owns an occurrence of COURSE_MIKE but has no AdminCourse row.
      expect(await admins.findCoursesByAdmin(OCCURRENCE_ONLY_ADMIN_ID)).toEqual([])
    })

    it('returns an empty list for an admin with no scope', async () => {
      expect(await admins.findCoursesByAdmin(EMPTY_ADMIN_ID)).toEqual([])
      expect(await admins.findCoursesByAdmin('900899999')).toEqual([])
    })
  })

  describe('findOccurrencesByAdmin', () => {
    it('matches the scope on (id, year), not on the id alone', async () => {
      const occurrences = await admins.findOccurrencesByAdmin(SCOPED_ADMIN_ID)

      expect(occurrences.map((occurrence) => [occurrence.id, occurrence.year])).toEqual([[SHARED_ID, OLD_YEAR]])
    })

    it('orders by year (newest first), then id', async () => {
      const occurrences = await admins.findOccurrencesByAdmin(WIDE_ADMIN_ID)

      expect(occurrences.map((occurrence) => [occurrence.id, occurrence.year])).toEqual([
        [SHARED_ID, NEW_YEAR],
        [SHARED_ID, OLD_YEAR],
        [OTHER_ID, OLD_YEAR],
        [LATE_ID, OLD_YEAR],
      ])
    })

    it('joins each occurrence to its own course unit', async () => {
      const occurrences = await admins.findOccurrencesByAdmin(WIDE_ADMIN_ID)

      expect(occurrences[0]).toEqual({
        id: SHARED_ID,
        courseUnitId: unitIds.sharedNew,
        courseId: COURSE_ZULU.id,
        year: NEW_YEAR,
        semester: 2,
        ects: 7.5,
        url: `https://sigarra.up.pt/test/occurrence/${SHARED_ID}/${NEW_YEAR}`,
        hash: '',
        acronym: units.sharedNew.acronym,
        name: units.sharedNew.name,
        courseUnitYear: 2,
      })
      const other = occurrences.find((occurrence) => occurrence.id === OTHER_ID)
      expect(other).toMatchObject({
        courseUnitId: unitIds.other,
        acronym: units.other.acronym,
        name: units.other.name,
        courseUnitYear: 3,
        semester: 1,
        ects: 6,
      })
    })

    it('does not derive occurrence scope from course scope', async () => {
      // This admin owns COURSE_MIKE, which has an occurrence, but no AdminOccurrence row.
      expect(await admins.findOccurrencesByAdmin(COURSE_ONLY_ADMIN_ID)).toEqual([])
    })

    it('leaves out occurrences with no AdminOccurrence row, even inside an administered course', async () => {
      // The wide admin administers COURSE_ALFA, which also holds UNSCOPED_IN_COURSE_ID.
      const occurrences = await admins.findOccurrencesByAdmin(WIDE_ADMIN_ID)

      expect(occurrences.map((occurrence) => occurrence.id)).not.toContain(UNSCOPED_IN_COURSE_ID)
      expect(occurrences.map((occurrence) => occurrence.id)).not.toContain(OUT_OF_SCOPE_ID)
    })

    it('serves an occurrence in a course the admin does not administer', async () => {
      expect(await admins.findOccurrencesByAdmin(OCCURRENCE_ONLY_ADMIN_ID)).toMatchObject([{ id: OUT_OF_SCOPE_ID }])
    })

    it('returns an empty list for an admin with no scope', async () => {
      expect(await admins.findOccurrencesByAdmin(EMPTY_ADMIN_ID)).toEqual([])
    })
  })

  describe('hasCourseScope', () => {
    it('is true only for a course the user has an AdminCourse row for', async () => {
      expect(await admins.hasCourseScope(SCOPED_ADMIN_ID, COURSE_ZULU.id)).toBe(true)
      expect(await admins.hasCourseScope(SCOPED_ADMIN_ID, COURSE_ALFA.id)).toBe(false)
      expect(await admins.hasCourseScope(WIDE_ADMIN_ID, COURSE_ALFA.id)).toBe(true)
      expect(await admins.hasCourseScope(WIDE_ADMIN_ID, COURSE_MIKE.id)).toBe(false)
      expect(await admins.hasCourseScope(EMPTY_ADMIN_ID, COURSE_ZULU.id)).toBe(false)
    })
  })

  describe('hasOccurrenceScope', () => {
    it('is true only for the exact (occurrence, year) the user has a row for', async () => {
      expect(await admins.hasOccurrenceScope(SCOPED_ADMIN_ID, SHARED_ID, OLD_YEAR)).toBe(true)
      expect(await admins.hasOccurrenceScope(SCOPED_ADMIN_ID, SHARED_ID, NEW_YEAR)).toBe(false)
      expect(await admins.hasOccurrenceScope(SCOPED_ADMIN_ID, OTHER_ID, OLD_YEAR)).toBe(false)
      expect(await admins.hasOccurrenceScope(WIDE_ADMIN_ID, SHARED_ID, NEW_YEAR)).toBe(true)
      expect(await admins.hasOccurrenceScope(EMPTY_ADMIN_ID, SHARED_ID, OLD_YEAR)).toBe(false)
    })

    it('does not grant occurrence scope through course scope', async () => {
      expect(await admins.hasCourseScope(SCOPED_ADMIN_ID, COURSE_ZULU.id)).toBe(true)
      expect(await admins.hasOccurrenceScope(SCOPED_ADMIN_ID, SHARED_ID, NEW_YEAR)).toBe(false)
    })
  })
})
