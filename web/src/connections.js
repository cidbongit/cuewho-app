// A LinkedIn connections file (release 2C), read on the member's own phone. Pure functions: no screen, no network.
// The file is someone else's text. Only a name, a company, a position and a plain email are taken from a row; the
// profile address and the date are left where they are. Every value is only ever text.
import { PLAIN_EMAIL } from './card.js'

/** The largest file read. A connections file of ten thousand people is well under 1 MB. */
export const MAX_FILE_BYTES = 5 * 1024 * 1024
const LIMIT = { name: 120, org: 160, role: 160 }
const starts = (b, ...sig) => sig.every((v, i) => b[i] === v)

/** Why these bytes cannot be a connections file, or '' when they may be text. Goes by the bytes, never the name. */
export function looksBinary(b) {
  if (!b || !b.length) return 'empty'
  if (starts(b, 0x50, 0x4b)) return 'a zip or an Excel workbook'
  if (starts(b, 0xd0, 0xcf, 0x11, 0xe0)) return 'an older Excel file'
  if (starts(b, 0x25, 0x50, 0x44, 0x46)) return 'a PDF'
  if (starts(b, 0xff, 0xd8, 0xff) || starts(b, 0x89, 0x50, 0x4e, 0x47) || starts(b, 0x47, 0x49, 0x46, 0x38)) return 'a picture'
  // Text as CueWho reads it (UTF-8) never holds a zero byte. A file saved as UTF-16 has one in every other place.
  for (let i = 0, n = Math.min(b.length, 4096); i < n; i++) if (b[i] === 0) return 'not plain text'
  return ''
}

const tidy = s => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim()
const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The file's lines as lists of values. A value in quotes may hold commas, line ends and doubled quotes. */
function table(text) {
  const rows = []
  let line = [], field = '', quoted = false
  for (let i = 0; i <= text.length; i++) {
    const c = i === text.length ? '\n' : text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++ } else if (c === '"' && i < text.length) quoted = false
      else if (i === text.length) throw new Error('A quote in this file is never closed. Download the file from LinkedIn again.')
      else field += c
    } else if (c === '"' && !field) quoted = true
    else if (c === ',') { line.push(field); field = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      line.push(field); field = ''
      if (line.length > 1 || line[0] !== '') rows.push(line)
      line = []
    } else field += c
  }
  return rows
}

/**
 * The people in a connections file.
 * @returns {{rows: {name: string, org: string, role: string, email: string, key: string}[], skipped: number}}
 * `key` is what a search looks in. `skipped` counts rows with no name (LinkedIn leaves some out).
 */
export function readConnections(text) {
  const lines = table(String(text ?? '').replace(/^\uFEFF/, ''))
  const at = lines.slice(0, 40).findIndex(r => { const h = r.map(fold); return h.includes('first name') && h.includes('last name') })
  if (at < 0) throw new Error('This is not a connections file CueWho can read. It needs First Name and Last Name columns, as LinkedIn’s Connections file has.')
  const head = lines[at].map(fold), col = name => head.indexOf(name)
  const first = col('first name'), last = col('last name'), company = col('company'), position = col('position'), mail = col('email address')
  const rows = []
  let skipped = 0
  for (const r of lines.slice(at + 1)) {
    const v = i => i < 0 ? '' : tidy(r[i])
    const name = tidy(v(first) + ' ' + v(last)).slice(0, LIMIT.name)
    if (!name) { skipped++; continue }
    const org = v(company).slice(0, LIMIT.org), role = v(position).slice(0, LIMIT.role), email = v(mail).toLowerCase()
    rows.push({ name, org, role, email: PLAIN_EMAIL.test(email) && email.length <= 160 ? email : '', key: fold(name + ' ' + org + ' ' + role) })
  }
  return { rows, skipped }
}

/** The rows that hold every word typed, in file order: the first `limit` of them, and how many there are in all. */
export function searchConnections(rows, query, limit = 50) {
  const words = fold(query).split(' ').filter(Boolean)
  const shown = []
  let total = 0
  for (const r of rows) if (words.every(w => r.key.includes(w))) { if (shown.length < limit) shown.push(r); total++ }
  return { shown, total }
}

// One contact handed over by the phone's own picker (release 2C). Only its name, numbers and emails are read, even
// if the phone hands over more. Numbers are put in the form CueWho keeps; one with no country code is kept as it is
// for the member to complete. At most six numbers and four emails fit a contact: the rest are counted, not dropped
// without a word.
import { cardPhone } from './card.js'
/** @returns {{name: string, phone: string, email: string, phones: object[], emails: object[], left: {phones: number, emails: number}}} */
export function contactDraft(c) {
  const list = v => Array.isArray(v) ? v.filter(x => typeof x === 'string') : []
  const tels = [], mails = [], left = { phones: 0, emails: 0 }
  for (const raw of list(c?.tel)) { const v = cardPhone(tidy(raw)).replace(/[^\d+]/g, ''); if (v && !tels.includes(v)) tels.push(v) }
  for (const raw of list(c?.email)) { const v = tidy(raw).toLowerCase(); if (!v) continue; if (!PLAIN_EMAIL.test(v) || v.length > 160) left.emails++; else if (!mails.includes(v)) mails.push(v) }
  left.phones += Math.max(0, tels.length - 6); left.emails += Math.max(0, mails.length - 4)
  const phones = tels.slice(0, 6).map((value, i) => ({ value, label: 'mobile', whatsapp: false, main: i === 0 }))
  const emails = mails.slice(0, 4).map((value, i) => ({ value, main: i === 0 }))
  return { name: tidy(list(c?.name)[0]).slice(0, LIMIT.name), phone: phones[0]?.value ?? '', email: emails[0]?.value ?? '', phones, emails, left }
}
