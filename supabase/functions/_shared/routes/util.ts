// Helpers shared by the route modules.
import type { Ctx, Sql } from '../types.ts'
import { changed, field, notFound, signIn, ApiError } from '../errors.ts'
import { isUuid } from '../http.ts'

export const TS = (col: string) => `to_char(${col} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`
export const DAY = (col: string) => `to_char(${col}, 'YYYY-MM-DD')`

/** For the steps that hand over or remove everything: the member must have signed in with a fresh code within the last few minutes. */
export function fresh(ctx: Ctx, minutes = 10): void {
  const age = ctx.signedInAt ? ctx.now.getTime() - ctx.signedInAt.getTime() : Infinity
  if (!(age >= -60_000 && age <= minutes * 60_000)) throw new ApiError(401, 'E13', 'Sign in again to confirm it is you.', false, { recent: true })
}
/** An id from the path or body. Anything that is not a UUID is simply "not found". */
export function id(v: unknown): string {
  if (!isUuid(v)) throw notFound()
  return v.toLowerCase()
}
export function page(params: Record<string, string>): { limit: number; cursor: string } {
  const limit = params.limit === undefined ? 200 : Number(params.limit)
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) throw field('limit must be between 1 and 500.')
  if (params.cursor !== undefined && !isUuid(params.cursor)) throw field('Check cursor.')
  return { limit, cursor: params.cursor ?? '00000000-0000-0000-0000-000000000000' }
}
/** Rows ordered by id after the cursor, one more than asked to learn whether a next page exists. */
export async function list<T extends { id: string }>(sql: Sql, select: string, table: string, params: Record<string, string>, where = 'true', args: unknown[] = []) {
  const { limit, cursor } = page(params)
  const rows = await sql.query<T>(`select ${select} from ${table} where id > $1::uuid and (${where}) order by id limit ${limit + 1}`, [cursor, ...args])
  const items = rows.slice(0, limit)
  return { status: 200, data: { items, next: rows.length > limit ? items[items.length - 1].id : null } }
}
/** Only the keys the caller actually sent. */
export const sent = (body: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(body, key)

/**
 * Apply an edit only if the caller holds the current version.
 * sets: column -> [sql cast or expression builder, value]. Returns the id and new version.
 */
export type Sets = Record<string, [string | ((placeholder: string) => string), unknown]>
/** For a text[] column: bind the list as JSON and unpack it in SQL, which every driver handles the same way. */
export const asTextArray = (ph: string) => `array(select jsonb_array_elements_text(${ph}::text::jsonb))`
export async function edit(sql: Sql, table: string, rowId: string, version: number, sets: Sets, returning = ''): Promise<any> {
  const cols = Object.keys(sets)
  if (!cols.length) throw field('Nothing to change.')
  const assigns = cols.map((c, i) => { const cast = sets[c][0], ph = '$' + (i + 3); return `${c} = ${typeof cast === 'function' ? cast(ph) : ph + cast}` }).join(', ')
  const rows = await sql.query<any>(
    `update ${table} set ${assigns} where id = $1::uuid and version = $2::bigint returning id, version::int as version${returning ? ', ' + returning : ''}`,
    [rowId, version, ...cols.map(c => sets[c][1])])
  if (rows.length) return rows[0]
  const exists = await sql.query(`select 1 from ${table} where id = $1::uuid`, [rowId])
  throw exists.length ? changed() : notFound()
}
