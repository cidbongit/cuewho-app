// Who can introduce whom, as the member has recorded it. Both ends must be the member's own active people.
import type { Route } from '../types.ts'
import { ApiError, field } from '../errors.ts'
import { LIMITS, isoDate, oneOf, text } from '../rules/fields.ts'
import { LINK, activePerson } from './people.ts'
import { edit, id, list, sent, type Sets } from './util.ts'

const RELATIONS = ['can_introduce', 'introduced_before', 'worked_with', 'other'] as const
const route = (message: string) => new ApiError(422, 'E08', message)

export const linkRoutes: Route[] = [
  { method: 'GET', path: '/links', name: 'links.list', run: (ctx, params) => list(ctx.sql, LINK, 'links', params) },
  { method: 'POST', path: '/links', name: 'links.create', run: async (ctx, _p, raw) => {
    const b = raw as Record<string, unknown>
    const relation = oneOf(b.relation, 'the relationship', RELATIONS)
    const sourceNote = text(b.sourceNote, 'How you know this', LIMITS.summary, true)
    const observedOn = isoDate(b.observedOn, 'The date', { notAfter: ctx.today })
    const via = await activePerson(ctx, b.viaId), target = await activePerson(ctx, b.targetId)
    if (via === target) throw route('Choose two different people.')
    const same = await ctx.sql.query('select 1 from links where via_id = $1::uuid and target_id = $2::uuid and relation = $3', [via, target, relation])
    if (same.length) throw route('This route is already recorded.')
    if (relation === 'can_introduce') {
      const reverse = await ctx.sql.query(`select 1 from links where via_id = $2::uuid and target_id = $1::uuid and relation = 'can_introduce' and active`, [via, target])
      if (reverse.length) throw route('The opposite route is already recorded. Switch that one off first.')
    }
    const rows = await ctx.sql.query(
      `insert into links(id, owner_id, via_id, target_id, relation, source_note, observed_on, created_at, updated_at)
       values($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7::date, $8::timestamptz, $8::timestamptz) returning id, version::int as version`,
      [ctx.uuid(), ctx.accountId, via, target, relation, sourceNote, observedOn, ctx.now.toISOString()])
    return { status: 201, data: rows[0] }
  } },
  { method: 'PATCH', path: '/links/:id', name: 'links.edit', edit: true, run: async (ctx, params, raw, version) => {
    const b = raw as Record<string, unknown>, sets: Sets = {}
    if (sent(b, 'active')) { if (typeof b.active !== 'boolean') throw field('Check active.'); sets.active = ['::boolean', b.active] }
    if (sent(b, 'sourceNote')) sets.source_note = ['', text(b.sourceNote, 'How you know this', LIMITS.summary, true)]
    return { status: 200, data: await edit(ctx.sql, 'links', id(params.id), version!, sets, 'active') }
  } },
]
