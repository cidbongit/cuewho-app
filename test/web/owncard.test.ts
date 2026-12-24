// Release 2E.2: the member's own card as contact-file text and as a QR code, made on the phone.
// Every name, number and organisation here is invented.
import { test, expect } from 'vitest'
import { decodeQR } from 'qr/decode.js'
import { cardLines, vcardOf, codeOf, fileName, plainText, CODE_LIMIT } from '../../web/src/owncard.js'
import { parseCode } from '../../web/src/qr.js'

const card = (o: any = {}) => ({ id: 'c1', label: 'Harbour', displayName: 'Ngozi Adeyemi', roleTitle: 'Managing Director', organisation: 'Harbour Logistics', phones: ['+2348005550142', '+2348005550143'], email: 'ngozi@harbour.example', website: 'harbour.example', city: 'Lagos', colour: 'violet', hidden: [], ...o })
/** The picture a phone would show: each module of the code as a 4-pixel square, dark on white. */
function picture(modules: boolean[][]) {
  const s = 4, n = modules.length * s, data = new Uint8ClampedArray(n * n * 4)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = modules[Math.floor(y / s)][Math.floor(x / s)] ? 0 : 255, i = (y * n + x) * 4; data[i] = data[i + 1] = data[i + 2] = v; data[i + 3] = 255 }
  return { width: n, height: n, data }
}

test('the contact file reads back as the same card', () => {
  const read = parseCode(vcardOf(card()))
  expect(read.kind).toBe('contact')
  expect(read.values).toMatchObject({ name: 'Ngozi Adeyemi', role: 'Managing Director', org: 'Harbour Logistics', phone: '+2348005550142', email: 'ngozi@harbour.example', website: 'harbour.example', city: 'Lagos' })
  expect(read.phones.map(p => p.value)).toEqual(['+2348005550143'])
})
test('a line switched off appears nowhere: not in the lines, the file, the plain text or the code', () => {
  const c = card({ hidden: ['phone2', 'email', 'city', 'role'] })
  expect(cardLines(c)).toEqual({ name: 'Ngozi Adeyemi', role: '', organisation: 'Harbour Logistics', phones: ['+2348005550142'], email: '', website: 'harbour.example', city: '' })
  const made = codeOf(c) as any
  for (const text of [vcardOf(c), plainText(c), decodeQR(picture(made.modules))]) {
    expect(text).toContain('Harbour Logistics'); expect(text).toContain('+2348005550142')
    expect(text).not.toMatch(/5550143|ngozi@|Lagos|Managing/)
  }
  expect(cardLines(card({ hidden: ['phone1'] })).phones).toEqual(['+2348005550143'])
  expect(cardLines(card({ hidden: ['organisation', 'website'] }))).toMatchObject({ organisation: '', website: '' })
})
test('the file holds nothing but the card: no label, no id, no colour, no made-with line', () => {
  const text = vcardOf(card({ label: 'Secret label' }))
  expect(text).not.toMatch(/Secret label|c1|violet|CueWho|PRODID|NOTE|PHOTO|BDAY/i)
  expect(text.split('\r\n')[0]).toBe('BEGIN:VCARD'); expect(text.trimEnd().split('\r\n').at(-1)).toBe('END:VCARD')
})
test('commas, semicolons, backslashes and line breaks in a value cannot break the file or add a line to it', () => {
  const c = card({ organisation: 'Adeyemi; Bello, Partners', roleTitle: 'Partner\nTEL:+2348000000000', displayName: 'Ngozi \\ Adeyemi' })
  const text = vcardOf(c), read = parseCode(text)
  expect(text.split('\r\n').filter(l => /^TEL/.test(l)).length).toBe(2)
  expect(read.values).toMatchObject({ org: 'Adeyemi; Bello, Partners', name: 'Ngozi \\ Adeyemi' }); expect(read.values.role).toContain('Partner')
  expect([read.values.phone, ...read.phones.map(p => p.value)]).not.toContain('+2348000000000')
})
test('the code decodes back to exactly the contact file', () => {
  const c = card(), made = codeOf(c) as any
  expect(made.tooLong).toBeUndefined()
  expect(decodeQR(picture(made.modules))).toBe(vcardOf(c))
  expect(made.svg).toMatch(/^<svg[^>]+viewBox="0 0 \d+ \d+"/); expect(made.svg).not.toMatch(/<script|href|Ngozi/)
  expect(made.bytes).toBe(new TextEncoder().encode(vcardOf(c)).length); expect(made.bytes).toBeLessThanOrEqual(CODE_LIMIT)
})
test('a name with accents survives the code', () => {
  const c = card({ displayName: 'Ngọzi Adéyẹmí', organisation: 'Ọja Àgbẹ̀' }), made = codeOf(c) as any
  expect(parseCode(decodeQR(picture(made.modules))).values).toMatchObject({ name: 'Ngọzi Adéyẹmí', org: 'Ọja Àgbẹ̀' })
})
test('a card too long to read easily makes no code and names the longest line to shorten', () => {
  const long = codeOf(card({ website: 'harbour.example/' + 'a'.repeat(220), roleTitle: 'x'.repeat(150), organisation: 'y'.repeat(150) })) as any
  expect(long).toEqual({ tooLong: true, shorten: 'Website' })
  expect((codeOf(card({ organisation: 'y'.repeat(160), roleTitle: 'x'.repeat(150), displayName: 'z'.repeat(120), website: '' })) as any).shorten).toBe('Organisation')
  // switching the long line off brings the code back
  expect((codeOf(card({ website: 'harbour.example/' + 'a'.repeat(220), roleTitle: 'x'.repeat(150), organisation: 'y'.repeat(150), hidden: ['website', 'role'] })) as any).tooLong).toBeUndefined()
})
test('the file is named for the person and the business, with nothing a phone would refuse in a file name', () => {
  expect(fileName(card())).toBe('Ngozi Adeyemi - Harbour Logistics.vcf')
  expect(fileName(card({ displayName: 'Ngozi/Adeyemi: "MD"', organisation: 'A&B <Ltd>' }))).toBe('Ngozi Adeyemi MD - A B Ltd.vcf')
  expect(fileName(card({ organisation: '', hidden: [] }))).toBe('Ngozi Adeyemi.vcf')
  expect(fileName(card({ hidden: ['organisation'] }))).toBe('Ngozi Adeyemi.vcf')
})
test('the plain text for copying lists the lines that are on, one to a line', () => {
  expect(plainText(card({ hidden: ['phone2'] }))).toBe('Ngozi Adeyemi\nManaging Director\nHarbour Logistics\n+2348005550142\nngozi@harbour.example\nharbour.example\nLagos')
})
