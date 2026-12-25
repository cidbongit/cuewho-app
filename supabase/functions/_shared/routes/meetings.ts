// How you met. A meeting is a `met` history line plus one meetings row with the same id, holding the event, the place
// and a private note. The day and the person are the history line's, so matching and "last exchange" see a meeting
// exactly as they see any other `met` line. The note is never a detail: it cannot be approved for matching.
// No picture is accepted here or anywhere in this release.
import type { Ctx, Route } from '../types.ts'
import { changed, field, notFound } from '../errors.ts'
import { isoDate, text } from '../rules/fields.ts'
import { insertEvent } from './events.ts'
import { activePerson } from './people.ts'
import { id, sent } from './util.ts'
import { SELFIE_BODY, storePhoto } from './photos.ts'

export const MEETING_LIMITS = { event: 160, venue: 140, note: 800 }
/** Noon in Lagos keeps a recorded day on that day wherever it is read. */
const noon = (day: string) => new Date(`${day}T12:00:00+01:00`).toISOString()
const metOn = (ctx: Ctx, v: unknown) => isoDate(v, 'The date you met', { notAfter: ctx.today })
const summaryOf = (event: string, venue: string) => [event, venue].filter(Boolean).join(' · ') || 'Met in person'
// A `met` line from before release 2A has no meeting: its summary is what the screen showed as the event. A summary
// longer than an event may be is not cut: the event takes the start of it, and all of it is carried into the note.
const earlier = (summary: string) => summary === 'Met in person' ? { event: '', carried: '' }
  : { event: summary.slice(0, MEETING_LIMITS.event), carried: summary.length > MEETING_LIMITS.event ? summary : '' }
const words = (b: Record<string, unknown>) => ({
  event: text(b.event, 'Event or occasion', MEETING_LIMITS.event), venue: text(b.venue, 'Where you met', MEETING_LIMITS.venue),
  note: text(b.note, 'Your meeting note', MEETING_LIMITS.note) })

export const meetingRoutes: Route[] = [
  { method: 'POST', path: '/meetings', name: 'meetings.create', maxBody: SELFIE_BODY, run: async (ctx, _p, raw) => {
    const b = raw as Record<string, unknown>
    const day = metOn(ctx, b.metOn), w = words(b)
    const personId = await activePerson(ctx, b.personId)
    const line = await insertEvent(ctx, { personId, kind: 'met', happenedAt: noon(day), summary: summaryOf(w.event, w.venue) })
    await ctx.sql.query(`insert into meetings(id, owner_id, event, venue, note, created_at, updated_at) values($1::uuid, $2::uuid, $3, $4, $5, $6::timestamptz, $6::timestamptz)`,
      [line.id, ctx.accountId, w.event || null, w.venue || null, w.note || null, ctx.now.toISOString()])
    if (!sent(b, 'photo')) return { status: 201, data: { id: line.id, version: line.version } }
    // The meeting and its selfie are one save: if the photo is refused, the error undoes the meeting too.
    const photo = b.photo as Record<string, unknown>
    if (!photo || typeof photo !== 'object' || Array.isArray(photo)) throw field('Check the photo.')
    const photoId = await storePhoto(ctx, { kind: 'selfie', meetingId: line.id, jpeg: photo.jpeg, agreed: photo.consent })
    return { status: 201, data: { id: line.id, version: line.version, photoId } }
  } },
  { method: 'PATCH', path: '/meetings/:id', name: 'meetings.edit', edit: true, run: async (ctx, params, raw, version) => {
    const b = raw as Record<string, unknown>, mid = id(params.id)
    if (!['metOn', 'event', 'venue', 'note'].some(key => sent(b, key))) throw field('Nothing to change.')
    const rows = await ctx.sql.query<{ version: number; summary: string; event: string | null; venue: string | null; note: string | null; has: boolean }>(
      `select e.version::int as version, coalesce(e.summary,'') as summary, m.event, m.venue, m.note, m.id is not null as has
         from events e left join meetings m on m.id = e.id where e.id = $1::uuid and e.kind = 'met'`, [mid])
    if (!rows.length) throw notFound()
    const was = rows[0]
    if (was.version !== version) throw changed()
    const old = was.has ? null : earlier(was.summary)
    const now = { event: old ? old.event : was.event ?? '', venue: was.venue ?? '', note: was.note ?? '' }
    if (sent(b, 'event')) now.event = text(b.event, 'Event or occasion', MEETING_LIMITS.event)
    if (sent(b, 'venue')) now.venue = text(b.venue, 'Where you met', MEETING_LIMITS.venue)
    if (sent(b, 'note')) now.note = text(b.note, 'Your meeting note', MEETING_LIMITS.note)
    if (old?.carried) {
      now.note = now.note ? old.carried + '\n' + now.note : old.carried
      if (now.note.length > MEETING_LIMITS.note) throw field(`Keep your meeting note under ${MEETING_LIMITS.note - old.carried.length - 1} characters. The words written on this line before are kept with it.`)
    }
    const args: unknown[] = [mid, version, summaryOf(now.event, now.venue)]
    let when = ''
    if (sent(b, 'metOn')) { args.push(noon(metOn(ctx, b.metOn))); when = ', happened_at = $4::timestamptz' }
    const line = await ctx.sql.query<{ id: string; version: number }>(
      `update events set summary = $3${when} where id = $1::uuid and version = $2::bigint and kind = 'met' returning id, version::int as version`, args)
    if (!line.length) throw changed()
    await ctx.sql.query(
      `insert into meetings(id, owner_id, event, venue, note, created_at, updated_at) values($1::uuid, $2::uuid, $3, $4, $5, $6::timestamptz, $6::timestamptz)
       on conflict (id) do update set event = excluded.event, venue = excluded.venue, note = excluded.note`,
      [mid, ctx.accountId, now.event || null, now.venue || null, now.note || null, ctx.now.toISOString()])
    return { status: 200, data: line[0] }
  } },
]

/** A `met` line of the member's, with its meeting row. A line from before release 2A gets one holding what was written. */
export async function ensureMeeting(ctx: Ctx, mid: string): Promise<void> {
  const rows = await ctx.sql.query<{ summary: string; has: boolean }>(
    `select coalesce(e.summary,'') as summary, m.id is not null as has from events e left join meetings m on m.id = e.id where e.id = $1::uuid and e.kind = 'met'`, [mid])
  if (!rows.length) throw notFound()
  if (rows[0].has) return
  const old = earlier(rows[0].summary)
  await ctx.sql.query(`insert into meetings(id, owner_id, event, note, created_at, updated_at) values($1::uuid, $2::uuid, $3, $4, $5::timestamptz, $5::timestamptz)`, [mid, ctx.accountId, old.event || null, old.carried || null, ctx.now.toISOString()])
}
