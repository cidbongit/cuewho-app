// Files a member can take away, all built from one answer of the service's export:
//   the data file (.json), saved as it arrives, for another system to read;
//   "Everything" as an Excel workbook, a sheet for each kind of record, for a person to read;
//   "People and notes" as an Excel workbook with one sheet: one row per person and note.
//
// Why a workbook and not a .csv: a .csv has no stated encoding, and on 23 December 2026 Excel showed the first header
// of ours as ï»¿"Name". A workbook is UTF-8 by definition. Its cells here are all text, so nothing typed or pasted into
// a note can run as a formula. The file is written by hand (six small XML parts in an uncompressed zip): no library.
import { label } from '../../supabase/functions/_shared/labels.js'

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const HEAD = ['Name', 'Organisation', 'Role', 'City', 'Where you met', 'Email', 'Phone', 'Status', 'Note type', 'Note', 'Note date', 'Tags', 'Used for matching']
const WIDTHS = [24, 22, 20, 14, 22, 28, 18, 10, 14, 60, 12, 24, 12]
const named = (kind, v) => { try { return label(kind, v) } catch { return String(v ?? '') } }

/** The rows of the sheet, header first. @param {{people?: any[], details?: any[]}} data the service's export */
export function rowsOf(data) {
  const notes = new Map()
  for (const f of data.details ?? []) { if (!notes.has(f.personId)) notes.set(f.personId, []); notes.get(f.personId).push(f) }
  const rows = [HEAD]
  for (const p of data.people ?? []) {
    const who = [p.displayName, p.organisation, p.roleTitle, p.city, p.metAt, p.email, p.phoneE164, named('state', p.state)].map(v => v == null ? '' : String(v))
    const own = notes.get(p.id) ?? []
    if (!own.length) rows.push([...who, '', '', '', '', ''])
    for (const f of own) rows.push([...who, named('fact', f.kind), String(f.body ?? ''), String(f.observedOn ?? ''), (f.tags ?? []).join('; '), f.searchable ? 'Yes' : 'No'])
  }
  return rows
}

const text = v => v == null ? '' : String(v)
const yes = v => v ? 'Yes' : 'No'
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s
/** A stored UTC time as Lagos clock time (UTC+1, no daylight saving): 'YYYY-MM-DD HH:MM'. */
function lagos(iso) {
  const t = Date.parse(iso ?? '')
  return Number.isFinite(t) ? new Date(t + 3_600_000).toISOString().slice(0, 16).replace('T', ' ') : ''
}
const TIES = ['Other', 'Met directly', 'Worked together'] // the screens' words for closeness 0, 1, 2
const QUESTION = { ready: 'Ready', stale: 'Out of date', empty: 'No one found' }

const ROUTE = { can_introduce: 'can introduce', introduced_before: 'introduced you before to', worked_with: 'worked with', other: 'has a link to' }
const KIND = { mobile: 'Mobile', office: 'Office', home: 'Home', other: 'Other' }
/** A merge's saved numbers and emails, each with what was marked on it. */
const pointsOf = list => (Array.isArray(list) ? list : []).filter(x => x?.value).map(x => {
  const marks = [x.kind === 'phone' ? KIND[x.label] ?? 'Mobile' : '', x.main ? 'main' : '', x.whatsapp ? 'on WhatsApp' : ''].filter(Boolean)
  return text(x.value) + (marks.length ? ' (' + marks.join(', ') + ')' : '')
}).join('; ')
const OWN_LINE = { role: 'Role', organisation: 'Organisation', phone1: 'Phone', phone2: 'Second phone', email: 'Email', website: 'Website', city: 'City' }
/**
 * Everything, as sheets a person can read: people by name, stored codes in the screens' words, times in Lagos time.
 * @returns {Array<{name: string, widths: number[], rows: string[][]}>}
 */
const CAME = { typed: 'Typed', card: 'Business card', phone: 'Phone contact', file: 'Connections file' }
export function sheetsOf(data) {
  const people = data.people ?? [], who = new Map(people.map(p => [p.id, text(p.displayName)])), name = id => who.get(id) ?? ''
  const projects = data.projects ?? [], project = id => text(projects.find(p => p.id === id)?.title)
  const questions = data.questions ?? []
  const KINDS = { mobile: 'Mobile', office: 'Office', home: 'Home', other: 'Other' }
  const sheets = [
    { name: 'People', widths: [24, 22, 20, 14, 22, 28, 18, 22, 16, 14, 17, 24, 30, 16, 36, 30, 30],
      rows: [['Name', 'Organisation', 'Role', 'City', 'Where you met', 'Email', 'Phone', 'How you know them', 'Closeness', 'Status', 'Added', 'Website', 'Work address', 'Came from', 'Other phones', 'Other emails', 'On WhatsApp'],
        ...people.map(p => [p.displayName, p.organisation, p.roleTitle, p.city, p.metAt, p.email, p.phoneE164, p.relationship, TIES[p.tie] ?? '', named('state', p.state), lagos(p.createdAt), p.website, p.workAddress, CAME[p.source] ?? 'Typed',
          // the main number and email are in their own columns above; the others follow, and then the numbers marked as on WhatsApp
          (p.phones ?? []).filter(n => !n.main).map(n => `${n.value} (${KINDS[n.label] ?? 'Mobile'})`).join('; '), (p.emails ?? []).filter(n => !n.main).map(n => n.value).join('; '),
          (p.phones ?? []).filter(n => n.whatsapp).map(n => n.value).join('; ')].map(text))] },
    { name: 'Notes', widths: [24, 14, 60, 12, 24, 16, 12, 10],
      rows: [['Person', 'Type', 'Note', 'Date', 'Tags', 'Source', 'Used for matching', 'Disputed'],
        ...(data.details ?? []).map(f => [name(f.personId), named('fact', f.kind), text(f.body), text(f.observedOn), (f.tags ?? []).join('; '), cap(text(f.sourceKind)), yes(f.searchable), yes(f.disputed)])] },
    // How you met: every `met` line. One from before release 2A has no event, place or note of its own: what was written shows as the event.
    { name: 'Meetings', widths: [24, 12, 34, 28, 60],
      rows: [['Person', 'Date', 'Event or occasion', 'Where', 'Your note'], ...(data.history ?? []).filter(e => e.kind === 'met').map(e => {
        const m = e.meeting
        return [name(e.personId), lagos(e.happenedAt).slice(0, 10), text(m ? m.event : e.summary === 'Met in person' ? '' : e.summary), text(m?.venue), text(m?.note)]
      })] },
    { name: 'Follow-ups', widths: [24, 14, 20, 50, 12, 10, 30, 22, 20, 17],
      rows: [['Person', 'Who owes it', 'Type', 'What', 'Due', 'Status', 'Outcome', 'Project', 'Tags', 'Added'],
        ...(data.followUps ?? []).map(t => [name(t.personId), t.direction === 'mine' ? 'You owe them' : 'They owe you', named('task', t.action), text(t.summary), text(t.dueOn), named('status', t.status), text(t.outcome), project(t.projectId), (t.tags ?? []).join('; '), lagos(t.createdAt)])] },
    { name: 'History', widths: [24, 16, 17, 60],
      rows: [['Person', 'What happened', 'When', 'Details'], ...(data.history ?? []).map(e => [name(e.personId), named('event', e.kind), lagos(e.happenedAt), text(e.summary)])] },
    { name: 'Routes', widths: [24, 24, 18, 50, 12, 8],
      rows: [['Who can introduce', 'To whom', 'Relationship', 'How you know', 'Date', 'In use'], ...(data.routes ?? []).map(l => [name(l.viaId), name(l.targetId), named('link', l.relation), text(l.sourceNote), text(l.observedOn), yes(l.active)])] },
    { name: 'Projects', widths: [30, 60, 10, 17],
      rows: [['Name', 'Purpose', 'Archived', 'Added'], ...projects.map(p => [text(p.title), text(p.purpose), yes(p.archived), lagos(p.createdAt)])] },
    { name: 'Questions', widths: [60, 16, 22, 17, 14, 30, 50, 8],
      rows: [['Question', 'Kind of help', 'Project', 'Asked', 'Status', 'Needs', 'People suggested', 'Useful'],
        ...questions.map(q => [text(q.brief), named('help', q.helpType), project(q.projectId), lagos(q.createdAt), QUESTION[q.status] ?? text(q.status), (q.needs ?? []).map(n => text(n.label)).join('; '),
          (q.cards ?? []).filter(c => c.slot && who.has(c.personId)).sort((a, b) => a.slot - b.slot).map(c => `${c.slot}. ${name(c.personId)}`).join('; '), q.review?.useful == null ? '' : yes(q.review.useful)])] },
    { name: 'Drafts', widths: [50, 24, 12, 30, 70],
      rows: [['Question', 'Person', 'Channel', 'Subject', 'Message'],
        ...questions.flatMap(q => (q.cards ?? []).flatMap(c => Object.entries(c.drafts ?? {}).map(([channel, d]) => [text(q.brief), name(c.personId), named('channel', channel), text(d?.subject), text(d?.body)])))] },
    // The member's own cards (release 2E.2), in their order; the first is the main one.
    { name: 'My cards', widths: [10, 18, 24, 24, 26, 18, 18, 28, 24, 16, 10, 28],
      rows: [['Card', 'Label', 'Name', 'Role', 'Organisation', 'Phone', 'Second phone', 'Email', 'Website', 'City', 'Colour', 'Switched off'],
        ...(data.myCards ?? []).map((c, i) => [i === 0 ? '1 (main)' : String(i + 1), text(c.label), text(c.displayName), text(c.roleTitle), text(c.organisation), text(c.phones?.[0]), text(c.phones?.[1]), text(c.email), text(c.website), text(c.city),
          text(c.colour).replace(/^./, x => x.toUpperCase()), (c.hidden ?? []).map(k => OWN_LINE[k] ?? text(k)).join(', ')])] },
    // A contact's other cards (release 2E.3): the main card is the person's row in People; these count from card 2.
    { name: 'Other cards', widths: [24, 8, 24, 26, 24, 30, 16, 30, 30],
      rows: [['Person', 'Card', 'Role', 'Organisation', 'Website', 'Work address', 'City', 'Phones', 'Emails'],
        ...people.flatMap(p => (p.otherCards ?? []).map((c, i) => [text(p.displayName), String(i + 2), text(c.roleTitle), text(c.organisation), text(c.website), text(c.workAddress), text(c.city), (c.phones ?? []).map(text).join('; '), (c.emails ?? []).map(text).join('; ')]))] },
    // Merges that can still be undone (release 2D.2): what each one put together, so the copy shows what an undo would bring back.
    { name: 'Merges', widths: [24, 17, 18, 24, 40, 44, 26, 14, 40, 44, 60],
      rows: [['Kept contact', 'Merged', 'Can be undone until', 'Other contact, as it was', 'Its details', 'Its numbers and emails', 'How you knew them', 'Its status',
        'Kept contact before the merge', 'Its numbers and emails before', 'Routes taken out'],
        ...(data.merges ?? []).map(m => {
          const o = m.other ?? {}, k = m.kept ?? {}, party = id => name(id) || text(o.displayName) // a route's end that is no longer a contact is the one that was merged away
          return [name(m.keptId), lagos(m.mergedAt), lagos(m.undoUntil), text(o.displayName), [o.roleTitle, o.organisation, o.city, o.metAt ? 'Met: ' + o.metAt : ''].filter(Boolean).join(' · '), pointsOf(o.numbersAndEmails),
            [o.relationship, TIES[o.tie]].filter(Boolean).join(' · '), named('state', o.state), [k.displayName, k.roleTitle, k.organisation, k.city].filter(Boolean).join(' · '), pointsOf(k.numbersAndEmails),
            (m.routesTakenOut ?? []).map(r => `${party(r.viaId)} ${ROUTE[r.relation] ?? 'has a link to'} ${party(r.targetId)}${r.note ? ' (' + r.note + ')' : ''}`).join('; ')].map(text)
        })] },
  ]
  const acc = data.account ?? {}
  const about = { name: 'About', widths: [18, 100], rows: [['Your CueWho records', ''], ['Exported', data.exportedAt ? lagos(data.exportedAt) + ' (Lagos time)' : ''], ['Member', text(acc.displayName)],
    ['About this file', text(data.readme)], ['Sheets', sheets.map(s => s.name).join(', ')], ['Times', 'Lagos time. Dates are days in Lagos.']] }
  // What the account itself holds beyond the name: the colour of the contact cards, whether photos are kept, and the notice accepted.
  if (acc.cardColour) about.rows.push(['Card colour', cap(text(acc.cardColour))])
  if (typeof acc.photos === 'boolean') about.rows.push(['Photo keeping', acc.photos ? 'On' : 'Off'])
  if (acc.noticeVersion) about.rows.push(['Privacy notice accepted', text(acc.noticeVersion) + (acc.noticeAcceptedAt ? ', on ' + lagos(acc.noticeAcceptedAt) + ' (Lagos time)' : '')])
  // Photos stay in CueWho. The file says how many there are so the copy is honest about what it leaves out.
  const held = [[Number(data.photos?.selfies) || 0, 'meeting selfie'], [Number(data.photos?.cards) || 0, 'card picture'], [Number(data.photos?.contacts) || 0, 'contact photo']].filter(([n]) => n > 0)
  const total = held.reduce((n, [k]) => n + k, 0)
  if (total) about.rows.push(['Photos', held.map(([n, what]) => `${n} ${what}${n === 1 ? '' : 's'}`).join(', ').replace(/, ([^,]*)$/, ' and $1') + (total === 1 ? ' is held in CueWho. It is not in this file.' : ' are held in CueWho. They are not in this file.')])
  return [about, ...sheets]
}

/** Text as a workbook can hold it: no control characters, no broken character pairs, markup escaped. */
function xml(s) {
  return s.replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd')
    .replace(/_x([0-9A-Fa-f]{4})_/g, '_x005F_x$1_') // Excel reads _xHHHH_ as a character code; this keeps it as typed
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
const col = i => String.fromCharCode(65 + i) // at most 13 columns here: A to M
const PART = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

function sheetXml({ rows, widths }) {
  // Every cell is an inline string (t="inlineStr"): Excel never evaluates it. Style 1 is the bold header. Style 2 marks
  // text that looks like a formula so that it stays text even if the member later edits the cell.
  const body = rows.map((row, r) => `<row r="${r + 1}">` + row.map((v, c) => {
    if (v === '') return ''
    const style = r === 0 ? ' s="1"' : /^[=+\-@\t]/.test(v) ? ' s="2"' : ''
    return `<c r="${col(c)}${r + 1}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`
  }).join('') + '</row>').join('')
  return PART + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<dimension ref="A1:${col(rows[0].length - 1)}${rows.length}"/>`
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + '<cols>' + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>'
    + `<sheetData>${body}</sheetData></worksheet>`
}
const NS = 'http://schemas.openxmlformats.org'
const PARTS = sheets => [
  ['[Content_Types].xml', PART + `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
  ['_rels/.rels', PART + `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml', PART + `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>`
    + sheets.map((s, i) => `<sheet name="${xml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels', PART + `<Relationships xmlns="${NS}/package/2006/relationships">`
    + sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
    + `<Relationship Id="rId${sheets.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
  ['xl/styles.xml', PART + `<styleSheet xmlns="${NS}/spreadsheetml/2006/main">`
    + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
    + '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1" applyNumberFormat="1"/></cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
  ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)]),
]

// CRC-32, as a zip needs for every entry.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }

/** A zip of the given [name, text] entries, stored without compression. */
function zip(entries) {
  const enc = new TextEncoder(), files = entries.map(([name, text]) => ({ name: enc.encode(name), body: enc.encode(text) }))
  const size = files.reduce((n, f) => n + 30 + f.name.length + f.body.length + 46 + f.name.length, 22)
  const out = new Uint8Array(size), v = new DataView(out.buffer)
  const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1 // a fixed date, so the same records always give the same file
  let at = 0
  for (const f of files) {
    f.at = at; f.crc = crc32(f.body)
    v.setUint32(at, 0x04034b50, true); v.setUint16(at + 4, 20, true); v.setUint16(at + 6, 0x0800, true); v.setUint16(at + 8, 0, true)
    v.setUint16(at + 10, 0, true); v.setUint16(at + 12, DATE, true); v.setUint32(at + 14, f.crc, true)
    v.setUint32(at + 18, f.body.length, true); v.setUint32(at + 22, f.body.length, true); v.setUint16(at + 26, f.name.length, true); v.setUint16(at + 28, 0, true)
    out.set(f.name, at + 30); out.set(f.body, at + 30 + f.name.length); at += 30 + f.name.length + f.body.length
  }
  const dir = at
  for (const f of files) {
    v.setUint32(at, 0x02014b50, true); v.setUint16(at + 4, 20, true); v.setUint16(at + 6, 20, true); v.setUint16(at + 8, 0x0800, true); v.setUint16(at + 10, 0, true)
    v.setUint16(at + 12, 0, true); v.setUint16(at + 14, DATE, true); v.setUint32(at + 16, f.crc, true)
    v.setUint32(at + 20, f.body.length, true); v.setUint32(at + 24, f.body.length, true); v.setUint16(at + 28, f.name.length, true)
    v.setUint32(at + 42, f.at, true) // extra, comment, disk, attributes: all zero
    out.set(f.name, at + 46); at += 46 + f.name.length
  }
  v.setUint32(at, 0x06054b50, true); v.setUint16(at + 8, files.length, true); v.setUint16(at + 10, files.length, true)
  v.setUint32(at + 12, at - dir, true); v.setUint32(at + 16, dir, true)
  return out
}

/** "People and notes": one sheet. @param {{people?: any[], details?: any[]}} data the service's export @returns {Uint8Array} */
export const toXlsx = data => zip(PARTS([{ name: 'People and notes', widths: WIDTHS, rows: rowsOf(data) }]))
/** "Everything", to read: a sheet for each kind of record. @returns {Uint8Array} */
export const toXlsxAll = data => zip(PARTS(sheetsOf(data)))
/** @param {'everything'|'workbook'|'people'} kind @param {string} today 'YYYY-MM-DD' */
export const fileName = (kind, today) => kind === 'people' ? `cuewho-people-and-notes-${today}.xlsx` : `cuewho-everything-${today}.${kind === 'workbook' ? 'xlsx' : 'json'}`
