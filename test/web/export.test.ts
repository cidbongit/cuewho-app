// The "People and notes" file a member can open in a spreadsheet. One row per person and note.
import { test, expect } from 'vitest'
import { toCsv, fileName } from '../../web/src/export.js'

const person = (id: string, displayName: string, more: object = {}) => ({ id, displayName, organisation: '', roleTitle: '', city: '', metAt: '', email: '', phoneE164: '', state: 'active', ...more })
const note = (personId: string, body: string, more: object = {}) => ({ id: 'f' + body.length, personId, kind: 'note', body, observedOn: '2026-12-20', tags: [], searchable: false, disputed: false, ...more })
const rows = (csv: string) => csv.replace(/^\ufeff/, '').split('\r\n')

test('a header, then one row per person and note; a person with no notes still has a row', () => {
  const csv = toCsv({ people: [person('p1', 'Ada Obi', { organisation: 'Kalmev', roleTitle: 'Engineer', city: 'Abuja', metAt: 'Summit', email: 'ada@example.test', phoneE164: '+2348030000000' }), person('p2', 'Bola Ade', { state: 'archived' })],
    details: [note('p1', 'Offered studio time', { kind: 'offer', tags: ['studio', 'audio'], searchable: true }), note('p1', 'Prefers mornings')] })
  expect(csv.startsWith('\ufeff')).toBe(true) // so a spreadsheet reads accented names correctly
  const q = (line: string[]) => line.map(c => '"' + c + '"').join(',')
  expect(rows(csv)).toEqual([
    q(['Name', 'Organisation', 'Role', 'City', 'Where you met', 'Email', 'Phone', 'Status', 'Note type', 'Note', 'Note date', 'Tags', 'Used for matching']),
    q(['Ada Obi', 'Kalmev', 'Engineer', 'Abuja', 'Summit', 'ada@example.test', "'+2348030000000", 'Active', 'Offer', 'Offered studio time', '2026-12-20', 'studio; audio', 'Yes']),
    q(['Ada Obi', 'Kalmev', 'Engineer', 'Abuja', 'Summit', 'ada@example.test', "'+2348030000000", 'Active', 'Private note', 'Prefers mornings', '2026-12-20', '', 'No']),
    q(['Bola Ade', '', '', '', '', '', '', 'Archived', '', '', '', '', '']),
    '',
  ])
})
// From the 1C review: a spreadsheet set to split on semicolons must not find a formula after a semicolon inside a note.
test('every cell is quoted, so a semicolon or a tab inside a note cannot start a new cell', () => {
  const csv = toCsv({ people: [person('p1', 'Ada Obi')], details: [note('p1', 'x;=1+1'), note('p1', 'y\t=2+2 and more')] })
  expect(csv).toContain('"x;=1+1"'); expect(csv).toContain('"y\t=2+2 and more"')
  for (const line of rows(csv).filter(Boolean)) expect(line).toMatch(/^"(?:[^"]|"")*"(?:,"(?:[^"]|"")*")*$/)
})
test('commas, quotes and line breaks are quoted so a note stays in one cell', () => {
  const csv = toCsv({ people: [person('p1', 'Obi, Ada "AO"')], details: [note('p1', 'Line one\nLine two, with a comma')] })
  expect(csv).toContain('"Obi, Ada ""AO"""'); expect(csv).toContain('"Line one\nLine two, with a comma"')
  expect(rows(csv).length).toBe(3) // header, one record (its line break is inside the quoted cell), the final line end
})
test.each(['=HYPERLINK("http://x","click")', '+1+1', '-2+3', '@SUM(A1)', '\tcmd', '\r=1'])('a cell starting with a formula character is made plain text: %j', cell => {
  const csv = toCsv({ people: [person('p1', cell)], details: [note('p1', cell)] })
  const line = rows(csv).slice(1).join('\r\n')
  expect(line.startsWith('"\'')).toBe(true)
  expect(line.split(',').filter(c => /^"?[=+\-@\t\r]/.test(c))).toEqual([]) // no cell, quoted or not, begins with a formula character
})
test('a note whose person is not in the file is left out, and nothing else of the export leaks into the sheet', () => {
  const csv = toCsv({ people: [person('p1', 'Ada Obi')], details: [note('gone', 'orphan')], questions: [{ brief: 'secret question' }], followUps: [{ summary: 'a promise' }] } as any)
  expect(csv).not.toContain('orphan'); expect(csv).not.toContain('secret question'); expect(csv).not.toContain('a promise')
})
test('file names carry the kind and the day', () => {
  expect(fileName('everything', '2026-12-23')).toBe('cuewho-everything-2026-12-23.json')
  expect(fileName('people', '2026-12-23')).toBe('cuewho-people-and-notes-2026-12-23.csv')
})
