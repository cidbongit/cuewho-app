// Release 2E.1: what a QR code on a card holds, turned into draft details. Pure functions, tested line by line.
// Invented people and numbers throughout.
import { test, expect } from 'vitest'
import encodeQR from 'qr'
import { parseCode, decodePixels } from '../../web/src/qr.js'

const V3 = ['BEGIN:VCARD', 'VERSION:3.0', 'N:Bello;Musa;A.;Engr.;', 'FN:Engr. Musa A. Bello', 'ORG:Sterling Wave Logistics Ltd;Operations', 'TITLE:Managing Director',
  'TEL;TYPE=WORK,VOICE:+234 9 000 0104', 'TEL;TYPE=CELL:0803 000 0103', 'TEL;TYPE=HOME:+2348030000105', 'TEL;TYPE=FAX:+23490000199',
  'EMAIL;TYPE=INTERNET,WORK:Musa.Bello@SterlingWave.example', 'EMAIL:info@sterlingwave.example', 'URL:https://www.sterlingwave.example',
  'ADR;TYPE=WORK:;;Plot 12\\, Aminu Kano Crescent;Abuja;FCT;900001;Nigeria', 'ADR;TYPE=HOME:;;4 Private Close;Kaduna;;;Nigeria',
  'BDAY:1975-03-04', 'NOTE:Met at the port forum. Prefers calls.', 'PHOTO;ENCODING=b;TYPE=JPEG:/9j/4AAQSkZJRgABAQAAAQABAAD', 'X-SOCIALPROFILE;type=twitter:https://x.example/musa', 'END:VCARD'].join('\r\n')

test('a contact card in a code gives the name, organisation, role, every number with its kind, the emails, the website and the work address', () => {
  const c = parseCode(V3)
  expect(c.kind).toBe('contact')
  expect(c.values).toEqual({ name: 'Engr. Musa A. Bello', org: 'Sterling Wave Logistics Ltd', role: 'Managing Director', phone: '+2348030000103', email: 'musa.bello@sterlingwave.example',
    website: 'https://www.sterlingwave.example', address: 'Plot 12, Aminu Kano Crescent, Abuja, FCT, 900001, Nigeria', city: 'Abuja' })
  expect(c.main).toEqual({ label: 'mobile', whatsapp: false }) // the mobile number leads, wherever it is listed
  expect(c.phones).toEqual([{ value: '+23490000104', label: 'office', whatsapp: false }, { value: '+2348030000105', label: 'home', whatsapp: false }])
  expect(c.emails).toEqual(['info@sterlingwave.example'])
})
test('a photo, a birthday, a note, a home address and a fax number in a code are never taken', () => {
  const all = JSON.stringify(parseCode(V3))
  for (const never of ['1975', 'Prefers calls', '/9j/', 'Private Close', 'Kaduna', '0199', 'x.example']) expect(all).not.toContain(never)
})
test('older and newer forms of the contact card are read the same way', () => {
  const v21 = ['BEGIN:VCARD', 'VERSION:2.1', 'N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:Ad=C3=A9y=', '=E1=BA=B9mi;Ngozi', 'TEL;CELL:08030000142', 'TEL;WORK:+23490000143', 'EMAIL;INTERNET:ngozi@harbourlights.example', 'ORG:Harbour Lights', 'END:VCARD'].join('\r\n')
  expect(parseCode(v21)).toMatchObject({ kind: 'contact', values: { name: 'Ngozi Adéyẹmi', phone: '+2348030000142', org: 'Harbour Lights', email: 'ngozi@harbourlights.example' }, phones: [{ value: '+23490000143', label: 'office' }] })
  const v4 = 'BEGIN:VCARD\nVERSION:4.0\nFN:Tunde Bakare\nitem1.TEL;VALUE=uri;TYPE="voice,work":tel:+234-9-000-0301\nitem2.EMAIL:TUNDE@harbour.example\nORG:Harbour Co\nADR:;;12 Marina Rd;Lagos;;;NG\nEND:VCARD'
  expect(parseCode(v4)).toMatchObject({ kind: 'contact', values: { name: 'Tunde Bakare', phone: '+23490000301', email: 'tunde@harbour.example', org: 'Harbour Co', city: 'Lagos', address: '12 Marina Rd, Lagos, NG' }, main: { label: 'office' } })
  // a long line folded onto the next, as the format allows
  expect(parseCode('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Halima\r\n  Sani\r\nEND:VCARD').values.name).toBe('Halima Sani')
  // no display name: built from the parts
  expect(parseCode('BEGIN:VCARD\nN:Obi;Ada;;Dr.;\nEND:VCARD').values.name).toBe('Dr. Ada Obi')
})
test('the shorter MECARD form is read too', () => {
  const c = parseCode('MECARD:N:Okafor,Chidi;TEL:+2348030000201;TEL:08030000202;EMAIL:chidi@example.test;URL:example.test;ADR:5 Unity Road\\; Suite 2, Enugu;ORG:Okafor & Sons;NOTE:likes golf;BDAY:19800101;;')
  expect(c).toMatchObject({ kind: 'contact', values: { name: 'Chidi Okafor', phone: '+2348030000201', email: 'chidi@example.test', website: 'example.test', org: 'Okafor & Sons', address: '5 Unity Road; Suite 2, Enugu' }, phones: [{ value: '+2348030000202', label: 'mobile' }] })
  expect(JSON.stringify(c)).not.toMatch(/golf|1980/)
})
test('a code that is only a link gives the link and says it is a link; a WhatsApp link with a number gives the number, marked', () => {
  expect(parseCode('https://cards.example/p/musa-bello?ref=qr')).toEqual({ kind: 'link', values: { website: 'https://cards.example/p/musa-bello?ref=qr' }, phones: [], emails: [], main: { label: 'mobile', whatsapp: false } })
  expect(parseCode('WWW.Example.org/team')).toMatchObject({ kind: 'link', values: { website: 'WWW.Example.org/team' } })
  for (const wa of ['https://wa.me/2348030000301', 'https://wa.me/+2348030000301?text=Hello', 'https://api.whatsapp.com/send?phone=2348030000301&text=Hi', 'https://api.whatsapp.com/send/?phone=%2B2348030000301'])
    expect([wa, parseCode(wa)]).toEqual([wa, { kind: 'number', values: { phone: '+2348030000301' }, phones: [], emails: [], main: { label: 'mobile', whatsapp: true } }])
  expect(parseCode('https://wa.me/qr/ABCDEFGH1234').kind).toBe('link') // a WhatsApp code with no number in it is only a link
})
test('a code that holds a number or an email gives that', () => {
  expect(parseCode('tel:+234 803 000 0401')).toMatchObject({ kind: 'number', values: { phone: '+2348030000401' }, main: { whatsapp: false } })
  expect(parseCode('SMSTO:08030000402:Hello')).toMatchObject({ kind: 'number', values: { phone: '+2348030000402' } })
  expect(parseCode('mailto:Ada@Example.test?subject=Hi')).toMatchObject({ kind: 'email', values: { email: 'ada@example.test' } })
})
test('anything else is not a contact card, and nothing is taken from it', () => {
  for (const other of ['WIFI:T:WPA;S:Office;P:secret-password;;', 'Table 12', '', '   ', 'bitcoin:1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa', 'javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd',
    'BEGIN:VEVENT\nSUMMARY:Launch\nEND:VEVENT', 'tel:', 'mailto:not-an-address', null, undefined, 42])
    expect([String(other), parseCode(other as any)]).toEqual([String(other), { kind: 'other', values: {}, phones: [], emails: [], main: { label: 'mobile', whatsapp: false } }])
})
test('what a code holds is kept within the lengths of the form, and stays plain text', () => {
  const long = 'BEGIN:VCARD\nFN:' + 'A'.repeat(400) + '\nORG:<img src=x onerror=alert(1)>\nTITLE:' + 'T'.repeat(400) + '\nURL:javascript:alert(1)\nEMAIL:not an email\nTEL:call me\n' + Array.from({ length: 12 }, (_, i) => 'TEL:+23480300005' + String(i).padStart(2, '0')).join('\n') + '\nEND:VCARD'
  const c = parseCode(long)
  expect(c.values.name.length).toBe(120); expect(c.values.role.length).toBe(160); expect(c.values.org).toBe('<img src=x onerror=alert(1)>') // shown as text, like anything typed
  expect(c.values.website).toBeUndefined(); expect(c.values.email).toBeUndefined()
  expect(c.values.phone).toBe('+2348030000500'); expect(c.phones).toHaveLength(5) // the main one and five more: six in all
  expect(parseCode('BEGIN:VCARD\n' + 'X'.repeat(9000)).kind).toBe('other') // a very long code is cut, not choked on; with nothing usable in it, nothing is taken
})

// The built-in reader, for phones that have none of their own. A code is drawn as pixels and read back.
function drawn(text: string, scale = 6, margin = 4) {
  const m = encodeQR(text, 'raw'), n = m.length, side = (n + margin * 2) * scale, data = new Uint8ClampedArray(side * side * 4).fill(255)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
    const i = (((y + margin) * scale + dy) * side + (x + margin) * scale + dx) * 4; data[i] = data[i + 1] = data[i + 2] = 0
  }
  return { width: side, height: side, data }
}
test('the built-in reader reads a code from its pixels and says where in the picture it was', () => {
  const got = decodePixels(drawn(V3, 4))
  expect(got?.text.replace(/\r/g, '')).toBe(V3.replace(/\r/g, ''))
  expect(got?.box.width).toBeGreaterThan(100); expect(got?.box.x).toBeGreaterThanOrEqual(0)
  expect(decodePixels({ width: 200, height: 200, data: new Uint8ClampedArray(200 * 200 * 4).fill(255) })).toBeNull() // a blank picture has no code
  expect(decodePixels(drawn('https://wa.me/2348030000301'))?.text).toBe('https://wa.me/2348030000301')
})
