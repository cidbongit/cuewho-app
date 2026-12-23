// The "People and notes" file a member opens in a spreadsheet: a real Excel workbook, one row per person and note.
// It was a .csv until 23 December 2026, when Excel on Felix's computer showed the first header as ï»¿"Name": that
// program did not understand the file's encoding marker. A workbook has no encoding to guess, and its cells are text.
import { test, expect } from 'vitest'
import { crc32 } from 'node:zlib'
import { toXlsx, rowsOf, fileName, XLSX_TYPE } from '../../web/src/export.js'

const person = (id: string, displayName: string, more: object = {}) => ({ id, displayName, organisation: '', roleTitle: '', city: '', metAt: '', email: '', phoneE164: '', state: 'active', ...more })
const note = (personId: string, body: string, more: object = {}) => ({ id: 'f' + body.length, personId, kind: 'note', body, observedOn: '2026-12-20', tags: [], searchable: false, disputed: false, ...more })
const HEAD = ['Name', 'Organisation', 'Role', 'City', 'Where you met', 'Email', 'Phone', 'Status', 'Note type', 'Note', 'Note date', 'Tags', 'Used for matching']

/** An independent reader of the zip the workbook is: every entry's name and text, with its checksum verified. */
function unzip(bytes: Uint8Array): Record<string, string> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), out: Record<string, string> = {}
  let end = bytes.length - 22; expect(v.getUint32(end, true)).toBe(0x06054b50)
  const count = v.getUint16(end + 10, true); let at = v.getUint32(end + 16, true)
  expect(v.getUint16(end + 8, true)).toBe(count)
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50)
    const method = v.getUint16(at + 10, true), crc = v.getUint32(at + 16, true), size = v.getUint32(at + 20, true), usize = v.getUint32(at + 24, true)
    const nameLen = v.getUint16(at + 28, true), extra = v.getUint16(at + 30, true), comment = v.getUint16(at + 32, true), local = v.getUint32(at + 42, true)
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLen))
    expect([name, method, size]).toEqual([name, 0, usize]) // stored, not compressed
    expect(v.getUint32(local, true)).toBe(0x04034b50)
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), body = bytes.subarray(start, start + size)
    expect([name, crc32(body) >>> 0]).toEqual([name, crc])
    expect([name, v.getUint32(local + 14, true), v.getUint32(local + 18, true)]).toEqual([name, crc, size]) // the local header agrees
    out[name] = new TextDecoder('utf-8', { fatal: true }).decode(body)
    at += 46 + nameLen + extra + comment
  }
  return out
}
const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
/** The sheet as rows of [text, style] read back from its XML. */
function cells(sheet: string): Array<Array<[string, string]>> {
  return [...sheet.matchAll(/<row r="(\d+)">(.*?)<\/row>/gs)].map(r => [...r[2].matchAll(/<c r="([A-Z]+)\d+"(?: s="(\d+)")? t="inlineStr"><is><t xml:space="preserve">(.*?)<\/t><\/is><\/c>/gs)].map(c => [unescape(c[3]), c[2] ?? '0'] as [string, string]))
}
const data = { people: [person('p1', 'Ada Obi', { organisation: 'Kalmev', roleTitle: 'Engineer', city: 'Abuja', metAt: 'Summit', email: 'ada@example.test', phoneE164: '+2348030000000' }), person('p2', 'Bola Ade', { state: 'archived' })],
  details: [note('p1', 'Offered studio time', { kind: 'offer', tags: ['studio', 'audio'], searchable: true }), note('p1', 'Prefers mornings')] }

test('a header, then one row per person and note; a person with no notes still has a row', () => {
  expect(rowsOf(data)).toEqual([
    HEAD,
    ['Ada Obi', 'Kalmev', 'Engineer', 'Abuja', 'Summit', 'ada@example.test', '+2348030000000', 'Active', 'Offer', 'Offered studio time', '2026-12-20', 'studio; audio', 'Yes'],
    ['Ada Obi', 'Kalmev', 'Engineer', 'Abuja', 'Summit', 'ada@example.test', '+2348030000000', 'Active', 'Private note', 'Prefers mornings', '2026-12-20', '', 'No'],
    ['Bola Ade', '', '', '', '', '', '', 'Archived', '', '', '', '', ''],
  ])
})
test('the workbook is a well-formed zip with the parts Excel needs, and nothing else', () => {
  const bytes = toXlsx(data); expect(bytes).toBeInstanceOf(Uint8Array)
  expect([...bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4])
  const parts = unzip(bytes)
  expect(Object.keys(parts)).toEqual(['[Content_Types].xml', '_rels/.rels', 'xl/workbook.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/worksheets/sheet1.xml'])
  for (const [name, xml] of Object.entries(parts)) { expect([name, xml.startsWith('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>')]).toEqual([name, true]); expect(xml).not.toContain('\ufeff') }
  expect(parts['xl/workbook.xml']).toContain('<sheet name="People and notes" sheetId="1" r:id="rId1"/>')
  expect(parts['[Content_Types].xml']).toContain('/xl/worksheets/sheet1.xml'); expect(parts['xl/_rels/workbook.xml.rels']).toContain('worksheets/sheet1.xml')
})
test('the sheet holds exactly the rows, the first cell is the word Name, and the header is marked bold and kept in view', () => {
  const sheet = unzip(toXlsx(data))['xl/worksheets/sheet1.xml'], got = cells(sheet)
  expect(got.map(r => r.map(c => c[0]))).toEqual(rowsOf(data).map(r => r.filter((_, i) => true)).map(r => r.filter(c => c !== '')))
  expect(got[0][0]).toEqual(['Name', '1']); expect(got[0].every(c => c[1] === '1')).toBe(true)
  expect(sheet).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>')
  expect(sheet).toContain('<dimension ref="A1:M4"/>')
  expect(sheet).toMatch(/<c r="G2" s="2" t="inlineStr"><is><t xml:space="preserve">\+2348030000000<\/t>/) // the phone number, as text
})
test('every cell is text, so nothing can run as a formula; a cell that looks like one is also marked to stay text if edited', () => {
  for (const evil of ['=HYPERLINK("http://x","click")', '+1+1', '-2+3', '@SUM(A1)', '=1+1;=2+2', '\t=cmd']) {
    const sheet = unzip(toXlsx({ people: [person('p1', evil)], details: [note('p1', evil)] }))['xl/worksheets/sheet1.xml']
    expect([evil, sheet.includes('<f>'), /<c [^>]*t="(?!inlineStr)/.test(sheet), /<c r="[A-Z]+\d+"(?: s="\d+")?>/.test(sheet)]).toEqual([evil, false, false, false])
    const row = cells(sheet)[1]
    expect(row[0]).toEqual([evil.replace(/^\t/, '\t'), '2']); expect(row.find(c => c[0] === evil)).toBeTruthy()
  }
  const plain = cells(unzip(toXlsx(data))['xl/worksheets/sheet1.xml'])[1]
  expect(plain[0]).toEqual(['Ada Obi', '0'])
})
test('names and notes in any script, markup characters, line breaks and control characters survive or are made safe', () => {
  const body = 'Ọláyínká said: 5 < 6 & "that" > nothing\nsecond line 名前 😀'
  const sheet = unzip(toXlsx({ people: [person('p1', 'Ọláyínká Ñ')], details: [note('p1', body), note('p1', 'bell\u0007 and null\u0000 and lone \ud83d end'), note('p1', 'literal _x000D_ stays as typed')] }))['xl/worksheets/sheet1.xml']
  const got = cells(sheet)
  expect(got[1][0][0]).toBe('Ọláyínká Ñ'); expect(got[1].map(c => c[0])).toContain(body)
  expect(got[2].map(c => c[0])).toContain('bell and null and lone \ufffd end') // characters a workbook cannot hold are dropped or replaced
  expect(sheet).toContain('literal _x005F_x000D_ stays as typed')              // so Excel shows the eight characters as typed
  expect(sheet).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/)
})
test('a note whose person is not in the file is left out, and nothing else of the export is in the workbook', () => {
  const text = Object.values(unzip(toXlsx({ people: [person('p1', 'Ada Obi')], details: [note('gone', 'orphan')], questions: [{ brief: 'secret question' }], followUps: [{ summary: 'a promise' }] } as any))).join('\n')
  expect(text).not.toContain('orphan'); expect(text).not.toContain('secret question'); expect(text).not.toContain('a promise')
})
test('an empty account still gives a workbook with the header row', () => {
  expect(cells(unzip(toXlsx({}))['xl/worksheets/sheet1.xml']).map(r => r.map(c => c[0]))).toEqual([HEAD])
})
test('file names carry the kind and the day, and the workbook has Excel’s own file type', () => {
  expect(fileName('everything', '2026-12-23')).toBe('cuewho-everything-2026-12-23.json')
  expect(fileName('people', '2026-12-23')).toBe('cuewho-people-and-notes-2026-12-23.xlsx')
  expect(XLSX_TYPE).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
})
