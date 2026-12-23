// Dated interactions with a person: what actually happened, recorded separately from promises.
import type { Ctx, Route } from '../types.ts'
import { field, notFound } from '../errors.ts'
import { LIMITS, oneOf, text } from '../rules/fields.ts'
import { lagosDay } from '../rules/day.ts'
import { EVENT, activePerson } from './people.ts'
import { id, list } from './util.ts'

/** Kinds a member records by hand. The other kinds are written only by follow-up transitions. */
export const INTERACTIONS = ['attempted', 'sent', 'delivered', 'spoke', 'reply', 'met', 'received'] as const
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/

/** A real moment, no later than today in Lagos. */
export function happened(ctx: Ctx, v: unknown, name = 'When it happened'): string {
  if (typeof v !== 'string' || !STAMP.test(v) || Number.isNaN(Date.parse(v))) throw field(`${name} must be a date and time.`)
  if (lagosDay(new Date(v)) > ctx.today) throw field(`${name} cannot be after today.`)
  return new Date(v).toISOString()
}
export async function insertEvent(ctx: Ctx, e: { personId: string; taskId?: string | null; kind: string; happenedAt: string; summary?: string | null; referenceId?: string | null; requestId?: string | null }) {
  const rows = await ctx.sql.query<{ id: string; version: number; kind: string; referenceId: string | null; taskId: string | null }>(
    `insert into events(id, owner_id, person_id, task_id, kind, happened_at, summary, reference_id, created_at, updated_at, request_id)
     values($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::timestamptz, $7, $8::uuid, $9::timestamptz, $9::timestamptz, $10::uuid)
     returning id, version::int as version, kind, reference_id as "referenceId", task_id as "taskId"`,
    [ctx.uuid(), ctx.accountId, e.personId, e.taskId ?? null, e.kind, e.happenedAt, e.summary || null, e.referenceId ?? null, ctx.now.toISOString(), e.requestId ?? null])
  return rows[0]
}

export const eventRoutes: Route[] = [
  { method: 'GET', path: '/events', name: 'events.list', run: (ctx, params) => list(ctx.sql, EVENT, 'events', params) },
  { method: 'POST', path: '/events', name: 'events.create', run: async (ctx, _p, raw) => {
    const b = raw as Record<string, unknown>
    const kind = oneOf(b.kind, 'the kind of interaction', INTERACTIONS)
    const happenedAt = happened(ctx, b.happenedAt)
    const summary = text(b.summary, 'What was said', LIMITS.summary)
    const personId = await activePerson(ctx, b.personId)
    let taskId: string | null = null, referenceId: string | null = null
    if (b.taskId != null) {
      taskId = id(b.taskId)
      if (!(await ctx.sql.query('select 1 from tasks where id = $1::uuid and person_id = $2::uuid', [taskId, personId])).length) throw notFound()
    }
    if (b.referenceId != null) {
      referenceId = id(b.referenceId)
      if (!(await ctx.sql.query('select 1 from events where id = $1::uuid and person_id = $2::uuid', [referenceId, personId])).length) throw notFound()
    }
    const requestId = b.requestId == null || b.requestId === '' ? null : id(b.requestId)
    if (requestId && !(await ctx.sql.query('select 1 from requests where id = $1::uuid', [requestId])).length) throw notFound()
    return { status: 201, data: await insertEvent(ctx, { personId, taskId, kind, happenedAt, summary, referenceId, requestId }) }
  } },
]
