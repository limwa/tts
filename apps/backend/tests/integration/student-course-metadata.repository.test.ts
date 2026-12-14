import { afterAll, beforeAll, expect, it } from 'bun:test'

import { db } from '@/infrastructure/database/prisma'
import { createStudentCourseMetadataRepository } from '@/infrastructure/database/repositories/prisma-student-course-metadata.repository'

import {
  createTestCourse,
  createTestUsers,
  deleteTestCourses,
  deleteTestUsers,
  describeDb,
} from './support/db-test-utils'

// Exercises the real Prisma implementation of the student course metadata
// repository: the (nmec, courseId) primary key must pick exactly one row, so a
// student's other courses and other students in the same course never leak
// into the answer. Needs a seeded PostgreSQL database; run with
// `bun run test:db`.
const STUDENT_ID = '900800021'
const OTHER_STUDENT_ID = '900800022'
const NO_METADATA_STUDENT_ID = '900800023'
const USER_IDS = [STUDENT_ID, OTHER_STUDENT_ID, NO_METADATA_STUDENT_ID]
const COURSE_ID = 900800021
const OTHER_COURSE_ID = 900800022
const UNLINKED_COURSE_ID = 900800023
const DELETED_COURSE_ID = 900800024
const COURSE_IDS = [COURSE_ID, OTHER_COURSE_ID, UNLINKED_COURSE_ID, DELETED_COURSE_ID]

describeDb('student course metadata repository against the database', () => {
  const metadata = createStudentCourseMetadataRepository({ db })

  beforeAll(async () => {
    await deleteTestUsers(USER_IDS)
    await deleteTestCourses(COURSE_IDS)

    await createTestUsers(USER_IDS.map((id) => ({ id, name: `Metadata Test ${id}` })))
    await createTestCourse({ id: COURSE_ID, acronym: 'T9008-META-A' })
    await createTestCourse({ id: OTHER_COURSE_ID, acronym: 'T9008-META-B' })
    await createTestCourse({ id: UNLINKED_COURSE_ID, acronym: 'T9008-META-C' })

    await db.orm.public.StudentCourseMetadata.createAll([
      { nmec: STUDENT_ID, courseId: COURSE_ID, festId: 1111 },
      { nmec: STUDENT_ID, courseId: OTHER_COURSE_ID, festId: 2222 },
      { nmec: OTHER_STUDENT_ID, courseId: COURSE_ID, festId: 3333 },
    ])
  })

  afterAll(async () => {
    await deleteTestUsers(USER_IDS)
    await deleteTestCourses(COURSE_IDS)
  })

  it('returns the festId of the exact (student, course) pair', async () => {
    expect(await metadata.find(STUDENT_ID, COURSE_ID)).toEqual({ courseId: COURSE_ID, festId: 1111 })
    expect(await metadata.find(STUDENT_ID, OTHER_COURSE_ID)).toEqual({ courseId: OTHER_COURSE_ID, festId: 2222 })
    expect(await metadata.find(OTHER_STUDENT_ID, COURSE_ID)).toEqual({ courseId: COURSE_ID, festId: 3333 })
  })

  it('returns null when the student has no metadata for that course', async () => {
    expect(await metadata.find(OTHER_STUDENT_ID, OTHER_COURSE_ID)).toBeNull()
    expect(await metadata.find(STUDENT_ID, UNLINKED_COURSE_ID)).toBeNull()
  })

  it('returns null for a student with no metadata and for unknown ids', async () => {
    expect(await metadata.find(NO_METADATA_STUDENT_ID, COURSE_ID)).toBeNull()
    expect(await metadata.find('900899999', COURSE_ID)).toBeNull()
    expect(await metadata.find(STUDENT_ID, 900899999)).toBeNull()
  })

  it('exposes only courseId and festId', async () => {
    const found = await metadata.find(STUDENT_ID, COURSE_ID)

    expect(Object.keys(found ?? {}).sort()).toEqual(['courseId', 'festId'])
  })

  it('drops the metadata when its course is deleted', async () => {
    await createTestCourse({ id: DELETED_COURSE_ID, acronym: 'T9008-META-D' })
    await db.orm.public.StudentCourseMetadata.create({ nmec: STUDENT_ID, courseId: DELETED_COURSE_ID, festId: 4444 })
    expect(await metadata.find(STUDENT_ID, DELETED_COURSE_ID)).toEqual({ courseId: DELETED_COURSE_ID, festId: 4444 })

    await deleteTestCourses([DELETED_COURSE_ID])

    expect(await metadata.find(STUDENT_ID, DELETED_COURSE_ID)).toBeNull()
  })
})
