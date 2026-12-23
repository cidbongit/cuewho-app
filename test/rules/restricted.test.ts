import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { restricted, sensitive } from '../../supabase/functions/_shared/rules/restricted.ts'
import { text, isoDate, LIMITS } from '../../supabase/functions/_shared/rules/fields.ts'
const fx = JSON.parse(readFileSync('test/rules/fixtures.json', 'utf8'))

test.each(fx.restricted.map((r: any) => [r.text, r.value]))('restricted("%s") matches demo 1.1', (...args: any[]) => { const [t, v] = args
  expect(restricted(t as string)).toBe(v)
})
test.each([
  ['She told me she was diagnosed last month', 'health'], ['He is a devout Muslim', 'faith'],
  ['She is Igbo', 'ethnicity'], ['He is a member of the APC', 'politics'], ['Runs an HIV charity', 'health'],
  ['Speaks Yoruba and Hausa', null], ['Met at the church hall in Jos', null], ['She works at the Ministry of Health', null],
  ['Send the deck on Friday', null], ['Kemi is Edo State commissioner', null], ['He is a pastor in Abuja', null],
  ['Met Sade Bello at the Lagos summit. I promised to send the deck on Friday.', null],
  ['Lovely chat.\nhe is a member of\nthe APC and he is a devout\n  Muslim', 'faith'], ['he is a member of\n\tthe  APC', 'politics'],
  ['He\'s a Muslim', 'faith'], ['She’s Igbo', 'ethnicity'], ['Her NIN is 12345678901', 'identity'], ['BVN: 22334455667', 'identity'],
  ['Call him on 08031234567 after 4pm', null], ['Reach her on +234 803 123 4567', null],
])('sensitive("%s") is %s', (...args: any[]) => { const [t, v] = args; expect(sensitive(t as string)).toBe(v) })

const code = (fn: () => unknown) => { try { fn(); return 'ok' } catch (e: any) { return `${e.status} ${e.code}` } }
test('text trims and returns the value', () => { expect(text('  Ada Obi ', 'name', LIMITS.displayName, true)).toBe('Ada Obi') })
test('an empty required field is refused', () => { expect(code(() => text('  ', 'summary', 500, true))).toBe('422 E00') })
test('an empty optional field is an empty string', () => { expect(text(undefined, 'city', 240)).toBe('') })
test('a field over its limit is refused', () => { expect(code(() => text('x'.repeat(501), 'summary', 500))).toBe('422 E00') })
test('a non-string is refused', () => { expect(code(() => text(42, 'summary', 500))).toBe('422 E00') })
test('a sensitive detail is refused and the message names its kind', () => {
  let err: any; try { text('He is a member of the APC and wants the deck', 'summary', 500) } catch (e) { err = e }
  expect(err.status).toBe(422); expect(err.code).toBe('E11'); expect(err.message).toContain('politics')
})
test('a restricted detail is refused', () => { expect(code(() => text('his passport number is A1234', 'note', 500))).toBe('422 E11') })
test('a date must be a real day', () => {
  expect(isoDate('2026-12-25', 'dueOn', {})).toBe('2026-12-25')
  expect(code(() => isoDate('2026-02-30', 'dueOn', {}))).toBe('422 E00')
  expect(code(() => isoDate('25/12/2026', 'dueOn', {}))).toBe('422 E00')
})
test('a date may be capped at today', () => {
  expect(code(() => isoDate('2026-12-24', 'observedOn', { notAfter: '2026-12-23' }))).toBe('422 E00')
  expect(isoDate('2026-12-23', 'observedOn', { notAfter: '2026-12-23' })).toBe('2026-12-23')
})
