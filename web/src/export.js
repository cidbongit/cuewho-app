// Files a member can take away. "Everything" is the service's own export, saved as it arrives. "People and notes" is
// built here from the same export as a real Excel workbook: one row per person and note.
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

/** Text as a workbook can hold it: no control characters, no broken character pairs, markup escaped. */
function xml(s) {
  return s.replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '\ufffd')
    .replace(/_x([0-9A-Fa-f]{4})_/g, '_x005F_x$1_') // Excel reads _xHHHH_ as a character code; this keeps it as typed
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
const col = i => String.fromCharCode(65 + i) // 13 columns: A to M
const PART = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'

function sheetXml(rows) {
  // Every cell is an inline string (t="inlineStr"): Excel never evaluates it. Style 1 is the bold header. Style 2 marks
  // text that looks like a formula so that it stays text even if the member later edits the cell.
  const body = rows.map((row, r) => `<row r="${r + 1}">` + row.map((v, c) => {
    if (v === '') return ''
    const style = r === 0 ? ' s="1"' : /^[=+\-@\t]/.test(v) ? ' s="2"' : ''
    return `<c r="${col(c)}${r + 1}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`
  }).join('') + '</row>').join('')
  return PART + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + `<dimension ref="A1:${col(HEAD.length - 1)}${rows.length}"/>`
    + '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>'
    + '<sheetFormatPr defaultRowHeight="15"/>'
    + '<cols>' + WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>'
    + `<sheetData>${body}</sheetData></worksheet>`
}
const NS = 'http://schemas.openxmlformats.org'
const PARTS = rows => [
  ['[Content_Types].xml', PART + `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
    + '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
    + '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
    + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
  ['_rels/.rels', PART + `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
  ['xl/workbook.xml', PART + `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="People and notes" sheetId="1" r:id="rId1"/></sheets></workbook>`],
  ['xl/_rels/workbook.xml.rels', PART + `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>`
    + `<Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
  ['xl/styles.xml', PART + `<styleSheet xmlns="${NS}/spreadsheetml/2006/main">`
    + '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>'
    + '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>'
    + '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + '<cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>'
    + '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" quotePrefix="1" applyNumberFormat="1"/></cellXfs>'
    + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
  ['xl/worksheets/sheet1.xml', sheetXml(rows)],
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

/** The workbook, as bytes. @param {{people?: any[], details?: any[]}} data the service's export */
export const toXlsx = data => zip(PARTS(rowsOf(data)))
/** @param {'everything'|'people'} kind @param {string} today 'YYYY-MM-DD' */
export const fileName = (kind, today) => kind === 'people' ? `cuewho-people-and-notes-${today}.xlsx` : `cuewho-everything-${today}.json`
