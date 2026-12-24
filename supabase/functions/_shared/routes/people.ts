// People in the member's own network. Every query runs under the member's account context,
// so "not yours" and "not there" are the same answer.
import type { Ctx, Route } from '../types.ts'
import { ApiError, field, notFound } from '../errors.ts'
import { LIMITS, oneOf, text } from '../rules/fields.ts'
import { normaliseName } from '../rules/duplicates.ts'
import { DAY, TS, edit, id, list, sent, type Sets } from './util.ts'

export const PERSON = `id, version::int as version, display_name as "displayName", coalesce(organisation,'') as organisation,
  coalesce(role_title,'') as "roleTitle", coalesce(city,'') as city, coalesce(email,'') as email, coalesce(phone_e164,'') as "phoneE164",
  coalesce(relationship,'') as relationship, tie::int as tie, coalesce(met_at,'') as "metAt", notice_ref as "noticeRef", state,
  coalesce(website,'') as website, coalesce(work_address,'') as "workAddress", source,
  coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'side', c.side) order by c.side) from photos c where c.person_id = people.id and c.kind = 'card'), '[]'::jsonb) as cards,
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
  const cols = personColumns(body, true)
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
    const body = raw as Record<string, unknown>, cols = personColumns(body, false)
    if (sent(body, 'state')) cols.state = ['', oneOf(body.state, 'status', STATES)]
    return { status: 200, data: await edit(ctx.sql, 'people', id(params.id), version!, cols) }
  } },
]
