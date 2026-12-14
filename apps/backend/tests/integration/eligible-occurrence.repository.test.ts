import { afterAll, beforeAll, expect, it } from 'bun:test'
import { Temporal } from 'temporal-polyfill'

import { db } from '@/infrastructure/database/prisma'
import { createEligibleOccurrenceRepository } from '@/infrastructure/database/repositories/prisma-eligible-occurrence.repository'

import {
  createTestCourse,
  createTestOccurrence,
  createTestUsers,
  deleteTestCourses,
  deleteTestUsers,
  describeDb,
} from './support/db-test-utils'

// Exercises the real Prisma implementation of the eligible-occurrence
// repository: an occurrence is eligible when the student is enrolled in one of
// its classes AND an exchange period for the same (id, year) is open now. Needs
// a seeded PostgreSQL database; run with `bun run test:db`.
const STUDENT_ID = '900800041'
const OTHER_STUDENT_ID = '900800042'
const NO_ENROLLMENT_STUDENT_ID = '900800043'
const USER_IDS = [STUDENT_ID, OTHER_STUDENT_ID, NO_ENROLLMENT_STUDENT_ID]
const COURSE_ID = 900800041
const TEST_YEAR = 1902
const NEWER_YEAR = 1903
const OTHER_YEAR = 1904
const DAY_MS = 24 * 60 * 60 * 1000

// Occurrence ids, named for the case each one pins down.
const OPEN_ID = 900800041
const OPEN_TWICE_ID = 900800042
const OPEN_TIE_ID = 900800043
const EXPIRED_ID = 900800044
const FUTURE_ID = 900800045
const NO_PERIOD_ID = 900800046
const NOT_ENROLLED_ID = 900800047
const OTHER_YEAR_ID = 900800048

const instantFrom = (offsetMs: number) => Temporal.Instant.fromEpochMilliseconds(Date.now() + offsetMs)

describeDb('eligible occurrence repository against the database', () => {
  const eligible = createEligibleOccurrenceRepository({ db })
  const unitIds = new Map<string, number>()

  const unit = (acronym: string, courseUnitYear: number) => ({ acronym, name: `${acronym} unit`, courseUnitYear })

  const enroll = async (userId: string, occurrenceId: number, year: number, classNames: string[]) => {
    for (const name of classNames) {
      const created = await db.orm.public.Class.create({ occurrenceId, occurrenceYear: year, name })
      await db.orm.public.Enrollment.create({ userId, classId: created.id })
    }
  }

  const openPeriod = (occurrenceId: number, year: number, startOffsetMs = -DAY_MS, endOffsetMs = DAY_MS) =>
    db.orm.public.ExchangePeriod.create({
      occurrenceId,
      occurrenceYear: year,
      startsAt: instantFrom(startOffsetMs),
      endsAt: instantFrom(endOffsetMs),
    })

  const addOccurrence = async (id: number, year: number, acronym: string, courseUnitYear: number) => {
    unitIds.set(
      `${id}:${year}`,
      await createTestOccurrence({ id, year, courseId: COURSE_ID, unit: unit(acronym, courseUnitYear) }),
    )
  }

  beforeAll(async () => {
    await deleteTestUsers(USER_IDS)
    await deleteTestCourses([COURSE_ID])

    await createTestUsers(USER_IDS.map((id) => ({ id, name: `Eligible Test ${id}` })))
    await createTestCourse({ id: COURSE_ID, acronym: 'T9008-ELIG' })

    await addOccurrence(OPEN_ID, TEST_YEAR, 'T9008A', 2)
    await addOccurrence(OPEN_TWICE_ID, NEWER_YEAR, 'T9008B', 3)
    await addOccurrence(OPEN_TIE_ID, TEST_YEAR, 'T9008C', 1)
    await addOccurrence(EXPIRED_ID, TEST_YEAR, 'T9008D', 1)
    await addOccurrence(FUTURE_ID, TEST_YEAR, 'T9008E', 1)
    await addOccurrence(NO_PERIOD_ID, TEST_YEAR, 'T9008F', 1)
    await addOccurrence(NOT_ENROLLED_ID, TEST_YEAR, 'T9008G', 1)
    // The same Sigarra id in two years: the student is enrolled in TEST_YEAR
    // only, while the open period belongs to OTHER_YEAR.
    await addOccurrence(OTHER_YEAR_ID, TEST_YEAR, 'T9008H', 1)
    await addOccurrence(OTHER_YEAR_ID, OTHER_YEAR, 'T9008I', 1)

    // Two classes of one occurrence must still yield one result.
    await enroll(STUDENT_ID, OPEN_ID, TEST_YEAR, ['T9008-1', 'T9008-2'])
    await enroll(STUDENT_ID, OPEN_TWICE_ID, NEWER_YEAR, ['T9008-1'])
    await enroll(STUDENT_ID, OPEN_TIE_ID, TEST_YEAR, ['T9008-1'])
    await enroll(STUDENT_ID, EXPIRED_ID, TEST_YEAR, ['T9008-1'])
    await enroll(STUDENT_ID, FUTURE_ID, TEST_YEAR, ['T9008-1'])
    await enroll(STUDENT_ID, NO_PERIOD_ID, TEST_YEAR, ['T9008-1'])
    await enroll(STUDENT_ID, OTHER_YEAR_ID, TEST_YEAR, ['T9008-1'])
    // Another student is enrolled where this one is not.
    await enroll(OTHER_STUDENT_ID, NOT_ENROLLED_ID, TEST_YEAR, ['T9008-1'])
    await enroll(OTHER_STUDENT_ID, OPEN_ID, TEST_YEAR, ['T9008-3'])

    await openPeriod(OPEN_ID, TEST_YEAR)
    // Two overlapping open windows must not duplicate the occurrence.
    await openPeriod(OPEN_TWICE_ID, NEWER_YEAR)
    await openPeriod(OPEN_TWICE_ID, NEWER_YEAR, -2 * DAY_MS, 2 * DAY_MS)
    await openPeriod(OPEN_TIE_ID, TEST_YEAR)
    await openPeriod(EXPIRED_ID, TEST_YEAR, -3 * DAY_MS, -DAY_MS)
    await openPeriod(FUTURE_ID, TEST_YEAR, DAY_MS, 3 * DAY_MS)
    await openPeriod(NOT_ENROLLED_ID, TEST_YEAR)
    await openPeriod(OTHER_YEAR_ID, OTHER_YEAR)
  })

  afterAll(async () => {
    await deleteTestUsers(USER_IDS)
    await deleteTestCourses([COURSE_ID])
  })

  it('returns the enrolled occurrences with an open period, newest year first then by id', async () => {
    const occurrences = await eligible.findByUserId(STUDENT_ID)

    expect(occurrences.map((occurrence) => [occurrence.id, occurrence.year])).toEqual([
      [OPEN_TWICE_ID, NEWER_YEAR],
      [OPEN_ID, TEST_YEAR],
      [OPEN_TIE_ID, TEST_YEAR],
    ])
  })

  it('maps each occurrence with its course unit details', async () => {
    const occurrences = await eligible.findByUserId(STUDENT_ID)

    expect(occurrences.find((occurrence) => occurrence.id === OPEN_ID)).toEqual({
      id: OPEN_ID,
      courseUnitId: unitIds.get(`${OPEN_ID}:${TEST_YEAR}`) ?? -1,
      courseId: COURSE_ID,
      year: TEST_YEAR,
      semester: 1,
      ects: 6,
      url: `https://sigarra.up.pt/test/occurrence/${OPEN_ID}/${TEST_YEAR}`,
      hash: '',
      acronym: 'T9008A',
      name: 'T9008A unit',
      courseUnitYear: 2,
    })
  })

  it('lists an occurrence once however many classes or open periods it has', async () => {
    const occurrences = await eligible.findByUserId(STUDENT_ID)

    expect(occurrences.filter((occurrence) => occurrence.id === OPEN_ID)).toHaveLength(1)
    expect(occurrences.filter((occurrence) => occurrence.id === OPEN_TWICE_ID)).toHaveLength(1)
  })

  it('leaves out occurrences whose period has ended, has not started, or does not exist', async () => {
    const ids = (await eligible.findByUserId(STUDENT_ID)).map((occurrence) => occurrence.id)

    expect(ids).not.toContain(EXPIRED_ID)
    expect(ids).not.toContain(FUTURE_ID)
    expect(ids).not.toContain(NO_PERIOD_ID)
  })

  it('leaves out occurrences the student is not enrolled in, even with an open period', async () => {
    const ids = (await eligible.findByUserId(STUDENT_ID)).map((occurrence) => occurrence.id)

    expect(ids).not.toContain(NOT_ENROLLED_ID)
  })

  it('does not borrow an open period from the same occurrence id in another year', async () => {
    const ids = (await eligible.findByUserId(STUDENT_ID)).map((occurrence) => occurrence.id)

    expect(ids).not.toContain(OTHER_YEAR_ID)
  })

  it('answers from the asking student’s own enrollments only', async () => {
    const occurrences = await eligible.findByUserId(OTHER_STUDENT_ID)

    expect(occurrences.map((occurrence) => occurrence.id).sort()).toEqual([OPEN_ID, NOT_ENROLLED_ID].sort())
  })

  it('returns an empty list for a student with no enrollments or an unknown id', async () => {
    expect(await eligible.findByUserId(NO_ENROLLMENT_STUDENT_ID)).toEqual([])
    expect(await eligible.findByUserId('900899999')).toEqual([])
  })
})
