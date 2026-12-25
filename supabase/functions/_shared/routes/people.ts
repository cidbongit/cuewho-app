// People in the member's own network. Every query runs under the member's account context,
// so "not yours" and "not there" are the same answer.
import type { Ctx, Route } from '../types.ts'
import { ApiError, field, notFound } from '../errors.ts'
import { LIMITS, oneOf, text } from '../rules/fields.ts'
import { normaliseName } from '../rules/duplicates.ts'
import { DAY, TS, edit, id, list, sent, type Sets } from './util.ts'
import { currentNotice } from './account.ts'

export const PERSON = `id, version::int as version, display_name as "displayName", coalesce(organisation,'') as organisation,
  coalesce(role_title,'') as "roleTitle", coalesce(city,'') as city, coalesce(email,'') as email, coalesce(phone_e164,'') as "phoneE164",
  coalesce(relationship,'') as relationship, tie::int as tie, coalesce(met_at,'') as "metAt", notice_ref as "noticeRef", state,
  coalesce(website,'') as website, coalesce(work_address,'') as "workAddress", source,
  coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'side', c.side) order by c.side) from photos c where c.person_id = people.id and c.kind = 'card'), '[]'::jsonb) as cards,
  coalesce((select jsonb_agg(jsonb_build_object('value', n.value, 'label', n.label, 'whatsapp', n.whatsapp, 'main', n.is_main) order by n.is_main desc, n.position) from contact_points n where n.person_id = people.id and n.kind = 'phone'), '[]'::jsonb) as phones,
  coalesce((select jsonb_agg(jsonb_build_object('value', n.value, 'main', n.is_main) order by n.is_main desc, n.position) from contact_points n where n.person_id = people.id and n.kind = 'email'), '[]'::jsonb) as emails,
  (select c.id from photos c where c.person_id = people.id and c.kind = 'contact') as "photoId",
  coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'roleTitle', coalesce(k.role_title,''), 'organisation', coalesce(k.organisation,''), 'website', coalesce(k.website,''),
    'workAddress', coalesce(k.work_address,''), 'city', coalesce(k.city,''), 'phones', to_jsonb(k.phones), 'emails', to_jsonb(k.emails)) order by k.position, k.created_at, k.id)
    from person_cards k where k.person_id = people.id), '[]'::jsonb) as "otherCards",
  coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.gone_name, 'mergedAt', ${TS('m.merged_at')}, 'undoUntil', ${TS('m.expires_at')}) order by m.merged_at desc, m.id)
    from merges m where m.keep_id = people.id and m.expires_at > current_timestamp), '[]'::jsonb) as merges,
  ${TS('created_at')} as "createdAt", ${TS('updated_at')} as "updatedAt"`
export const FACT = `id, version::int as version, person_id as "personId", kind, body, source_kind as "sourceKind", coalesce(source_ref,'') as "sourceRef",
  provenance, ${DAY('observed_on')} as "observedOn", tags, searchable, disputed, ${TS('created_at')} as "createdAt"`
export const LINK = `id, version::int as version, via_id as "viaId", target_id as "targetId", relation, source_note as "sourceNote",
  ${DAY('observed_on')} as "observedOn", active, ${TS('created_at')} as "createdAt"`
export const TASK = `id, version::int as version, person_id as "personId", project_id as "projectId", request_id as "requestId", parent_id as "parentId",
  direction, action, summary, tags, ${DAY('due_on')} as "dueOn",
  ${DAY('snoozed_until')} as "snoozedUntil", status, coalesce(outcome,'') as outcome, ${TS('closed_at')} as "closedAt", ${TS('created_at')} as "createdAt"`
export const EVENT = `id, version::int as version, person_id as "personId", task_id as "taskId", request_id as "requestId", kind, ${TS('happened_at')} as "happenedAt",
  coalesce(summary,'') as summary, reference_id as "referenceId", ${TS('created_at')} as "createdAt",
  (select jsonb_build_object('event', coalesce(m.event,''), 'venue', coalesce(m.venue,''), 'note', coalesce(m.note,'')) from meetings m where m.id = events.id) as meeting,
  (select s.id from photos s where s.meeting_id = events.id and s.kind = 'selfie') as "photoId"`

const STATES = ['active', 'archived', 'blocked'] as const
/** How a person first came in. Set when they are created and never changed. */
export const SOURCES = ['typed', 'card', 'phone', 'file'] as const
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/, PHONE = /^\+[1-9]\d{6,14}$/

// Several numbers and emails (release 2D.1). A person has up to six numbers and four emails. Each number has a kind
// and may be marked as on WhatsApp; one of each is the main one, and the main ones are also kept on the person row,
// where everything already reads them. The older way of sending one number (phoneE164) or one email still works.
export const NUMBER_KINDS = ['mobile', 'office', 'home', 'other'] as const
type Point = { kind: 'phone' | 'email'; value: string; label: string | null; whatsapp: boolean; main: boolean }
function pointList(v: unknown, what: string, max: number, one: (r: Record<string, unknown>) => Point): Point[] {
  if (!Array.isArray(v) || v.some(r => !r || typeof r !== 'object' || Array.isArray(r))) throw field(`Check the ${what}.`)
  if (v.length > max) throw field(`A person can have up to ${max} ${what}.`)
  const rows = v.map(r => { if (r.main != null && typeof r.main !== 'boolean') throw field(`Check the ${what}.`); return one(r) })
  if (new Set(rows.map(r => r.value)).size !== rows.length) throw field(`One of the ${what} is listed twice.`)
  if (rows.filter(r => r.main).length > 1) throw field(`Choose one main one among the ${what}.`)
  if (rows.length && !rows.some(r => r.main)) rows[0].main = true
  return [...rows.filter(r => r.main), ...rows.filter(r => !r.main)]
}
export const phonesOf = (v: unknown) => pointList(v, 'phone numbers', 6, r => {
  const value = typeof r.value === 'string' ? r.value.trim() : ''
  if (!PHONE.test(value)) throw field('Write each phone number with its country code, like +2348030000000.')
  if (r.whatsapp != null && typeof r.whatsapp !== 'boolean') throw field('Check the phone numbers.')
  return { kind: 'phone', value, label: r.label == null ? 'mobile' : oneOf(r.label, 'kind of number', NUMBER_KINDS), whatsapp: r.whatsapp === true, main: r.main === true }
})
export const emailsOf = (v: unknown) => pointList(v, 'email addresses', 4, r => {
  const value = typeof r.value === 'string' ? r.value.trim().toLowerCase() : ''
  if (!EMAIL.test(value) || value.length > LIMITS.short) throw field('Check the email address.')
  return { kind: 'email', value, label: null, whatsapp: false, main: r.main === true }
})
/** One value sent the older way: it becomes the main one. A value already held is promoted; an empty one removes the main and promotes the next. */
function withMain(held: Point[], kind: 'phone' | 'email', value: string): Point[] {
  const rest = held.filter(p => !p.main).map(p => ({ ...p }))
  if (!value) { if (rest.length) rest[0].main = true; return rest }
  const have = held.find(p => p.value === value)
  if (have) return [{ ...have, main: true }, ...held.filter(p => p !== have).map(p => ({ ...p, main: false }))]
  return [{ kind, value, label: kind === 'phone' ? 'mobile' : null, whatsapp: false, main: true }, ...rest]
}
/**
 * Works out a person's numbers and emails from what was sent, and puts the main ones into the columns to be saved.
 * Returns the full set to store, or null when the request said nothing about numbers or emails.
 */
async function contactPoints(ctx: Ctx, personId: string | null, body: Record<string, unknown>, cols: Sets): Promise<Point[] | null> {
  const touched = (['phones', 'emails', 'phoneE164', 'email'] as const).some(key => sent(body, key))
  if (!touched) return null
  const held = personId ? await ctx.sql.query<Point>(
    `select kind, value, label, whatsapp, is_main as main from contact_points where person_id = $1::uuid order by is_main desc, position`, [personId]) : []
  const now = (kind: 'phone' | 'email', list: string, single: string, col: string, read: (v: unknown) => Point[]) => {
    const mine = held.filter(p => p.kind === kind)
    if (sent(body, list)) { const rows = read(body[list]); cols[col] = ['', rows[0]?.value ?? null]; return rows }
    if (sent(body, single)) { // personColumns has already checked the value
      const rows = withMain(mine, kind, (cols[col]?.[1] as string | null) ?? ''); cols[col] = ['', rows[0]?.value ?? null]; return rows
    }
    return mine
  }
  return [...now('phone', 'phones', 'phoneE164', 'phone_e164', phonesOf), ...now('email', 'emails', 'email', 'email', emailsOf)]
}
// A contact's other cards (release 2E.3). The main card is the person row itself; up to five more are kept beside it,
// one for each other business or role, each with the numbers and emails printed on it. They are sent as a whole list.
export const MAX_CARDS = 6
const CARD_KEYS = ['id', 'roleTitle', 'organisation', 'website', 'workAddress', 'city', 'phones', 'emails']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
function otherCard(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw field('Check the card.')
  const r = raw as Record<string, unknown>
  if (Object.keys(r).some(k => !CARD_KEYS.includes(k)) || (r.id != null && (typeof r.id !== 'string' || !UUID.test(r.id)))) throw field('Check the card.')
  const values = (v: unknown, what: string, max: number, ok: RegExp, bad: string, lower = false) => {
    if (v != null && (!Array.isArray(v) || v.some(x => typeof x !== 'string'))) throw field(`Check the ${what}.`)
    const list = ((v ?? []) as string[]).map(x => lower ? x.trim().toLowerCase() : x.trim())
    if (list.length > max) throw field(`A card can have up to ${max} ${what}.`)
    if (list.some(x => !ok.test(x) || x.length > LIMITS.short)) throw field(bad)
    if (new Set(list).size !== list.length) throw field(`One of the ${what} is listed twice.`)
    return list
  }
  const website = text(r.website, 'Website', LIMITS.short)
  if (/^\s*(?:javascript|data|file|vbscript):/i.test(website) || /\s/.test(website)) throw field('Enter a website such as example.org, or leave it empty.')
  const card = {
    id: typeof r.id === 'string' ? r.id.toLowerCase() : null,
    roleTitle: text(r.roleTitle, 'Role', LIMITS.short), organisation: text(r.organisation, 'Organisation', LIMITS.short), website,
    workAddress: text(r.workAddress, 'Work address', LIMITS.short), city: text(r.city, 'City', LIMITS.short),
    phones: values(r.phones, 'phone numbers', 6, PHONE, 'Write each phone number with its country code, like +2348030000000.'),
    emails: values(r.emails, 'email addresses', 4, EMAIL, 'Check the email address.', true),
  }
  if (!card.roleTitle && !card.organisation && !card.website && !card.workAddress && !card.city && !card.phones.length && !card.emails.length) throw field('Add a role, an organisation or another detail, or remove this card.')
  return card
}
/** The other cards from a request body, or null when none were sent. The main card is card 1, so these count from 2. */
export function otherCardsOf(body: Record<string, unknown>) {
  if (!sent(body, 'otherCards')) return null
  if (!Array.isArray(body.otherCards)) throw field('Check the cards.')
  if (body.otherCards.length > MAX_CARDS - 1) throw field(`A contact can have up to ${MAX_CARDS} cards.`)
  const cards = body.otherCards.map((c, i) => {
    try { return otherCard(c) } catch (e) { if (e instanceof ApiError) throw new ApiError(e.status, e.code, `Card ${i + 2}: ${e.message}`, e.retryable, e.extra); throw e }
  })
  const ids = cards.map(c => c.id).filter(Boolean)
  if (new Set(ids).size !== ids.length) throw field('Two of the cards have the same id. Check the cards.')
  return cards
}
const storePoints = (ctx: Ctx, personId: string, points: Point[] | null) => points
  ? ctx.sql.query('select cue.set_contact_points($1::uuid, $2::text::jsonb)', [personId, JSON.stringify(points)]) : null

/** Validated columns for a person, from only the keys that were sent. */
export function personColumns(body: Record<string, unknown>, creating: boolean): Sets {
  const c: Sets = {}
  const opt = (key: string, col: string, label: string) => { if (sent(body, key)) c[col] = ['', text(body[key], label, LIMITS.short) || null] }
  if (creating || sent(body, 'displayName')) c.display_name = ['', text(body.displayName, 'Full name', LIMITS.displayName, true)]
  if (creating || sent(body, 'noticeRef')) c.notice_ref = ['', text(body.noticeRef, 'How you know them', LIMITS.short, true)]
  opt('organisation', 'organisation', 'Organisation'); opt('roleTitle', 'role_title', 'Role'); opt('city', 'city', 'City')
  opt('relationship', 'relationship', 'Relationship'); opt('metAt', 'met_at', 'Where you met')
  opt('workAddress', 'work_address', 'Work address')
  if (sent(body, 'website')) { // shown as text, never as a link; anything that is not a web address is still refused
    const v = text(body.website, 'Website', LIMITS.short)
    if (/^\s*(?:javascript|data|file|vbscript):/i.test(v) || /\s/.test(v)) throw field('Enter a website such as example.org, or leave it empty.')
    c.website = ['', v || null]
  }
  if (creating && sent(body, 'source')) c.source = ['', oneOf(body.source, 'where this person came from', SOURCES)]
  if (sent(body, 'email')) { const v = text(body.email, 'Email', LIMITS.short); if (v && !EMAIL.test(v)) throw field('Check the email address.'); c.email = ['', v.toLowerCase() || null] }
  if (sent(body, 'phoneE164')) { // a phone number is a long run of digits by nature, so it is checked by its own shape, not by the free-text rules
    const v = body.phoneE164 == null ? '' : typeof body.phoneE164 === 'string' ? body.phoneE164.trim() : '?'
    if (v && !PHONE.test(v)) throw field('Write the phone number with its country code, like +2348030000000.')
    c.phone_e164 = ['', v || null]
  }
  if (sent(body, 'tie')) { if (![0, 1, 2].includes(body.tie as number)) throw field('Check how you know them.'); c.tie = ['::smallint', body.tie] }
  return c
}
/** The caller's own people with the same name, whatever their state. Other accounts never match: the query is scoped by the database. */
export async function sameNamed(ctx: Ctx, displayName: string) {
  const want = normaliseName(displayName)
  const rows = await ctx.sql.query<{ id: string; displayName: string; organisation: string; city: string; state: string }>(
    `select id, display_name as "displayName", coalesce(organisation,'') as organisation, coalesce(city,'') as city, state from people order by id`)
  return rows.filter(p => normaliseName(p.displayName) === want)
}
/** Insert a person, refusing a same-name duplicate unless the member has said to keep both. */
export async function createPerson(ctx: Ctx, body: Record<string, unknown>): Promise<{ id: string; version: number }> {
  const cols = personColumns(body, true), points = await contactPoints(ctx, null, body, cols)
  if (body.keepSeparate !== true) {
    const matches = await sameNamed(ctx, cols.display_name[1] as string)
    if (matches.length) throw new ApiError(422, 'E04', 'A person with this name is already in your network.', false, { matches })
  }
  const names = Object.keys(cols)
  const rows = await ctx.sql.query<{ id: string; version: number }>(
    `insert into people(id, owner_id, ${names.join(', ')}, created_at, updated_at)
     values($1::uuid, $2::uuid, ${names.map((n, i) => `$${i + 4}${cols[n][0]}`).join(', ')}, $3::timestamptz, $3::timestamptz)
     returning id, version::int as version`,
    [ctx.uuid(), ctx.accountId, ctx.now.toISOString(), ...names.map(n => cols[n][1])])
  await storePoints(ctx, rows[0].id, points)
  return rows[0]
}
/** A person the caller may write against: theirs, and neither archived nor blocked. */
export async function activePerson(ctx: Ctx, personId: unknown): Promise<string> {
  const pid = id(personId)
  const rows = await ctx.sql.query<{ state: string }>('select state from people where id = $1::uuid', [pid])
  if (!rows.length) throw notFound()
  if (rows[0].state !== 'active') throw new ApiError(422, 'E07', 'This person is archived or blocked. Make them active first.')
  return pid
}

export const peopleRoutes: Route[] = [
  { method: 'GET', path: '/people', name: 'people.list', run: (ctx, params) => list(ctx.sql, PERSON, 'people', params) },
  { method: 'GET', path: '/people/:id', name: 'people.read', run: async (ctx, params) => {
    const pid = id(params.id)
    const person = await ctx.sql.query(`select ${PERSON} from people where id = $1::uuid`, [pid])
    if (!person.length) throw notFound()
    const q = (select: string, table: string, where: string, order: string) => ctx.sql.query(`select ${select} from ${table} where ${where} order by ${order}`, [pid])
    return { status: 200, data: {
      person: person[0],
      facts: await q(FACT, 'facts', 'person_id = $1::uuid', 'created_at, id'),
      links: await q(LINK, 'links', 'via_id = $1::uuid or target_id = $1::uuid', 'created_at, id'),
      tasks: await q(TASK, 'tasks', 'person_id = $1::uuid', 'created_at, id'),
      events: await q(EVENT, 'events', 'person_id = $1::uuid', 'happened_at desc, id'),
    } }
  } },
  { method: 'POST', path: '/people', name: 'people.create', run: async (ctx, _p, raw) => ({ status: 201, data: await createPerson(ctx, raw as Record<string, unknown>) }) },
  { method: 'PATCH', path: '/people/:id', name: 'people.edit', edit: true, run: async (ctx, params, raw, version) => {
    const body = raw as Record<string, unknown>, cols = personColumns(body, false), pid = id(params.id)
    if (sent(body, 'state')) cols.state = ['', oneOf(body.state, 'status', STATES)]
    const points = await contactPoints(ctx, pid, body, cols), others = otherCardsOf(body)
    if (others) {
      // Another card is something new kept about the contact: the notice in force must be accepted, and the contact
      // must be active, or be made active by this same save.
      await currentNotice(ctx)
      const now = await ctx.sql.query<{ state: string }>('select state from people where id = $1::uuid', [pid])
      if (!now.length) throw notFound()
      if (now[0].state !== 'active' && cols.state?.[1] !== 'active') throw new ApiError(422, 'E07', 'This person is archived or blocked. Make them active first.')
    }
    if (others && !Object.keys(cols).length) cols.updated_at = ['::timestamptz', ctx.now.toISOString()] // a change to the other cards alone still moves the person's version on
    // The person row is changed first, with the version check. The numbers and the other cards follow only if that went through.
    const data = await edit(ctx.sql, 'people', pid, version!, cols)
    await storePoints(ctx, pid, points)
    if (others) await ctx.sql.query('select cue.set_person_cards($1::uuid, $2::text::jsonb)', [pid, JSON.stringify(others)])
    return { status: 200, data }
  } },
]
