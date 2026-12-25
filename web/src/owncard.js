// The member's own card (release 2E.2), turned into the two things they hand over: a QR code to show and a contact
// file to share. Both are made here, on the phone, and hold only the lines the member has switched on. Nothing in
// them says where they came from: no label, no id, no colour, no "made with" line.
import encodeQR from 'qr'

/** The most text a code may carry and still read easily off a phone screen at arm's length. */
export const CODE_LIMIT = 500
const NAMES = { name: 'Name', role: 'Role', organisation: 'Organisation', email: 'Email', website: 'Website', city: 'City' }
const off = (card, line) => (card.hidden ?? []).includes(line)

/** The lines that go on the card: what is switched off is left out, as if it were empty. */
export function cardLines(card) {
  const phones = card.phones ?? []
  return {
    name: card.displayName ?? '', role: off(card, 'role') ? '' : card.roleTitle ?? '', organisation: off(card, 'organisation') ? '' : card.organisation ?? '',
    phones: phones.filter((p, i) => p && !off(card, i === 0 ? 'phone1' : 'phone2')),
    email: off(card, 'email') ? '' : card.email ?? '', website: off(card, 'website') ? '' : card.website ?? '', city: off(card, 'city') ? '' : card.city ?? '',
  }
}
// A value can never end a line or start a new one: line breaks become the two characters "\n", and the marks a
// contact file reads as separators are escaped. A line break is any character a phone may read as one: the usual
// three, and NEL, the line separator and the paragraph separator (U+0085, U+2028, U+2029).
const esc = s => String(s).replace(/\\/g, '\\\\').replace(/\r\n|[\r\n\u0085\u2028\u2029]/g, '\\n').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/,/g, '\\,').replace(/;/g, '\\;')

/** The card as a contact file (vCard 3.0), which any phone offers to save. */
export function vcardOf(card) {
  const l = cardLines(card), out = ['BEGIN:VCARD', 'VERSION:3.0', 'N:;' + esc(l.name) + ';;;', 'FN:' + esc(l.name)]
  if (l.organisation) out.push('ORG:' + esc(l.organisation))
  if (l.role) out.push('TITLE:' + esc(l.role))
  for (const p of l.phones) out.push('TEL;TYPE=CELL:' + esc(p))
  if (l.email) out.push('EMAIL;TYPE=WORK:' + esc(l.email))
  if (l.website) out.push('URL:' + esc(l.website))
  if (l.city) out.push('ADR;TYPE=WORK:;;;' + esc(l.city) + ';;;')
  out.push('END:VCARD')
  return out.join('\r\n')
}
/** The lines that are on, one to a line, for "Copy details". */
export function plainText(card) {
  const l = cardLines(card)
  return [l.name, l.role, l.organisation, ...l.phones, l.email, l.website, l.city].filter(Boolean).join('\n')
}
/**
 * The card as a QR code: its squares, a picture of them, and how much text it carries.
 * A card too long to read easily makes no code; `shorten` names its longest line.
 * @returns {{modules: boolean[][], svg: string, bytes: number} | {tooLong: true, shorten: string}}
 */
export function codeOf(card) {
  const text = vcardOf(card), bytes = new TextEncoder().encode(text).length
  let modules = null
  if (bytes <= CODE_LIMIT) try { modules = encodeQR(text, 'raw', { ecc: 'medium', border: 2 }) } catch { modules = null }
  if (!modules) {
    const l = cardLines(card), size = k => new TextEncoder().encode(l[k]).length
    return { tooLong: true, shorten: NAMES[Object.keys(NAMES).reduce((a, b) => size(b) > size(a) ? b : a)] }
  }
  const n = modules.length
  let d = ''
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (modules[y][x]) { let w = 1; while (x + w < n && modules[y][x + w]) w++; d += `M${x} ${y}h${w}v1h-${w}z`; x += w - 1 }
  return { modules, bytes, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code of this card"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>` }
}
/** A file name any phone accepts: the person, then the business when it is on the card. */
export function fileName(card) {
  const l = cardLines(card), clean = s => String(s).replace(/[^\p{L}\p{N} .-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
  return [clean(l.name), clean(l.organisation)].filter(Boolean).join(' - ').replace(/^$/, 'My card') + '.vcf'
}

// A contact handed to the phone's own contacts (release 2E.3). The file holds the person's name, the main card's
// business details, every number and email once, and the other cards' websites; the other businesses are named in
// a note line so the phone's contact shows them. Nothing the member wrote about the person goes in, and no photo.
const TEL_KIND = { mobile: 'CELL', office: 'WORK', home: 'HOME', other: 'VOICE' }
export function contactVcard(p) {
  const out = ['BEGIN:VCARD', 'VERSION:3.0', 'N:;' + esc(p.name ?? '') + ';;;', 'FN:' + esc(p.name ?? '')], others = p.others ?? []
  if (p.org) out.push('ORG:' + esc(p.org))
  if (p.role) out.push('TITLE:' + esc(p.role))
  const tels = new Map()
  for (const n of p.phones?.length ? p.phones : p.phone ? [{ value: p.phone, label: 'mobile' }] : []) if (n.value && !tels.has(n.value)) tels.set(n.value, TEL_KIND[n.label] ?? 'CELL')
  for (const c of others) for (const v of c.phones ?? []) if (v && !tels.has(v)) tels.set(v, 'CELL')
  for (const [v, kind] of tels) out.push(`TEL;TYPE=${kind}:` + esc(v))
  const mails = new Set([...(p.emails?.length ? p.emails.map(n => n.value) : [p.email]), ...others.flatMap(c => c.emails ?? [])].filter(Boolean))
  for (const v of mails) out.push('EMAIL;TYPE=WORK:' + esc(v))
  for (const v of new Set([p.website, ...others.map(c => c.website)].filter(Boolean))) out.push('URL:' + esc(v))
  if (p.address || p.city) out.push('ADR;TYPE=WORK:;;' + esc(p.address || '') + ';' + (p.address ? '' : esc(p.city)) + ';;;')
  const also = others.map(c => [c.role, c.org].filter(Boolean).join(', ')).filter(Boolean)
  if (also.length) out.push('NOTE:' + esc('Also: ' + also.join('; ')))
  out.push('END:VCARD')
  return out.join('\r\n')
}
export function contactFileName(p) { return (String(p.name ?? '').replace(/[^\p{L}\p{N} .-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Contact') + '.vcf' }
