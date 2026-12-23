// The member's own projects: a name and an optional purpose that questions can be asked under.
import type { Ctx, Route } from '../types.ts'
import { field } from '../errors.ts'
import { question } from '../rules/fields.ts'
import { normaliseName } from '../rules/duplicates.ts'
import { TS, edit, id, list, sent, type Sets } from './util.ts'

export const PROJECT_LIMITS = { title: 100, purpose: 500 }
export const PROJECT = `id, version::int as version, title, coalesce(purpose, '') as purpose, archived_at is not null as archived, ${TS('created_at')} as "createdAt"`

async function freeTitle(ctx: Ctx, title: string, except = '00000000-0000-0000-0000-000000000000') {
  const rows = await ctx.sql.query<{ title: string }>('select title from projects where id <> $1::uuid', [except])
  if (rows.some(r => normaliseName(r.title) === normaliseName(title))) throw field('That name is already in use. Choose another.')
}

export const projectRoutes: Route[] = [
  { method: 'GET', path: '/projects', name: 'projects.list', run: (ctx, params) => list(ctx.sql, PROJECT, 'projects', params) },
  { method: 'POST', path: '/projects', name: 'projects.create', run: async (ctx, _p, raw) => {
    const b = raw as Record<string, unknown>
    const title = question(b.title, 'The project name', PROJECT_LIMITS.title, true), purpose = question(b.purpose, 'The purpose', PROJECT_LIMITS.purpose)
    await freeTitle(ctx, title)
    const rows = await ctx.sql.query(
      `insert into projects(id, owner_id, title, purpose, created_at, updated_at) values($1::uuid, $2::uuid, $3, nullif($4, ''), $5::timestamptz, $5::timestamptz)
       returning id, version::int as version`, [ctx.uuid(), ctx.accountId, title, purpose, ctx.now.toISOString()])
    return { status: 201, data: rows[0] }
  } },
  { method: 'PATCH', path: '/projects/:id', name: 'projects.edit', edit: true, run: async (ctx, params, raw, version) => {
    const b = raw as Record<string, unknown>, sets: Sets = {}, pid = id(params.id)
    if (sent(b, 'title')) { const title = question(b.title, 'The project name', PROJECT_LIMITS.title, true); await freeTitle(ctx, title, pid); sets.title = ['', title] }
    if (sent(b, 'purpose')) sets.purpose = [ph => `nullif(${ph}, '')`, question(b.purpose, 'The purpose', PROJECT_LIMITS.purpose)]
    if (sent(b, 'archived')) { if (typeof b.archived !== 'boolean') throw field('Check archived.'); sets.archived_at = ['::timestamptz', b.archived ? ctx.now.toISOString() : null] }
    return { status: 200, data: await edit(ctx.sql, 'projects', pid, version!, sets) }
  } },
]
