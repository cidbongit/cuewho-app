import { test, expect } from 'vitest'
import { normaliseName, sameName } from '../../supabase/functions/_shared/rules/duplicates.ts'
test('names compare without case, spacing or accents', () => {
  expect(sameName('Sade  Bello', 'sade bello')).toBe(true)
  expect(sameName('Adébáyò Ọlá', 'Adebayo Ola')).toBe(true)
  expect(normaliseName('  O’Neil-Ade ')).toBe('o neil ade')
})
test('a shared first name is not the same person', () => {
  expect(sameName('Sade Bello', 'Sade Balogun')).toBe(false)
})
