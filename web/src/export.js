// Files a member can take away. "Everything" is the service's own export, saved as it arrives. "People and notes" is
// built here from the same export, for opening in a spreadsheet: one row per person and note.
import { label } from '../../supabase/functions/_shared/labels.js'

const HEAD = ['Name', 'Organisation', 'Role', 'City', 'Where you met', 'Email', 'Phone', 'Status', 'Note type', 'Note', 'Note date', 'Tags', 'Used for matching']
/**
 * One cell. A value a spreadsheet would run as a formula (it starts with = + - @, a tab or a line return) is made
 * plain text with a leading apostrophe. Every cell is quoted, so nothing inside a note (a comma, a semicolon, a tab, a
 * line break) can start a new cell, whichever separator the spreadsheet is set to.
 */
function cell(v) {
  let s = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g, '""') + '"'
}
const named = (kind, v) => { try { return label(kind, v) } catch { return String(v ?? '') } }

/** @param {{people?: any[], details?: any[]}} data the service's export */
export function toCsv(data) {
  const notes = new Map()
  for (const f of data.details ?? []) { if (!notes.has(f.personId)) notes.set(f.personId, []); notes.get(f.personId).push(f) }
  const lines = [HEAD]
  for (const p of data.people ?? []) {
    const who = [p.displayName, p.organisation, p.roleTitle, p.city, p.metAt, p.email, p.phoneE164, named('state', p.state)]
    const own = notes.get(p.id) ?? []
    if (!own.length) lines.push([...who, '', '', '', '', ''])
    for (const f of own) lines.push([...who, named('fact', f.kind), f.body, f.observedOn ?? '', (f.tags ?? []).join('; '), f.searchable ? 'Yes' : 'No'])
  }
  return '\ufeff' + lines.map(l => l.map(cell).join(',')).join('\r\n') + '\r\n'
}
/** @param {'everything'|'people'} kind @param {string} today 'YYYY-MM-DD' */
export const fileName = (kind, today) => kind === 'people' ? `cuewho-people-and-notes-${today}.csv` : `cuewho-everything-${today}.json`
