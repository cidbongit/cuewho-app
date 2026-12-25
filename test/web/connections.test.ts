// Release 2C: a LinkedIn connections file, read on the phone. Pure functions, tested line by line.
// Every person, company and address here is invented.
import { test, expect } from 'vitest'
import { MAX_FILE_BYTES, looksBinary, readConnections, searchConnections } from '../../web/src/connections.js'

const NOTES = ['Notes:', '"When exporting your connection data, you may notice that some of the email addresses are missing. You will only see email addresses for connections who allowed it, ""as they chose"". Learn more"', '']
const HEAD = 'First Name,Last Name,URL,Email Address,Company,Position,Connected On'
const FILE = [...NOTES, HEAD,
  'Bisi,Lani,https://www.linkedin.example/in/bisi-lani,bisi@example.org,Example Arts,Creative producer,12 Dec 2024',
  'Aisha,Bello,https://www.linkedin.example/in/aisha-bello,,Practice Ventures,"Partner, Programmes",03 Jan 2025',
  'Emeka,Obi,https://www.linkedin.example/in/emeka-obi,,"Imaginary ""Studio"" Ltd",Studio manager,21 Feb 2025',
  ',,https://www.linkedin.example/in/hidden,,,,01 Mar 2025',
  'Zoë,Adébáyò,,ZOE@Example.org,Harbour Logistics,"Head of Operations',
  'West Africa",09 Mar 2025'].join('\n')
const bytes = (s: string) => new TextEncoder().encode(s)

test('the file is read from its header line down: notes above it are skipped, and each named row gives name, company, position and email', () => {
  const { rows, skipped } = readConnections(FILE)
  expect(rows.map(r => [r.name, r.org, r.role, r.email])).toEqual([
    ['Bisi Lani', 'Example Arts', 'Creative producer', 'bisi@example.org'],
    ['Aisha Bello', 'Practice Ventures', 'Partner, Programmes', ''],                         // a comma inside quotes stays in the value
    ['Emeka Obi', 'Imaginary "Studio" Ltd', 'Studio manager', ''],                           // doubled quotes are one quote
    ['Zoë Adébáyò', 'Harbour Logistics', 'Head of Operations West Africa', 'zoe@example.org']]) // a line end inside quotes is a space; the email is lower case
  expect(skipped).toBe(1)                                                                    // the row with no name
  expect(JSON.stringify(rows)).not.toContain('linkedin.example')                             // the profile address is not taken
  expect(JSON.stringify(rows)).not.toContain('2025')                                         // nor the date
})
test('a byte-order mark, Windows line ends and a different column order are all read the same', () => {
  const text = '\uFEFF' + ['Company,Last Name,First Name,Position', 'Example Arts,Lani,Bisi,Creative producer', ''].join('\r\n')
  expect(readConnections(text).rows.map(r => [r.name, r.org, r.role, r.email])).toEqual([['Bisi Lani', 'Example Arts', 'Creative producer', '']])
})
test('a file without first-name and last-name columns, or with a quote left open, is refused in plain words', () => {
  expect(() => readConnections('Name,Company\nBisi Lani,Example Arts')).toThrow(/First Name and Last Name/)
  expect(() => readConnections(HEAD + '\nBisi,"Lani,,,,')).toThrow(/quote/i)
  expect(() => readConnections('')).toThrow(/First Name and Last Name/)
})
test('markup, a formula and control characters in a row are kept as plain text and cleaned', () => {
  const { rows } = readConnections([HEAD, '<img src=x onerror=alert(1)>,Lani,,,=HYPERLINK("http://x.example"),<b>Director</b>,', 'Musa\u0000\u0007,Bello\u2028Jr,,not an email,Sterling\tWave,,'].join('\n'))
  expect(rows[0]).toMatchObject({ name: '<img src=x onerror=alert(1)> Lani', org: '=HYPERLINK("http://x.example")', role: '<b>Director</b>' })
  expect(rows[1]).toMatchObject({ name: 'Musa Bello Jr', org: 'Sterling Wave', email: '' })   // what is not a plain address is not taken as one
})
test('values are kept within the lengths a contact allows', () => {
  const long = 'x'.repeat(400)
  const { rows } = readConnections([HEAD, `${long},Lani,,,${long},${long},`].join('\n'))
  expect([rows[0].name.length, rows[0].org.length, rows[0].role.length]).toEqual([120, 160, 160])
})
test('a file that is not text is known by its first bytes, whatever it is called', () => {
  expect(looksBinary(bytes(FILE))).toBe('')
  expect(looksBinary(bytes('\uFEFF' + HEAD))).toBe('')
  expect(looksBinary(new Uint8Array([0x50, 0x4b, 3, 4, 20, 0]))).toMatch(/workbook|zip/i)
  expect(looksBinary(bytes('%PDF-1.7\n'))).toMatch(/PDF/)
  expect(looksBinary(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toMatch(/picture/)
  expect(looksBinary(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]))).toMatch(/picture/)
  expect(looksBinary(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]))).toMatch(/Excel/)
  expect(looksBinary(new Uint8Array([0xff, 0xfe, 0x46, 0, 0x69, 0]))).toMatch(/text/)        // UTF-16: every other byte is zero
  expect(looksBinary(new Uint8Array(0))).toMatch(/empty/)
  expect(MAX_FILE_BYTES).toBe(5 * 1024 * 1024)
})
test('search ignores case and accents, needs every word typed, and looks in name, company and position', () => {
  const { rows } = readConnections(FILE)
  const names = (q: string, limit?: number) => searchConnections(rows, q, limit).shown.map(r => r.name)
  expect(names('')).toEqual(['Bisi Lani', 'Aisha Bello', 'Emeka Obi', 'Zoë Adébáyò'])
  expect(names('ZOE adebayo')).toEqual(['Zoë Adébáyò'])
  expect(names('studio')).toEqual(['Emeka Obi'])                                             // company and position
  expect(names('partner practice')).toEqual(['Aisha Bello'])                                 // every word, in any order
  expect(names('partner arts')).toEqual([])
  expect(names('bisi@example.org')).toEqual([])                                              // an email is not searched
  expect(searchConnections(rows, '', 2)).toMatchObject({ total: 4 }); expect(names('', 2)).toEqual(['Bisi Lani', 'Aisha Bello'])
})
test('a file of twenty thousand people is read and searched quickly', () => {
  const big = [HEAD, ...Array.from({ length: 20000 }, (_, i) => `Person${i},Family${i % 97},,,Company ${i % 311},Role ${i % 53},`)].join('\n')
  const t0 = performance.now(), { rows } = readConnections(big), t1 = performance.now()
  const hit = searchConnections(rows, 'person19999 family'), t2 = performance.now()
  expect(rows.length).toBe(20000); expect(hit.total).toBe(1)
  expect(t1 - t0).toBeLessThan(1500); expect(t2 - t1).toBeLessThan(200)
})

// ── One contact handed over by the phone's picker ────────────────────────────────────────────────────────────────
import { contactDraft } from '../../web/src/connections.js'
test('a picked contact becomes a draft: the first name, numbers in CueWho’s form once each, plain emails; what does not fit is counted', () => {
  const d = contactDraft({ name: ['  Tunde\u0000 Okafor ', 'T. Okafor'], tel: ['0803 000 0181', '+234 803 000 0181', '+44 20 7946 0181', '(01) 234 5678', ''], email: ['Tunde@Okafor.example', 'not-an-address', 'tunde@okafor.example'], address: [{ city: 'Lagos' }], icon: ['blob'] } as any)
  expect(d).toEqual({ name: 'Tunde Okafor', phone: '+2348030000181', email: 'tunde@okafor.example',
    phones: [{ value: '+2348030000181', label: 'mobile', whatsapp: false, main: true }, { value: '+442079460181', label: 'mobile', whatsapp: false, main: false }, { value: '012345678', label: 'mobile', whatsapp: false, main: false }],
    emails: [{ value: 'tunde@okafor.example', main: true }], left: { phones: 0, emails: 1 } })      // a number with no country code is kept for the member to complete; nothing of the address or picture is read
  const many = contactDraft({ name: [], tel: Array.from({ length: 9 }, (_, i) => '+23480300002' + (10 + i)), email: Array.from({ length: 6 }, (_, i) => `a${i}@example.org`) })
  expect([many.name, many.phones.length, many.emails.length, many.left]).toEqual(['', 6, 4, { phones: 3, emails: 2 }])
  expect(contactDraft(null as any)).toEqual({ name: '', phone: '', email: '', phones: [], emails: [], left: { phones: 0, emails: 0 } })
})

// After the independent review of release 2C (25 December 2026). Invented people and numbers.
import { looksBinary as bin, readConnections as readC, searchConnections as findC, contactDraft as draftC } from '../../web/src/connections.js'
const utf8 = (s: string) => new TextEncoder().encode(s)

test('LinkedIn’s file since 20 December 2026: names only, with the three columns gone or left empty', () => {
  const notes = 'Notes:\n"When exporting your connection data, you may notice that some of the email addresses are missing."\n\n'
  for (const text of [notes + 'First Name,Last Name,URL,Connected On\nAda,Obi,https://www.linkedin.example/in/ada-obi,12 Mar 2024\nBola,Sani,https://www.linkedin.example/in/bola-sani,03 Jan 2023\n',
    notes + 'First Name,Last Name,URL,Email Address,Company,Position,Connected On\nAda,Obi,https://www.linkedin.example/in/ada-obi,,,,12 Mar 2024\nBola,Sani,https://www.linkedin.example/in/bola-sani,,,,03 Jan 2023\n']) {
    const r = readC(text)
    expect(r.rows.map(x => [x.name, x.org, x.role, x.email])).toEqual([['Ada Obi', '', '', ''], ['Bola Sani', '', '', '']])
    expect(findC(r.rows, 'bola').shown.map(x => x.name)).toEqual(['Bola Sani'])
    expect(JSON.stringify(r)).not.toMatch(/linkedin|2024|2023/)            // the profile address and the date are still left where they are
  }
})

test('a number with an extension is cut at the extension, not run together into a longer number', () => {
  const d = (tel: string) => draftC({ name: ['Kemi Lawal'], tel: [tel] }).phones.map((p: any) => p.value)
  expect(d('+44 20 7946 0000 x123')).toEqual(['+442079460000'])
  expect(d('+234 803 123 4567;ext=9')).toEqual(['+2348031234567'])
  expect(d('+1 (212) 555-0100 ext. 22')).toEqual(['+12125550100'])
  expect(d('+234 803 123 4567,,88#')).toEqual(['+2348031234567'])
  expect(d('+234 803 123 4567 p 12')).toEqual(['+2348031234567'])
  expect(d('+234 (803) 123-4567')).toEqual(['+2348031234567'])                // brackets, spaces and dashes are not extensions
  // a "number" with no digits is not a number: it is counted as left out, like an email that is not one
  const junk = draftC({ name: ['Kemi Lawal'], tel: ['+', '++', 'call me', '+2348031234567'] })
  expect(junk.phones.map((p: any) => p.value)).toEqual(['+2348031234567']); expect(junk.left.phones).toBe(3)
})

test('a page, a drawing or a formatted document is refused by its first bytes, whatever its name', () => {
  for (const [what, text] of [['a web page', '<!DOCTYPE html><html><body>First Name,Last Name\nAda,Obi</body></html>'], ['a web page', '  \n<html>First Name,Last Name'], ['a web page', '\uFEFF<svg xmlns="http://www.w3.org/2000/svg"></svg>'],
    ['a web page', '<?xml version="1.0"?><rows/>'], ['a formatted document', '{\\rtf1\\ansi First Name,Last Name}'], ['a formatted document', '%!PS-Adobe-3.0']] as const) expect([text.slice(0, 12), bin(utf8(text))]).toEqual([text.slice(0, 12), what])
  expect(bin(utf8('Notes:\n"a < b"\n\nFirst Name,Last Name\nAda,Obi'))).toBe('')                                     // a real file is still text
  expect(bin(utf8('\uFEFFFirst Name,Last Name\nAda,Obi'))).toBe('')
})

test('marks that hide or reorder letters are taken out of a name, a company and a picked contact', () => {
  const sly = 'Ada\u202Egnp.exe\u202C O\u200Bbi\u00AD', r = readC('First Name,Last Name,Company\n' + sly + ',Lawal,Acme\u2066 Ltd\u2069\n')
  expect([r.rows[0].name, r.rows[0].org]).toEqual(['Adagnp.exe Obi Lawal', 'Acme Ltd'])
  expect(draftC({ name: [sly], tel: [] }).name).toBe('Adagnp.exe Obi')
  const flood = readC('First Name,Last Name\na' + '\u0301'.repeat(119) + ',Obi\n').rows[0].name                          // one letter under 119 accents
  expect([...flood].filter(c => /\p{M}/u.test(c)).length).toBeLessThanOrEqual(4)
})
