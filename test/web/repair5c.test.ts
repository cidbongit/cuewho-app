// Repair 5, third batch (after the Stage 2 review): the screens' minor faults that are rules, tested line by line.
// Every person, number and address is invented.
import { test, expect, afterEach, vi } from 'vitest'
import { createApi, tidy } from '../../web/src/api.js'
import { parseCode } from '../../web/src/qr.js'
import { vcardOf, contactVcard } from '../../web/src/owncard.js'
import { sheetsOf, toXlsxAll } from '../../web/src/export.js'

afterEach(() => vi.unstubAllGlobals())

// ── Text the service will not keep is taken out before it is sent ─────────────────────────────────────────────────
test('characters the service refuses are taken out of text; ordinary text, line ends, tabs and emoji are left alone', () => {
  expect(tidy('Ngozi\u0000 Adeyemi\u0007')).toBe('Ngozi Adeyemi')                 // NUL and a bell
  expect(tidy('a\u007fb\u0090c\u009fd')).toBe('abcd')                              // DEL and two C1 controls
  expect(tidy('page one\u000cpage two\u000bnext\u0085last')).toBe('page one page two next last') // a form feed, a vertical tab and NEL separate words: each becomes a space
  expect(tidy('half \ud83d pair \udc4d')).toBe('half  pair ')                      // each half of a broken character pair
  const fine = 'Line one\nLine two\r\n\tTabbed · Adéyẹmí 👍 \u2028 kept'
  expect(tidy(fine)).toBe(fine)
})
test('every text in a request is cleaned, at any depth; numbers, switches and empty values are untouched', () => {
  const body = { displayName: 'Ngozi\u0001', phones: [{ value: '+2348005550142\u0000', main: true }], tags: ['a\u0008b'], tie: 2, met: false, note: null, card: { organisation: 'Harbour\u009d Logistics' } }
  expect(tidy(body)).toEqual({ displayName: 'Ngozi', phones: [{ value: '+2348005550142', main: true }], tags: ['ab'], tie: 2, met: false, note: null, card: { organisation: 'Harbour Logistics' } })
  expect(body.displayName).toBe('Ngozi\u0001')                                     // the screen's own copy is not changed
})
test('a save sends the cleaned text', async () => {
  let sent = ''
  vi.stubGlobal('fetch', async (_url: string, init: any) => { sent = init.body; return new Response(JSON.stringify({ data: { id: 'x' } }), { status: 200, headers: { 'content-type': 'application/json' } }) })
  const api = createApi('/api/v1', { token: async () => 't', refresh: async () => false })
  await api.request('POST', '/people', { body: { displayName: 'Musa\u0000 Bello', summary: 'Met at the forum\u0003.' }, key: 'k' })
  expect(JSON.parse(sent)).toEqual({ displayName: 'Musa Bello', summary: 'Met at the forum.' })
})

// ── Reading a code ────────────────────────────────────────────────────────────────────────────────────────────────
test('an older-format code: a line ending in "=" is joined to the next only where that line says it is written that way', () => {
  const text = ['BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Ad=C3=A9y=', '=C3=A9mi;Ngozi', 'ORG:Brightfield Farms',
    'URL:https://brightfield.example/?ref=', 'TEL;CELL:+2348005550177', 'EMAIL:ngozi@brightfield.example', 'END:VCARD'].join('\r\n')
  const c = parseCode(text)
  expect(c.values).toMatchObject({ name: 'Ngozi Adéyémi', org: 'Brightfield Farms', phone: '+2348005550177', email: 'ngozi@brightfield.example', website: 'https://brightfield.example/?ref=' })
})
test('a picture line ending in "=" does not swallow the line after it', () => {
  const text = ['BEGIN:VCARD', 'VERSION:2.1', 'N;ENCODING=QUOTED-PRINTABLE:Bello;Musa', 'PHOTO;ENCODING=BASE64;JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==', 'TEL;WORK:+2349000000104', 'END:VCARD'].join('\n')
  expect(parseCode(text).values).toMatchObject({ name: 'Musa Bello', phone: '+2349000000104' })
})
test('two contacts in one code: only the first is read, and nothing of the second is mixed in', () => {
  const one = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Ngozi Adeyemi', 'ORG:Harbour Logistics', 'TEL;TYPE=CELL:+2348005550142', 'EMAIL:ngozi@harbour.example', 'END:VCARD']
  const two = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Musa Bello', 'ORG:Sterling Wave', 'TITLE:Director', 'TEL;TYPE=CELL:+2348005550199', 'EMAIL:musa@sterlingwave.example', 'URL:sterlingwave.example', 'END:VCARD']
  const c = parseCode([...one, ...two].join('\r\n'))
  expect(c.values).toEqual({ name: 'Ngozi Adeyemi', org: 'Harbour Logistics', phone: '+2348005550142', email: 'ngozi@harbour.example' })
  expect([c.phones, c.emails]).toEqual([[], []])
})
test('unusual line-break and control characters in a code do not reach the draft', () => {
  const c = parseCode(['BEGIN:VCARD', 'VERSION:3.0', 'FN:Ngozi\u0085Adeyemi', 'ORG:Harbour\u2028Logistics\u009c', 'TITLE:Managing\u2029Director', 'END:VCARD'].join('\r\n'))
  expect(c.values).toEqual({ name: 'Ngozi Adeyemi', org: 'Harbour Logistics', role: 'Managing Director' })
})

// ── Writing a contact file ────────────────────────────────────────────────────────────────────────────────────────
test('no value can start a new line in a contact file, by any of the characters a phone reads as a line break', () => {
  const lines = (s: string) => s.split('\r\n')
  const own = vcardOf({ displayName: 'Ngozi Adeyemi', roleTitle: 'Director\u2028TEL:+2340000000000', organisation: 'Harbour\u0085EMAIL:x@evil.example', phones: [], email: '', website: '', city: 'Lagos\u2029NOTE:added', hidden: [] })
  expect(lines(own)).toEqual(['BEGIN:VCARD', 'VERSION:3.0', 'N:;Ngozi Adeyemi;;;', 'FN:Ngozi Adeyemi', 'ORG:Harbour\\nEMAIL:x@evil.example', 'TITLE:Director\\nTEL:+2340000000000', 'ADR;TYPE=WORK:;;;Lagos\\nNOTE:added;;;', 'END:VCARD'])
  expect(own).not.toMatch(/[\u0085\u2028\u2029]/)
  const theirs = contactVcard({ name: 'Musa\u2028Bello', org: 'Sterling\u009c Wave', phones: [{ value: '+2348005550199', label: 'mobile' }] })
  expect(lines(theirs)).toEqual(['BEGIN:VCARD', 'VERSION:3.0', 'N:;Musa\\nBello;;;', 'FN:Musa\\nBello', 'ORG:Sterling  Wave', 'TEL;TYPE=CELL:+2348005550199', 'END:VCARD'])
})

// ── The readable Excel copy shows what the complete copy holds ────────────────────────────────────────────────────
const person = (id: string, displayName: string) => ({ id, displayName, organisation: '', roleTitle: '', city: '', metAt: '', email: '', phoneE164: '', state: 'active' })
const exported = {
  exportedAt: '2026-12-25T02:00:00Z', readme: 'Your CueWho records.',
  account: { displayName: 'Felix', timezone: 'Africa/Lagos', reminders: true, cardColour: 'green', photos: true, noticeVersion: 'founder-test-2027-04', noticeAcceptedAt: '2026-12-24T21:40:00Z' },
  people: [person('p1', 'Ngozi Adeyemi'), person('p2', 'Tunde Okafor')],
  merges: [{ id: 'm1', keptId: 'p1', mergedAt: '2026-12-24T22:10:00Z', undoUntil: '2027-01-23T22:10:00Z',
    other: { displayName: 'N. Adeyemi', organisation: 'Brightfield Farms', roleTitle: 'Founder', city: 'Ibadan', email: 'ngozi@brightfield.example', phoneE164: '+2348005550177', metAt: 'Agri fair', website: '', workAddress: '',
      relationship: 'Supplier', tie: 1, state: 'blocked', numbersAndEmails: [{ kind: 'phone', value: '+2348005550177', label: 'mobile', main: true, whatsapp: true }, { kind: 'email', value: 'ngozi@brightfield.example', main: true }] },
    kept: { displayName: 'Ngozi A.', organisation: 'Harbour Logistics', roleTitle: 'Managing Director', city: 'Lagos', email: '', phoneE164: '+2348005550142', metAt: '', website: '', workAddress: '', relationship: '', tie: 2, state: 'active',
      numbersAndEmails: [{ kind: 'phone', value: '+2348005550142', label: 'office', main: true, whatsapp: false }] },
    routesTakenOut: [{ viaId: 'gone-id', targetId: 'p1', relation: 'can_introduce', note: 'Same person, entered twice' }, { viaId: 'p2', targetId: 'gone-id', relation: 'worked_with', note: '' }] }],
}
const rows = (name: string, d: any = exported) => sheetsOf(d).find(s => s.name === name)!.rows
test('the About sheet says the card colour, whether photos are kept, and the notice accepted with its time', () => {
  const about = Object.fromEntries(rows('About').map(r => [r[0], r[1]]))
  expect(about['Card colour']).toBe('Green')
  expect(about['Photo keeping']).toBe('On')
  expect(about['Privacy notice accepted']).toBe('founder-test-2027-04, on 2026-12-24 22:40 (Lagos time)')
  // a copy from a service that does not say these has no such lines
  expect(rows('About', { account: { displayName: 'Felix' } }).map(r => r[0])).not.toContain('Card colour')
})
test('a Merges sheet lists each merge that can still be undone: the other contact as it was, the kept contact before, and routes taken out', () => {
  const sheet = rows('Merges')
  expect(sheet[0]).toEqual(['Kept contact', 'Merged', 'Can be undone until', 'Other contact, as it was', 'Its details', 'Its numbers and emails', 'How you knew them', 'Its status',
    'Kept contact before the merge', 'Its numbers and emails before', 'Routes taken out'])
  expect(sheet[1]).toEqual(['Ngozi Adeyemi', '2026-12-24 23:10', '2027-01-23 23:10', 'N. Adeyemi', 'Founder · Brightfield Farms · Ibadan · Met: Agri fair',
    '+2348005550177 (Mobile, main, on WhatsApp); ngozi@brightfield.example (main)', 'Supplier · Met directly', 'Do not contact',
    'Ngozi A. · Managing Director · Harbour Logistics · Lagos', '+2348005550142 (Office, main)',
    'N. Adeyemi can introduce Ngozi Adeyemi (Same person, entered twice); Tunde Okafor worked with N. Adeyemi'])
  expect(sheet.length).toBe(2)
  expect(rows('Merges', {}).length).toBe(1)                                      // no merges: the header alone
  // every row is as wide as its header, and the workbook still builds
  for (const s of sheetsOf(exported)) for (const r of s.rows) expect([s.name, r.length]).toEqual([s.name, s.rows[0].length])
  expect(toXlsxAll(exported).length).toBeGreaterThan(1000)
  expect(rows('About').find(r => r[0] === 'Sheets')![1]).toContain('Merges')
})
