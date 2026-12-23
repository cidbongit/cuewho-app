import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { proposeNote, relative } from '../../supabase/functions/_shared/rules/note.ts'
const fx = JSON.parse(readFileSync('test/rules/fixtures.json', 'utf8'))

test.each(fx.notes.map((n: any) => [n.text.slice(0, 60), n]))('reads a note exactly as demo 1.1 does: %s', (...args: any[]) => { const n = args[1]
  expect(proposeNote(n.text, fx.today)).toEqual(n.proposal)
})
test.each(fx.relative.map((r: any) => [r.text, r.value]))('reads the day in "%s" as demo 1.1 does', (...args: any[]) => { const [text, value] = args
  expect(relative(text as string, fx.today)).toBe(value)
})
test('a promise for Friday, written on a Wednesday, is due that Friday and is mine', () => {
  const p = proposeNote('I promised to send samples on Friday', '2026-12-23')
  expect(p.when).toBe('2026-12-25'); expect(p.side).toBe('Mine'); expect(p.summary).toBe('Send samples')
})
test('the reading follows the day it is given, not the clock', () => {
  expect(proposeNote('I promised to send samples on Friday', '2027-01-04').when).toBe('2027-01-08')
})
