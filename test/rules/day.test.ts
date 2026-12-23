import { test, expect } from 'vitest'
import { lagosDay } from '../../supabase/functions/_shared/rules/day.ts'
test('the day is taken in Lagos, not UTC', () => {
  expect(lagosDay(new Date('2026-12-23T23:30:00Z'))).toBe('2026-12-24')
  expect(lagosDay(new Date('2026-12-23T10:00:00Z'))).toBe('2026-12-23')
})
test('an offset moves whole days across a month end', () => {
  expect(lagosDay(new Date('2026-12-31T10:00:00Z'), 1)).toBe('2027-01-01')
  expect(lagosDay(new Date('2026-12-23T10:00:00Z'), -1)).toBe('2026-12-22')
})
