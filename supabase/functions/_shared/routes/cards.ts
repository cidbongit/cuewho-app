// The member's own cards (release 2E.2): up to six, one for each business or role. They are the member's own
// details, kept with the account and seen by no one else. The code and the contact file are made on the phone;
// the service only keeps the lines. Checks here are repeated by the table's own constraints.
import { ApiError, field } from '../errors.ts'
import { LIMITS, oneOf, question, text } from '../rules/fields.ts'

export const MAX_CARDS = 6
export const CARD_COLOURS = ['violet', 'indigo', 'ink', 'green', 'coral'] as const
/** The lines a member can switch off, so they stay with the card but go on no code and in no contact file. */
export const CARD_LINES = ['role', 'organisation', 'phone1', 'phone2', 'email', 'website', 'city'] as const
const KEYS = ['id', 'label', 'displayName', 'roleTitle', 'organisation', 'phones', 'email', 'website', 'city', 'colour', 'hidden']
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, PHONE = /^\+[1-9]\d{6,14}$/, UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** The cards of the account row in scope, in order, as the screens read them. `accounts` must be the row's table. */
export const CARDS_JSON = `coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'label', coalesce(c.label,''), 'displayName', c.display_name,
  'roleTitle', coalesce(c.role_title,''), 'organisation', coalesce(c.organisation,''), 'phones', to_jsonb(array_remove(array[c.phone1, c.phone2], null)),
  'email', coalesce(c.email,''), 'website', coalesce(c.website,''), 'city', coalesce(c.city,''), 'colour', c.colour, 'hidden', to_jsonb(c.hidden)) order by c.position)
  from own_cards c where c.owner_id = accounts.id), '[]'::jsonb)`

type Stored = { id: string | null; label: string; displayName: string; roleTitle: string; organisation: string; phone1: string; phone2: string; email: string; website: string; city: string; colour: string; hidden: string[] }

function one(raw: unknown): Stored {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw field('Check the card.')
  const r = raw as Record<string, unknown>
  if (Object.keys(r).some(k => !KEYS.includes(k))) throw field('Check the card.')
  if (r.id != null && (typeof r.id !== 'string' || !UUID.test(r.id))) throw field('Check the card.')
  const phones = r.phones ?? []
  if (!Array.isArray(phones) || phones.some(p => typeof p !== 'string')) throw field('Check the phone numbers.')
  if (phones.length > 2) throw field('A card can have up to 2 phone numbers.')
  const numbers = (phones as string[]).map(p => p.trim())
  if (numbers.some(p => !PHONE.test(p))) throw field('Write each phone number with its country code, like +2348030000000.')
  if (new Set(numbers).size !== numbers.length) throw field('One of the phone numbers is listed twice.')
  const email = typeof r.email === 'string' ? r.email.trim().toLowerCase() : r.email == null ? '' : null
  if (email === null || (email && (!EMAIL.test(email) || email.length > LIMITS.short))) throw field('Check the email address.')
  const website = text(r.website, 'Website', LIMITS.short)
  if (/^\s*(?:javascript|data|file|vbscript):/i.test(website) || /\s/.test(website)) throw field('Enter a website such as example.org, or leave it empty.')
  const hidden = r.hidden ?? []
  if (!Array.isArray(hidden) || hidden.some(h => !(CARD_LINES as readonly unknown[]).includes(h)) || new Set(hidden).size !== hidden.length) throw field('Check which lines are on the card.')
  return {
    id: typeof r.id === 'string' ? r.id.toLowerCase() : null,
    // The label, role and organisation are the member's own: a health word in them (a clinic, a specialism) is their
    // work, not a detail about someone else. Identity, card and account numbers are still refused.
    label: question(r.label, 'Label', 40), displayName: text(r.displayName, 'Name', LIMITS.displayName, true),
    roleTitle: question(r.roleTitle, 'Role', 160), organisation: question(r.organisation, 'Organisation', 160),
    phone1: numbers[0] ?? '', phone2: numbers[1] ?? '', email, website, city: text(r.city, 'City', 80),
    colour: oneOf(r.colour, 'card colour', CARD_COLOURS), hidden: hidden as string[],
  }
}
/** The cards from a request body, checked. A refusal names the card it is about. */
export function cardsOf(body: unknown): Stored[] {
  const b = body as Record<string, unknown> | null
  if (!b || typeof b !== 'object' || Object.keys(b).some(k => k !== 'cards') || !Array.isArray(b.cards)) throw field('Check the cards.')
  if (b.cards.length > MAX_CARDS) throw field(`You can keep up to ${MAX_CARDS} cards.`)
  const cards = b.cards.map((c, i) => {
    try { return one(c) } catch (e) {
      if (e instanceof ApiError) throw new ApiError(e.status, e.code, `Card ${i + 1}: ${e.message}`, e.retryable, e.extra)
      throw e
    }
  })
  const ids = cards.map(c => c.id).filter(Boolean)
  if (new Set(ids).size !== ids.length) throw field('Two of the cards have the same id. Check the cards.')
  return cards
}
