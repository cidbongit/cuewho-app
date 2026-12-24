// Deleting. The service holds no DELETE on any table: it asks one of two database functions, which remove only what
// the signed-in member owns and answer with a receipt id. "Not yours" and "not there" are the same answer.
import type { Route } from '../types.ts'
import { field, notFound } from '../errors.ts'
import { oneOf } from '../rules/fields.ts'
import { fresh, id } from './util.ts'

export const ERASE_KINDS = ['person', 'fact', 'link', 'task', 'project', 'request', 'meeting', 'photo'] as const
/** The short form of a receipt a member can read out: the first eight characters, as XXXX-XXXX. */
export const receiptCode = (receipt: string) => receipt.slice(0, 4).toUpperCase() + '-' + receipt.slice(4, 8).toUpperCase()

export const eraseRoutes: Route[] = [
  { method: 'POST', path: '/erase', name: 'erase.record', run: async (ctx, _p, raw) => {
    const b = raw as Record<string, unknown>
    const kind = oneOf(b.kind, 'what to delete', ERASE_KINDS), rowId = id(b.id)
    const rows = await ctx.sql.query<{ receipt: string | null }>('select cue.erase_record($1, $2::uuid) as receipt', [kind, rowId])
    const receipt = rows[0]?.receipt
    if (!receipt) throw notFound()
    return { status: 200, data: { receipt, code: receiptCode(receipt), kind, id: rowId } }
  } },
  // The whole account. No receipt row is kept by the pipeline: the account it would belong to is gone.
  { method: 'POST', path: '/account/erase', name: 'erase.account', bare: true, run: async (ctx, _p, raw) => {
    if ((raw as Record<string, unknown>).confirm !== 'DELETE') throw field('Type DELETE exactly to proceed.')
    fresh(ctx)
    const rows = await ctx.sql.query<{ receipt: string | null }>('select cue.erase_account() as receipt')
    const receipt = rows[0]?.receipt
    if (!receipt) throw notFound()
    return { status: 200, data: { receipt, code: receiptCode(receipt) } }
  } },
]
