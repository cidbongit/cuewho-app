// Follow-ups: promises the member owes and promises owed to them. A reply never closes one; only the member does.
import type { Ctx, Route } from '../types.ts'
import { changed, field, notFound } from '../errors.ts'
import { LIMITS, isoDate, oneOf, tagList, text } from '../rules/fields.ts'
import { DAY, edit, id, list, type Sets } from './util.ts'
import { TASK } from './people.ts'
import { happened, insertEvent } from './events.ts'

export const TASK_ACTIONS = ['promise', 'reconnect', 'ask_advice', 'offer_help', 'request_intro', 'share_feedback', 'collaborate', 'thank', 'check_in'] as const
const DIRECTIONS = ['mine', 'theirs'] as const, STATUSES = ['open', 'done', 'skipped'] as const
const MOVES = ['done', 'skip', 'snooze', 'reopen', 'reschedule'] as const

/** An optional pointer to one of the member's own rows. Another member's row is simply not found. */
export async function own(ctx: Ctx, table: 'projects' | 'requests' | 'tasks', v: unknown): Promise<string | null> {
  if (v === undefined || v === null || v === '') return null
  const rowId = id(v)
  if (!(await ctx.sql.query(`select 1 from ${table} where id = $1::uuid`, [rowId])).length) throw notFound()
  return rowId
}
export async function createTask(ctx: Ctx, personId: string, t: Record<string, unknown>) {
  const direction = oneOf(t.direction, 'who owes it', DIRECTIONS), action = oneOf(t.action, 'the next action', TASK_ACTIONS)
  const summary = text(t.summary, 'What should you remember', LIMITS.summary, true)
  const dueOn = t.dueOn == null || t.dueOn === '' ? null : isoDate(t.dueOn, 'The due date', {})
  const projectId = await own(ctx, 'projects', t.projectId), requestId = await own(ctx, 'requests', t.requestId), parentId = await own(ctx, 'tasks', t.parentId)
  const rows = await ctx.sql.query<{ id: string; version: number; status: string; direction: string; dueOn: string | null; personId: string }>(
    `insert into tasks(id, owner_id, person_id, direction, action, summary, tags, due_on, created_at, updated_at, project_id, request_id, parent_id)
     values($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, array(select jsonb_array_elements_text($7::text::jsonb)), $8::date, $9::timestamptz, $9::timestamptz, $10::uuid, $11::uuid, $12::uuid)
     returning id, version::int as version, status, direction, ${DAY('due_on')} as "dueOn", person_id as "personId"`,
    [ctx.uuid(), ctx.accountId, personId, direction, action, summary, JSON.stringify(tagList(t.tags)), dueOn, ctx.now.toISOString(), projectId, requestId, parentId])
  return rows[0]
}

export const taskRoutes: Route[] = [
  { method: 'GET', path: '/tasks', name: 'tasks.list', run: (ctx, params) =>
    params.status === undefined ? list(ctx.sql, TASK, 'tasks', params)
      : list(ctx.sql, TASK, 'tasks', params, 'status = $2', [oneOf(params.status, 'status', STATUSES)]) },
  { method: 'POST', path: '/tasks/:id/transition', name: 'tasks.transition', edit: true, run: async (ctx, params, raw, version) => {
    const b = raw as Record<string, unknown>, tid = id(params.id), move = oneOf(b.action, 'the action', MOVES)
    const now = await ctx.sql.query<{ status: string; direction: string; personId: string; version: number }>(
      'select status, direction, person_id as "personId", version::int as version from tasks where id = $1::uuid', [tid])
    if (!now.length) throw notFound()
    if (now[0].version !== version) throw changed() // a stale device learns the record changed before anything else
    const t = now[0], stamp = ctx.now.toISOString()
    const open = (yes: boolean) => { if ((t.status === 'open') !== yes) throw field(yes ? 'This follow-up is already closed.' : 'This follow-up is still open.') }
    const sets: Sets = {}
    let kind: string, happenedAt = stamp
    if (move === 'done' || move === 'skip') {
      open(true)
      sets.outcome = ['', text(b.outcome, 'The outcome', LIMITS.summary, true)]
      if (b.happenedAt != null) happenedAt = happened(ctx, b.happenedAt)
      sets.status = ['', move === 'done' ? 'done' : 'skipped']; sets.closed_at = ['::timestamptz', stamp]
      kind = move === 'skip' ? 'skipped' : t.direction === 'mine' ? 'delivered' : 'received'
    } else if (move === 'snooze') {
      open(true)
      const until = isoDate(b.until, 'The snooze date', {})
      if (until <= ctx.today) throw field('Snooze to a later day.')
      sets.snoozed_until = ['::date', until]; kind = 'snoozed'
    } else if (move === 'reschedule') {
      open(true)
      sets.due_on = ['::date', isoDate(b.dueOn, 'The due date', {})]; sets.snoozed_until = ['::date', null]; kind = 'rescheduled'
    } else {
      open(false)
      sets.status = ['', 'open']; sets.closed_at = ['::timestamptz', null]; sets.outcome = ['', null]; kind = 'reopened'
    }
    const task = await edit(ctx.sql, 'tasks', tid, version!, sets, `status, ${DAY('due_on')} as "dueOn", ${DAY('snoozed_until')} as "snoozedUntil"`)
    const ev = await insertEvent(ctx, { personId: t.personId, taskId: tid, kind, happenedAt })
    return { status: 200, data: { task, event: { id: ev.id, kind: ev.kind, taskId: ev.taskId, version: ev.version } } }
  } },
]
