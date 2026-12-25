// A QR code on a card (release 2E.1). Two jobs, both done on the member's own device:
//   parseCode: what the text inside a code means, as draft details. Pure; fixed rules; no network.
//   findCode: finding and reading a code in a photo. The phone's own reader is used where there is one; where there
//   is not (an iPhone, most desktops), a small reader that is part of this site does it.
// A code is someone else's text. Only a name, organisation, role, numbers, emails, a website and a work address are
// ever taken from it. A photo, a birthday, a note and a home address are left where they are. A link is never
// opened or fetched: it is handed to the member as a link.
import { decodeQR } from 'qr/decode.js'
import { cardPhone, PLAIN_EMAIL } from './card.js'

const LIMIT = { name: 120, role: 160, org: 160, website: 240, address: 240, city: 80 }
const PHONE = /^\+?\d{6,15}$/
const WEB = /^https?:\/\/[^\s"'<>]+$/i, DOMAIN = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+([/?#][^\s"'<>]*)?$/i
const plain = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
const phoneOf = s => { const v = cardPhone(String(s ?? '').replace(/^tel:/i, '').split(/[;?]/)[0]); return PHONE.test(v) ? v : '' }
// An email is taken only when it is a plain address. One carrying ?bcc=, a subject, a second address or an encoded
// character is left out altogether: on a card it would become a mail link.
const emailOf = s => { const v = String(s ?? '').trim().toLowerCase(); return PLAIN_EMAIL.test(v) && v.length <= 160 ? v : '' }
const webOf = s => { const v = String(s ?? '').trim(); return v.length <= LIMIT.website && (WEB.test(v) || DOMAIN.test(v)) ? v : '' }
/** @typedef {{kind: 'contact'|'link'|'number'|'email'|'other', values: Record<string, string>, phones: {value: string, label: string, whatsapp: boolean}[], emails: string[], main: {label: string, whatsapp: boolean}, left: {phones: number, emails: number}}} Code */
/** @returns {Code} */
const nothing = () => ({ kind: 'other', values: {}, phones: [], emails: [], main: { label: 'mobile', whatsapp: false }, left: { phones: 0, emails: 0 } })

/** The details a card of numbers and emails comes to: the main ones in `values`, the rest beside them. */
function contact(fields, tels, mails) {
  const out = nothing(), v = out.values
  for (const [k, text] of Object.entries(fields)) { const x = plain(text, LIMIT[k]); if (x) v[k] = x }
  const seen = new Set(), numbers = tels.filter(t => t.value && !seen.has(t.value) && seen.add(t.value))
  const lead = numbers.find(t => t.label === 'mobile') ?? numbers[0]
  if (lead) { v.phone = lead.value; out.main = { label: lead.label, whatsapp: false } }
  out.phones = numbers.filter(t => t !== lead).slice(0, 5).map(t => ({ value: t.value, label: t.label, whatsapp: false }))
  const addresses = [...new Set(mails.filter(Boolean))]
  if (addresses[0]) v.email = addresses[0]
  out.emails = addresses.slice(1, 4)
  // A contact holds six numbers and four emails. What a code has beyond that is counted, so the screen can say so.
  out.left = { phones: Math.max(0, numbers.length - 6), emails: Math.max(0, addresses.length - 4) }
  out.kind = Object.keys(v).length ? 'contact' : 'other'
  return out
}
const unescape = s => s.replace(/\\([nN,;:\\])/g, (_, c) => c === 'n' || c === 'N' ? ' ' : c)
const parts = (s, by) => { const out = ['']; for (let i = 0; i < s.length; i++) { if (s[i] === '\\' && i + 1 < s.length) out[out.length - 1] += s[i] + s[++i]; else if (s[i] === by) out.push(''); else out[out.length - 1] += s[i] } return out }
function quoted(s) { // quoted-printable, as older phones write names with accents
  const bytes = []
  for (let i = 0; i < s.length; i++) { const m = s[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(s.slice(i + 1, i + 3)); if (m) { bytes.push(parseInt(s.slice(i + 1, i + 3), 16)); i += 2 } else bytes.push(...new TextEncoder().encode(s[i])) }
  return new TextDecoder().decode(new Uint8Array(bytes))
}
function vcard(text) {
  // Only the first card in a code is read. Two people in one code are two contacts: they are never blended into one.
  const end = /\r?\nEND:VCARD/i.exec(text)
  const raw = (end ? text.slice(0, end.index) : text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/), lines = []
  // An older-format line written quoted-printable can end in "=", which means it carries on in the next line. Only
  // such a line is joined to the next. Any other line that ends in "=" (a link, a picture) is whole as it stands.
  for (let i = 0; i < raw.length; i++) {
    let line = raw[i]
    while (/^[^:]*QUOTED-PRINTABLE[^:]*:/i.test(line) && line.endsWith('=') && i + 1 < raw.length) line = line.slice(0, -1) + raw[++i]
    lines.push(line)
  }
  const fields = {}, tels = [], mails = []
  let formatted = '', built = ''
  // A line is: an optional group, a name, parameters, a colon, the value. A parameter in quotes may hold a colon.
  const LINE = /^(?:([\w-]+)\.)?([A-Za-z-]+)((?:;(?:[^:"]|"[^"]*")*)?):(.*)$/
  // A phone may say what an address is on a separate line of the same group (item1.X-ABLabel). Read those first.
  const labels = {}
  for (const line of lines) { const m = LINE.exec(line.trim()); if (m && m[1] && m[2].toUpperCase() === 'X-ABLABEL') labels[m[1].toUpperCase()] = m[4].toUpperCase() }
  for (const line of lines) {
    const m = LINE.exec(line.trim()); if (!m) continue
    const group = labels[(m[1] ?? '').toUpperCase()] ?? '', name = m[2].toUpperCase(), params = m[3].toUpperCase(), value = /QUOTED-PRINTABLE/.test(params) ? quoted(m[4]) : m[4]
    const types = new Set(params.replace(/"/g, '').split(/[;,=]/).map(x => x.trim()).filter(Boolean))
    const one = () => unescape(value), many = () => parts(value, ';').map(unescape)
    if (name === 'FN') formatted ||= one()
    else if (name === 'N') { const [family = '', given = '', extra = '', prefix = '', suffix = ''] = many(); built ||= [prefix, given, extra, family, suffix].map(x => x.trim()).filter(Boolean).join(' ') }
    else if (name === 'ORG') fields.org ||= many()[0]
    else if (name === 'TITLE' || name === 'ROLE') fields.role ||= one()
    else if (name === 'TEL') { if (!types.has('FAX')) tels.push({ value: phoneOf(one()), label: types.has('CELL') || types.has('MOBILE') || types.has('IPHONE') ? 'mobile' : types.has('WORK') ? 'office' : types.has('HOME') ? 'home' : 'mobile' }) }
    else if (name === 'EMAIL') mails.push(emailOf(one()))
    else if (name === 'URL') fields.website ||= webOf(one())
    // An address is taken unless it says home and does not say work, by its type or by its group's label.
    else if (name === 'ADR' && !fields.address && !((types.has('HOME') || /HOME/.test(group)) && !(types.has('WORK') || /WORK/.test(group)))) {
      const a = many().map(x => x.trim()); fields.address = a.filter(Boolean).join(', '); fields.city = a[3] ?? ''
    }
  }
  fields.name = formatted || built
  return contact(fields, tels, mails)
}
function mecard(text) {
  const fields = {}, tels = [], mails = []
  for (const item of parts(text.replace(/^MECARD:/i, ''), ';')) {
    const at = item.indexOf(':'); if (at < 1) continue
    const key = item.slice(0, at).trim().toUpperCase(), value = unescape(item.slice(at + 1))
    if (key === 'N') fields.name ||= value.split(',').map(x => x.trim()).filter(Boolean).reverse().join(' ')
    else if (key === 'ORG') fields.org ||= value
    else if (key === 'TEL') tels.push({ value: phoneOf(value), label: 'mobile' })
    else if (key === 'EMAIL') mails.push(emailOf(value))
    else if (key === 'URL') fields.website ||= webOf(value)
    else if (key === 'ADR') fields.address ||= value
  }
  return contact(fields, tels, mails)
}
/** What the text inside a QR code means. kind: contact, link, number, email, or other (nothing is taken). @returns {Code} */
export function parseCode(raw) {
  if (typeof raw !== 'string') return nothing()
  // NEL and the line and paragraph separators are not line ends in a code: inside a value each is read as a space.
  const text = raw.replace(/^\uFEFF/, '').replace(/[\u0085\u2028\u2029]/g, ' ').trim().slice(0, 4000)
  if (/^BEGIN:VCARD/i.test(text)) return vcard(text)
  if (/^MECARD:/i.test(text)) return mecard(text)
  const out = nothing()
  // A WhatsApp link that carries its number: the number is what matters, and it is on WhatsApp.
  const wa = /^https?:\/\/(?:wa\.me\/|api\.whatsapp\.com\/send\/?\?(?:[^#]*&)?phone=)(?:\+|%2B)?(\d{7,15})(?:[/?&#]|$)/i.exec(text)
  if (wa) return { ...out, kind: 'number', values: { phone: '+' + wa[1] }, main: { label: 'mobile', whatsapp: true } }
  let m
  if ((m = /^(?:tel|smsto|sms):([^:?]*)/i.exec(text)) && phoneOf(m[1])) return { ...out, kind: 'number', values: { phone: phoneOf(m[1]) } }
  if ((m = /^mailto:([^?]*)/i.exec(text)) && emailOf(m[1])) return { ...out, kind: 'email', values: { email: emailOf(m[1]) } }
  if (!/\s/.test(text) && webOf(text)) return { ...out, kind: 'link', values: { website: webOf(text) } }
  return out
}

/** The built-in reader: a code in a picture's pixels, and where it was. null when there is none it can read. */
export function decodePixels(image, quick = false) {
  let box = null
  try {
    const text = decodeQR(image, { effort: quick ? 1 : 3, timeLimit: quick ? 220 : 900, pointsOnDetect: (p, result) => { if (typeof result === 'string') box = p.boundingBox } })
    return text ? { text, box: box ?? { x: 0, y: 0, width: image.width, height: image.height } } : null
  } catch { return null }
}
/**
 * Finds and reads a QR code in a picture (a canvas), on this device. Resolves with its text and where it sits in
 * the picture, or null. The picture goes nowhere.
 * quick: for one frame of a camera view, looked at several times a second. Only the whole frame is tried, briefly;
 * the next frame gets its turn a moment later.
 */
export async function findCode(canvas, { quick = false } = {}) {
  const W = canvas.width, H = canvas.height
  if (!W || !H) return null
  const Native = globalThis.BarcodeDetector
  if (Native) try {
    const hit = (await new Native({ formats: ['qr_code'] }).detect(canvas))[0], b = hit?.boundingBox
    if (hit?.rawValue) return { text: hit.rawValue, box: b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null }
  } catch { /* this phone's reader is not working: the built-in one is tried */ }
  // The whole picture first, then each overlapping quarter, where a small code in a corner is larger.
  const views = quick ? [[0, 0, W, H]] : [[0, 0, W, H], ...[[0, 0], [.4, 0], [0, .4], [.4, .4]].map(([fx, fy]) => [Math.round(W * fx), Math.round(H * fy), Math.round(W * .6), Math.round(H * .6)])]
  for (const [x, y, w, h] of views) {
    const scale = Math.min(1, 1600 / Math.max(w, h))
    // The whole picture at its own size is read where it is, with no copy made. A live scan looks several times a
    // second, and a phone keeps only so much picture memory (an iPhone stops giving any once its limit is passed).
    let k = canvas, t = x === 0 && y === 0 && w === W && h === H && scale === 1 ? canvas.getContext('2d', { willReadFrequently: true }) : null
    if (!t) {
      k = document.createElement('canvas'); k.width = Math.max(1, Math.round(w * scale)); k.height = Math.max(1, Math.round(h * scale))
      t = k.getContext('2d', { willReadFrequently: true }); t.drawImage(canvas, x, y, w, h, 0, 0, k.width, k.height)
    }
    const got = decodePixels(t.getImageData(0, 0, k.width, k.height), quick)
    if (k !== canvas) k.width = k.height = 0 // a copy is given back at once, not left for the browser to clear up
    if (got) return { text: got.text, box: { x: x + got.box.x / scale, y: y + got.box.y / scale, width: got.box.width / scale, height: got.box.height / scale } }
  }
  return null
}
