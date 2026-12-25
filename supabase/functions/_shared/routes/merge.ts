// Putting two saved contacts together, and putting them back (release 2D.2).
// The database does each as one step (cue.merge_people, cue.undo_merge), so a merge either completes or changes
// nothing. This module checks what was asked, hands it over, and gives the member a receipt. For 30 days the kept
// contact lists the merge, and it can be undone. "Not yours" and "not there" are the same answer.
import type { Route } from '../types.ts'
import { ApiError, changed, field, notFound } from '../errors.ts'
import { receiptCode } from './erase.ts'
import { MAX_CARDS, emailsOf, personColumns, phonesOf } from './people.ts'
import { TS, id, sent } from './util.ts'
import { currentNotice } from './account.ts'

// A merge chooses the kept contact's details, numbers and emails. It does not change anything else about them.
const NOT_HERE = ['state', 'email', 'phoneE164', 'noticeRef', 'source', 'keepSeparate']
/** The database functions say why they stopped in words that start "cue:". Two of them are answers for the member. */
function refusal(e: unknown): never {
  const text = String((e as Error)?.message ?? '')
  if (e instanceof ApiError) throw e
  if (text.includes('cue: changed')) throw changed()
  if (text.includes('cue: no such person')) throw notFound()
  throw e
}

export const mergeRoutes: Route[] = [
  { method: 'POST', path: '/people/:id/merge', name: 'people.merge', edit: true, run: async (ctx, params, raw, version) => {
    const body = raw as Record<string, unknown>, keep = id(params.id)
    await currentNotice(ctx) // a merge is described in the notice in force; an undo is never held up by it
    const have = async (pid: string) => (await ctx.sql.query<{ version: number }>('select version::int as version from people where id = $1::uuid', [pid]))[0]
    const kept = await have(keep)
    if (!kept) throw notFound()
    const other = id(body.otherId)
    if (other === keep) throw field('Choose two different people to merge.')
    const going = await have(other)
    if (!going) throw notFound()
    if (!Number.isInteger(body.otherVersion)) throw field('This merge is missing the version of the other person.')
    if (NOT_HERE.some(key => sent(body, key))) throw field('A merge sets the details, numbers and emails of the person you keep, and nothing else.')
    if (!sent(body, 'phones') || !sent(body, 'emails')) throw field('Say which phone numbers and emails to keep.')
    const cols = personColumns(body, false)
    const details = Object.fromEntries(Object.entries(cols).map(([col, [, value]]) => [col, value]))
    const points = [...phonesOf(body.phones), ...emailsOf(body.emails)]
    if (kept.version !== version || going.version !== body.otherVersion) throw changed()
    // The other cards of the contact being merged go to the one kept: the database's merge does that itself (migration
    // 11). The limit is checked here first so the member gets a plain message; the database refuses it too.
    const cards = (await ctx.sql.query<{ n: number }>('select count(*)::int as n from person_cards where person_id in ($1::uuid, $2::uuid)', [keep, other]))[0].n
    if (cards > MAX_CARDS - 1) throw field('Together these two contacts would have more than six cards. Remove a card from one of them first.')
    let out: { merge: string; receipt: string }
    try {
      out = (await ctx.sql.query<{ r: { merge: string; receipt: string } }>(
        'select cue.merge_people($1::uuid, $2::uuid, $3::bigint, $4::bigint, $5::text::jsonb, $6::text::jsonb) as r',
        [keep, other, version, body.otherVersion, JSON.stringify(details), JSON.stringify(points)]))[0].r
    } catch (e) { refusal(e) }
    const now = (await ctx.sql.query<{ version: number; undoUntil: string }>(
      `select p.version::int as version, ${TS('m.expires_at')} as "undoUntil" from people p, merges m where p.id = $1::uuid and m.id = $2::uuid`, [keep, out.merge]))[0]
    return { status: 200, data: { id: keep, version: now.version, mergeId: out.merge, code: receiptCode(out.receipt), undoUntil: now.undoUntil } }
  } },
  { method: 'POST', path: '/merges/:id/undo', name: 'merges.undo', run: async (ctx, params) => {
    const rows = await ctx.sql.query<{ r: { keep: string; gone: string; receipt: string } | null }>('select cue.undo_merge($1::uuid) as r', [id(params.id)])
    const r = rows[0]?.r
    if (!r) throw notFound()
    return { status: 200, data: { keptId: r.keep, restoredId: r.gone, code: receiptCode(r.receipt) } }
  } },
]
