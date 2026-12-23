// Field checks shared by every route. Each throws an ApiError the pipeline turns into a 422.
import { ApiError, field } from '../errors.ts'
import { restricted, risky, sensitive } from './restricted.ts'

export const LIMITS = { displayName: 120, summary: 500, factBody: 2000, short: 240, tags: 8, tagLength: 40 }

/** A trimmed string. Refuses over-long text, and text carrying a restricted or sensitive detail. */
export function text(v: unknown, name: string, max: number, required = false): string {
  if (v === undefined || v === null) v = ''
  if (typeof v !== 'string') throw field(`Check ${name}.`)
  const s = v.trim()
  if (!s && required) throw field(`${name} is needed.`)
  if (s.length > max) throw field(`${name} is too long. Keep it under ${max} characters.`)
  if (restricted(s)) throw new ApiError(422, 'E11', 'This looks like an identity, card, account or medical detail. Remove it and save again.')
  const kind = sensitive(s)
  if (kind === 'identity') throw new ApiError(422, 'E11', 'This looks like an identity number. Remove it and save again.')
  if (kind) throw new ApiError(422, 'E11', `This looks like a ${kind} detail about a person. Remove it and save again.`)
  return s
}
function plain(v: unknown, name: string, max: number, required: boolean): string {
  if (v === undefined || v === null) v = ''
  if (typeof v !== 'string') throw field(`Check ${name}.`)
  const s = v.trim()
  if (!s && required) throw field(`${name} is needed.`)
  if (s.length > max) throw field(`${name} is too long. Keep it under ${max} characters.`)
  return s
}
/**
 * Text of a question, a need, a filter or a project. It is about the member's own work, so health topics are allowed.
 * Identity, card and account numbers, and phrases about a person's faith, ethnicity or politics, are refused.
 */
export function question(v: unknown, name: string, max: number, required = false): string {
  const s = plain(v, name, max, required)
  if (/\b\d{13,19}\b/.test(s) || /\b(?:passport number|credit card|national identity number|account number|password is|secret pin|private key)\b/i.test(s))
    throw new ApiError(422, 'E11', 'This looks like an identity, card or account detail. Remove it and try again.')
  if (restricted(s)) throw new ApiError(422, 'E11', 'This looks sensitive. Remove the restricted information and try again.') // the screen's own list
  const kind = sensitive(s, { health: false })
  if (kind === 'identity') throw new ApiError(422, 'E11', 'This looks like an identity number. Remove it and try again.')
  if (kind) throw new ApiError(422, 'E11', `This looks like a ${kind} detail about a person. Remove it and try again.`)
  return s
}
/** Text the member will copy out and send. The question rules, and no address, link or phone number. */
export function draftText(v: unknown, name: string, max: number, required = false): string {
  const s = question(v, name, max, required)
  if (risky(s)) throw new ApiError(422, 'E11', 'Remove addresses, links and phone numbers before saving a draft.')
  return s
}
/** A real calendar day as 'YYYY-MM-DD'. */
export function isoDate(v: unknown, name: string, opts: { notAfter?: string }): string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw field(`${name} must be a date.`)
  const d = new Date(v + 'T12:00:00Z')
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw field(`${name} must be a real date.`)
  if (opts.notAfter && v > opts.notAfter) throw field(`${name} cannot be after today.`)
  return v
}
export function oneOf<T extends string>(v: unknown, name: string, allowed: readonly T[]): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw field(`Check ${name}.`)
  return v as T
}
/** Up to eight short labels, lower-cased, de-duplicated. */
export function tagList(v: unknown): string[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v) || v.length > LIMITS.tags) throw field('Use up to eight topics.')
  return [...new Set(v.map(t => text(t, 'topic', LIMITS.tagLength, true).toLowerCase()))]
}
