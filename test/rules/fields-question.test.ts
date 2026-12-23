// Questions, project names and drafts have their own text rules (Felix, 23 Dec 2026): a question is about the
// member's project, so health words are allowed in it; identity numbers and phrases about a person's faith,
// ethnicity or politics are not. A draft additionally carries no address, link or phone number.
import { test, expect } from 'vitest'
import { question, draftText, text } from '../../supabase/functions/_shared/rules/fields.ts'
import { sensitive } from '../../supabase/functions/_shared/rules/restricted.ts'

const refused = (fn: () => unknown) => { try { fn(); return null } catch (e: any) { return e.code as string } }

test('a question may name a health topic; a note about a person may not', () => {
  expect(question('Who can advise on our sickle cell awareness campaign?', 'question', 650, true)).toBe('Who can advise on our sickle cell awareness campaign?')
  expect(refused(() => text('Who can advise on our sickle cell awareness campaign?', 'note', 650))).toBe('E11')
  expect(sensitive('diagnosed last year', { health: false })).toBeNull()
  expect(sensitive('diagnosed last year')).toBe('health')
})
test('a question still refuses identity numbers and phrases about a person', () => {
  expect(refused(() => question('Call the one whose NIN is 12345678901', 'question', 650))).toBe('E11')
  expect(refused(() => question('Card 4111111111111111 for the deposit', 'question', 650))).toBe('E11')
  expect(refused(() => question('Who is a Muslim in my network?', 'question', 650))).toBe('E11')
  expect(refused(() => question('Who is a member of the APC?', 'question', 650))).toBe('E11')
  expect(refused(() => question('Ask Ngozi, she is Igbo', 'question', 650))).toBe('E11')
})
test('a question has a length limit and can be required', () => {
  expect(refused(() => question('x'.repeat(651), 'question', 650))).toBe('E00')
  expect(refused(() => question('  ', 'question', 650, true))).toBe('E00')
  expect(question(undefined, 'purpose', 500)).toBe('')
})
test('a draft carries no address, link or phone number', () => {
  expect(draftText('Hi Tunde,\n\nCould we talk on Friday?', 'message', 3000, true)).toBe('Hi Tunde,\n\nCould we talk on Friday?')
  expect(refused(() => draftText('Write to me at ada@example.com', 'message', 3000))).toBe('E11')
  expect(refused(() => draftText('See https://example.com/deck', 'message', 3000))).toBe('E11')
  expect(refused(() => draftText('Call me on +234 801 234 5678', 'message', 3000))).toBe('E11')
  expect(refused(() => draftText('x'.repeat(3001), 'message', 3000))).toBe('E00')
})
