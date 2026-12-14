import { describe, expect, it } from 'vitest'

import toHumanReadableTimeDiff from '@/utils/human-time'

// Fixed pivot so the assertions never depend on the wall clock.
const PIVOT = Date.UTC(2024, 0, 15, 12, 0, 0)
const SECOND = 1000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

describe('toHumanReadableTimeDiff', () => {
  it('describes a difference under one second as "just now"', () => {
    expect(toHumanReadableTimeDiff(PIVOT - 500, PIVOT)).toBe('just now')
    expect(toHumanReadableTimeDiff(PIVOT + 500, PIVOT)).toBe('just now')
  })

  it('picks the largest unit that fits and pluralises it', () => {
    expect(toHumanReadableTimeDiff(PIVOT - 30 * SECOND, PIVOT)).toBe('30 segundos atrás')
    expect(toHumanReadableTimeDiff(PIVOT - 2 * HOUR, PIVOT)).toBe('2 horas atrás')
    expect(toHumanReadableTimeDiff(PIVOT - 5 * DAY, PIVOT)).toBe('5 dias atrás')
  })

  it('uses the singular unit when the difference is exactly one', () => {
    expect(toHumanReadableTimeDiff(PIVOT - MINUTE, PIVOT)).toBe('1 minuto atrás')
    expect(toHumanReadableTimeDiff(PIVOT - DAY, PIVOT)).toBe('1 dia atrás')
    expect(toHumanReadableTimeDiff(PIVOT - 400 * DAY, PIVOT)).toBe('1 ano atrás')
  })

  it('reads future timestamps as "em <value> <unit>"', () => {
    expect(toHumanReadableTimeDiff(PIVOT + 3 * HOUR, PIVOT)).toBe('em 3 horas')
  })

  it('falls back to English when the language is not Portuguese', () => {
    expect(toHumanReadableTimeDiff(PIVOT - 5 * DAY, PIVOT, 'en')).toBe('5 days ago')
    expect(toHumanReadableTimeDiff(PIVOT + 90 * DAY, PIVOT, 'en')).toBe('in 3 months')
  })
})
