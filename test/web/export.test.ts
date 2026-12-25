// The "People and notes" file a member opens in a spreadsheet: a real Excel workbook, one row per person and note.
// It was a .csv until 23 December 2026, when Excel on Felix's computer showed the first header as ï»¿"Name": that
// program did not understand the file's encoding marker. A workbook has no encoding to guess, and its cells are text.
import { test, expect } from 'vitest'
import { crc32 } from 'node:zlib'
import { toXlsx, toXlsxAll, sheetsOf, rowsOf, fileName, XLSX_TYPE } from '../../web/src/export.js'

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
  expect(fileName('workbook', '2026-12-23')).toBe('cuewho-everything-2026-12-23.xlsx')
  expect(fileName('people', '2026-12-23')).toBe('cuewho-people-and-notes-2026-12-23.xlsx')
  expect(XLSX_TYPE).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
})

// 23 December 2026: Felix asked for a readable version of "Export everything". One workbook, a sheet for each kind of
// record, people shown by name, stored codes shown in the words the screens use, times in Lagos time.
const all = {
  format: 'cuewho-export-1', exportedAt: '2026-12-23T15:37:13.116Z', readme: 'Your CueWho records. This file was built when you asked for it and CueWho keeps no copy of it.',
  account: { displayName: 'Felix', timezone: 'Africa/Lagos', reminders: true },
  people: [person('p1', 'Kunle Ade', { organisation: 'Kalmev', tie: 2, relationship: 'Schoolmate', createdAt: '2026-12-23T03:59:59Z' }), person('p2', 'Wajah', { state: 'blocked', tie: 0, createdAt: '2026-12-22T23:30:00Z' })],
  details: [note('p1', 'offered to review our fleet', { kind: 'offer', tags: ['product testing'], searchable: true, sourceKind: 'Reviewed note', observedOn: '2026-12-23' }), note('p2', '=cmd', { disputed: true, sourceKind: 'pasted' })],
  routes: [{ id: 'l1', viaId: 'p1', targetId: 'p2', relation: 'can_introduce', sourceNote: 'Offered at breakfast', observedOn: '2026-12-20', active: true }],
  followUps: [{ id: 't1', personId: 'p1', projectId: 'j1', direction: 'theirs', action: 'request_intro', summary: 'Check out Kalmev', tags: ['ev'], dueOn: '2026-12-24', status: 'open', outcome: '', createdAt: '2026-12-23T03:59:59Z' },
    { id: 't2', personId: 'p2', projectId: null, direction: 'mine', action: 'promise', summary: 'Send the PRD', tags: [], dueOn: null, status: 'done', outcome: 'Sent', createdAt: '2026-12-23T14:46:14Z' }],
  history: [{ id: 'e1', personId: 'p1', taskId: 't1', kind: 'met', happenedAt: '2026-12-23T23:30:00Z', summary: 'DFSummit · Abuja' }],
  projects: [{ id: 'j1', title: 'Fleet pilot', purpose: 'Ten cars', archived: false, createdAt: '2026-12-20T10:00:00Z' }],
  questions: [{ id: 'q1', projectId: 'j1', brief: 'Who can advise on EV charging?', helpType: 'hands_on', status: 'stale', createdAt: '2026-12-23T07:28:14Z', needs: [{ label: 'EV charging' }, { label: 'Mentoring' }], review: { useful: true, newValue: null },
    cards: [{ personId: 'p2', slot: 2, drafts: {} }, { personId: 'p1', slot: 1, drafts: { whatsapp: { subject: '', body: 'Hi Kunle' }, email: { subject: 'Charging', body: 'Dear Kunle' } } }, { personId: 'gone', slot: null, drafts: {} }] },
    { id: 'q2', projectId: null, brief: 'ride fleet', helpType: 'advice', status: 'empty', createdAt: '2026-12-23T08:00:00Z', needs: [], cards: [], review: { useful: null, newValue: null } }],
}
const sheet = (name: string) => sheetsOf(all).find(s => s.name === name)!.rows

test('one sheet for each kind of record, in a fixed order, each with its header', () => {
  expect(sheetsOf(all).map(s => [s.name, s.rows.length])).toEqual([['About', 6], ['People', 3], ['Notes', 3], ['Meetings', 2], ['Follow-ups', 3], ['History', 2], ['Routes', 2], ['Projects', 2], ['Questions', 3], ['Drafts', 3], ['My cards', 1], ['Other cards', 1], ['Merges', 1]])
  for (const s of sheetsOf(all)) { expect([s.name, s.widths.length]).toEqual([s.name, s.rows[0].length]); for (const r of s.rows) expect([s.name, r.length]).toEqual([s.name, s.rows[0].length]) }
})
test('people are shown by name, stored codes in the screens’ words, and times in Lagos time', () => {
  expect(sheet('People')).toEqual([['Name', 'Organisation', 'Role', 'City', 'Where you met', 'Email', 'Phone', 'How you know them', 'Closeness', 'Status', 'Added', 'Website', 'Work address', 'Came from', 'Other phones', 'Other emails', 'On WhatsApp'],
    ['Kunle Ade', 'Kalmev', '', '', '', '', '', 'Schoolmate', 'Worked together', 'Active', '2026-12-23 04:59', '', '', 'Typed', '', '', ''], ['Wajah', '', '', '', '', '', '', '', 'Other', 'Do not contact', '2026-12-23 00:30', '', '', 'Typed', '', '', '']])
  expect(sheet('Notes')[1]).toEqual(['Kunle Ade', 'Offer', 'offered to review our fleet', '2026-12-23', 'product testing', 'Reviewed note', 'Yes', 'No'])
  expect(sheet('Notes')[2]).toEqual(['Wajah', 'Private note', '=cmd', '2026-12-20', '', 'Pasted', 'No', 'Yes']) // the stored source, with a capital
  expect(sheet('Follow-ups').slice(1)).toEqual([['Kunle Ade', 'They owe you', 'Request introduction', 'Check out Kalmev', '2026-12-24', 'Open', '', 'Fleet pilot', 'ev', '2026-12-23 04:59'],
    ['Wajah', 'You owe them', 'Promise', 'Send the PRD', '', 'Done', 'Sent', '', '', '2026-12-23 15:46']])
  expect(sheet('History')[1]).toEqual(['Kunle Ade', 'Met', '2026-12-24 00:30', 'DFSummit · Abuja']) // 23:30 UTC is the next day in Lagos
  expect(sheet('Routes')[1]).toEqual(['Kunle Ade', 'Wajah', 'Can introduce', 'Offered at breakfast', '2026-12-20', 'Yes'])
  expect(sheet('Projects')[1]).toEqual(['Fleet pilot', 'Ten cars', 'No', '2026-12-20 11:00'])
})
test('a question lists the people suggested in order; an out-of-date one says so; its drafts are on their own sheet', () => {
  expect(sheet('Questions').slice(1)).toEqual([
    ['Who can advise on EV charging?', 'Hands-on work', 'Fleet pilot', '2026-12-23 08:28', 'Out of date', 'EV charging; Mentoring', '1. Kunle Ade; 2. Wajah', 'Yes'],
    ['ride fleet', 'Advice', '', '2026-12-23 09:00', 'No one found', '', '', '']])
  expect(sheet('Drafts')).toEqual([['Question', 'Person', 'Channel', 'Subject', 'Message'], ['Who can advise on EV charging?', 'Kunle Ade', 'WhatsApp', '', 'Hi Kunle'], ['Who can advise on EV charging?', 'Kunle Ade', 'Email', 'Charging', 'Dear Kunle']])
})
test('the About sheet says what the file is, when it was made and whose it is', () => {
  expect(sheet('About')).toEqual([['Your CueWho records', ''], ['Exported', '2026-12-23 16:37 (Lagos time)'], ['Member', 'Felix'], ['About this file', all.readme],
    ['Sheets', 'People, Notes, Meetings, Follow-ups, History, Routes, Projects, Questions, Drafts, My cards, Other cards, Merges'], ['Times', 'Lagos time. Dates are days in Lagos.']])
})
test('the workbook holds every sheet as its own part, named in order, and every cell is still text', () => {
  const parts = unzip(toXlsxAll(all))
  expect(Object.keys(parts).filter(n => n.startsWith('xl/worksheets/'))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(i => `xl/worksheets/sheet${i}.xml`))
  expect([...parts['xl/workbook.xml'].matchAll(/<sheet name="([^"]+)" sheetId="(\d+)" r:id="rId(\d+)"\/>/g)].map(m => [m[1], m[2], m[3]])).toEqual(
    ['About', 'People', 'Notes', 'Meetings', 'Follow-ups', 'History', 'Routes', 'Projects', 'Questions', 'Drafts', 'My cards', 'Other cards', 'Merges'].map((n, i) => [n, String(i + 1), String(i + 1)]))
  for (let i = 1; i <= 12; i++) { expect(parts['[Content_Types].xml']).toContain(`/xl/worksheets/sheet${i}.xml`); expect(parts['xl/_rels/workbook.xml.rels']).toContain(`Target="worksheets/sheet${i}.xml"`) }
  expect(parts['xl/_rels/workbook.xml.rels']).toContain('Target="styles.xml"')
  expect(cells(parts['xl/worksheets/sheet2.xml']).map(r => r.map(c => c[0]))).toEqual(sheet('People').map(r => r.filter((c: string) => c !== '')))
  const notes = parts['xl/worksheets/sheet3.xml']
  expect(notes).not.toContain('<f>'); expect(cells(notes)[2].find(c => c[0] === '=cmd')).toEqual(['=cmd', '2'])
  expect(Object.keys(unzip(toXlsx(all))).filter(n => n.startsWith('xl/worksheets/'))).toEqual(['xl/worksheets/sheet1.xml']) // "People and notes" is still one sheet
})
test('an empty account gives every sheet with its header and nothing else', () => {
  expect(sheetsOf({}).map(s => [s.name, s.rows.length])).toEqual([['About', 6], ['People', 1], ['Notes', 1], ['Meetings', 1], ['Follow-ups', 1], ['History', 1], ['Routes', 1], ['Projects', 1], ['Questions', 1], ['Drafts', 1], ['My cards', 1], ['Other cards', 1], ['Merges', 1]])
  expect(Object.keys(unzip(toXlsxAll({}))).length).toBe(5 + 13)
})

// Release 2A: meetings and the new person fields
test('the workbook has a Meetings sheet, and People shows the website, work address and where the person came from', () => {
  const d = { ...all, people: [{ ...all.people[0], website: 'example.org', workAddress: '12 Marina Road, Lagos', source: 'card' }, ...all.people.slice(1)],
    history: [...all.history, { id: 'm1', personId: all.people[0].id, kind: 'met', happenedAt: '2026-12-20T11:00:00Z', summary: 'Forum · Eko Hotel', meeting: { event: 'Forum', venue: 'Eko Hotel', note: '=Spoke after the panel' } },
      { id: 'm2', personId: all.people[0].id, kind: 'met', happenedAt: '2026-12-10T09:00:00Z', summary: 'Coffee at the hub', meeting: null }] }
  const sheets = sheetsOf(d), names = sheets.map(s => s.name)
  expect(names).toEqual(['About', 'People', 'Notes', 'Meetings', 'Follow-ups', 'History', 'Routes', 'Projects', 'Questions', 'Drafts', 'My cards', 'Other cards', 'Merges'])
  const meetings = sheets.find(s => s.name === 'Meetings')!
  expect(meetings.rows[0]).toEqual(['Person', 'Date', 'Event or occasion', 'Where', 'Your note'])
  expect(meetings.rows.slice(1)).toEqual([[all.people[0].displayName, '2026-12-24', 'DFSummit · Abuja', '', ''], // a met line from before release 2A, on its Lagos day
    [all.people[0].displayName, '2026-12-20', 'Forum', 'Eko Hotel', '=Spoke after the panel'], [all.people[0].displayName, '2026-12-10', 'Coffee at the hub', '', '']])
  expect(meetings.widths.length).toBe(5)
  const people = sheets.find(s => s.name === 'People')!
  expect(people.rows[0].slice(-6, -3)).toEqual(['Website', 'Work address', 'Came from']); expect(people.widths.length).toBe(people.rows[0].length)
  expect(people.rows[1].slice(-6, -3)).toEqual(['example.org', '12 Marina Road, Lagos', 'Business card'])
  expect(people.rows[2].slice(-6, -3)).toEqual(['', '', 'Typed'])
  expect(sheets.find(s => s.name === 'About')!.rows.find(r => r[0] === 'Sheets')![1]).toContain('Meetings')
  expect(toXlsxAll(d).length).toBeGreaterThan(1000)
})
// Release 2B
test('when photos are held, the About sheet says how many and that they are not in the file', () => {
  const rows = sheetsOf({ ...all, photos: { selfies: 2, cards: 1 } }).find(s => s.name === 'About')!.rows
  expect(rows).toContainEqual(['Photos', '2 meeting selfies and 1 card picture are held in CueWho. They are not in this file.'])
  expect(sheetsOf({ ...all, photos: { selfies: 0, cards: 0 } }).find(s => s.name === 'About')!.rows.map(r => r[0])).not.toContain('Photos')
  expect(sheetsOf({ ...all, photos: { selfies: 1, cards: 0 } }).find(s => s.name === 'About')!.rows).toContainEqual(['Photos', '1 meeting selfie is held in CueWho. It is not in this file.'])
})

// Release 2D.1
test('a person’s other numbers and emails have their own columns, and the numbers on WhatsApp are named', () => {
  const data = { people: [{ id: 'p1', displayName: 'Ada', state: 'active', tie: 1, createdAt: '2026-12-23T03:59:00Z', phoneE164: '+2348030000001', email: 'ada@example.test',
    phones: [{ value: '+2348030000001', label: 'mobile', whatsapp: true, main: true }, { value: '+2348030000002', label: 'office', whatsapp: false, main: false }, { value: '+14045550103', label: 'other', whatsapp: true, main: false }],
    emails: [{ value: 'ada@example.test', main: true }, { value: 'office@example.test', main: false }] }] }
  const people = sheetsOf(data).find(s => s.name === 'People')!
  expect(people.rows[0].slice(-3)).toEqual(['Other phones', 'Other emails', 'On WhatsApp']); expect(people.widths.length).toBe(people.rows[0].length)
  expect(people.rows[1].slice(5, 7)).toEqual(['ada@example.test', '+2348030000001'])
  expect(people.rows[1].slice(-3)).toEqual(['+2348030000002 (Office); +14045550103 (Other)', 'office@example.test', '+2348030000001; +14045550103'])
})
test('contact photos are counted with the others, and a list of three reads properly', () => {
  const about = (photos: any) => sheetsOf({ ...all, photos }).find(s => s.name === 'About')!.rows
  expect(about({ selfies: 2, cards: 1, contacts: 3 })).toContainEqual(['Photos', '2 meeting selfies, 1 card picture and 3 contact photos are held in CueWho. They are not in this file.'])
  expect(about({ selfies: 0, cards: 0, contacts: 1 })).toContainEqual(['Photos', '1 contact photo is held in CueWho. It is not in this file.'])
})

// Release 2E.2: the member's own cards have a sheet of their own.
test('the member’s own cards are listed in order, with the lines they switched off named in words', () => {
  const rows = sheetsOf({ ...all, myCards: [
    { id: 'c1', label: 'Harbour', displayName: 'Ngozi Adeyemi', roleTitle: 'Managing Director', organisation: 'Harbour Logistics', phones: ['+2348005550142', '+2348005550143'], email: 'ngozi@harbour.example', website: 'harbour.example', city: 'Lagos', colour: 'violet', hidden: ['phone2', 'city'] },
    { id: 'c2', label: '', displayName: 'Ngozi A.', roleTitle: '', organisation: '', phones: [], email: '', website: '', city: '', colour: 'green', hidden: [] }] }).find(s => s.name === 'My cards')!.rows
  expect(rows).toEqual([['Card', 'Label', 'Name', 'Role', 'Organisation', 'Phone', 'Second phone', 'Email', 'Website', 'City', 'Colour', 'Switched off'],
    ['1 (main)', 'Harbour', 'Ngozi Adeyemi', 'Managing Director', 'Harbour Logistics', '+2348005550142', '+2348005550143', 'ngozi@harbour.example', 'harbour.example', 'Lagos', 'Violet', 'Second phone, City'],
    ['2', '', 'Ngozi A.', '', '', '', '', '', '', '', 'Green', '']])
})

// Release 2E.3: a contact's other cards have a sheet of their own, one row for each card.
test('each contact’s other cards are listed by the contact’s name, counted from card 2', () => {
  const d = { ...all, people: [{ ...all.people[0], otherCards: [{ id: 'k1', roleTitle: 'Chair', organisation: 'Bello Farms', website: 'bellofarms.example', workAddress: '1 Farm Road', city: 'Kano', phones: ['+2348030000199', '+2348030000198'], emails: ['m@bellofarms.example'] }, { id: 'k2', roleTitle: '', organisation: 'Guild', website: '', workAddress: '', city: '', phones: [], emails: [] }] }, ...all.people.slice(1)] }
  expect(sheetsOf(d).find(s => s.name === 'Other cards')!.rows).toEqual([['Person', 'Card', 'Role', 'Organisation', 'Website', 'Work address', 'City', 'Phones', 'Emails'],
    [all.people[0].displayName, '2', 'Chair', 'Bello Farms', 'bellofarms.example', '1 Farm Road', 'Kano', '+2348030000199; +2348030000198', 'm@bellofarms.example'], [all.people[0].displayName, '3', '', 'Guild', '', '', '', '', '']])
})
