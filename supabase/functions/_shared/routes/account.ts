// The member's own account. The id is the verified sign-in identity; nothing here accepts an id from the client.
import type { Ctx, Route } from '../types.ts'
import { ApiError, field, noticeFirst } from '../errors.ts'
import { LIMITS, oneOf, text } from '../rules/fields.ts'
import { edit, sent, type Sets } from './util.ts'
import { CARDS_JSON, CARD_COLOURS, MAX_CARDS, cardsOf } from './cards.ts'
export { CARD_COLOURS }

// founder-test-2027-01 (release 2B) added photos: a selfie on a meeting, and a card picture when the member chooses.
// founder-test-2027-02 (release 2D.2) adds the contact photo, several numbers with a WhatsApp mark, the links that hand a
// number or address to WhatsApp or Google, and the record kept for 30 days so a merge can be undone.
// founder-test-2027-03 (release 2E.2) adds the member's own cards: CueWho now keeps the member's own contact details,
// and showing or sharing a card hands them to whoever receives it.
// founder-test-2027-04 (release 2E.3) adds a contact's other cards, and "Save to my phone's contacts", which hands a
// contact's details to the phone's own contacts, from where the phone may copy them to Google or Apple.
// founder-test-2027-05 (release 2C) says how a person is brought in from the phone's contact picker (one contact,
// chosen by the member) and from a connections file (read on the phone, never sent).
export const NOTICE_VERSION = 'founder-test-2027-05'
/** How long a merge of two contacts can be undone. The database sets the same 30 days on each merge record. */
export const UNDO_DAYS = 30
/** Refuses (E19) until the member has accepted the notice in force: it is the one that says what is being kept. */
export async function currentNotice(ctx: Ctx): Promise<void> {
  const acct = await ctx.sql.query<{ notice: string }>('select notice_version as notice from accounts where id = $1::uuid', [ctx.accountId])
  if (acct[0]?.notice !== NOTICE_VERSION) throw noticeFirst()
}
const SELECT = `id, display_name as "displayName", timezone, notice_version as "noticeVersion", notice_version = '${NOTICE_VERSION}' as "noticeCurrent", photos, card_colour as "cardColour", ${UNDO_DAYS} as "undoDays", ${CARDS_JSON} as cards, ${MAX_CARDS} as "maxCards", 6 as "contactCards", reminders, status, version::int as version`

export const accountRoutes: Route[] = [
  { method: 'GET', path: '/account', name: 'account.read', open: true, run: async ctx => {
    const rows = await ctx.sql.query(`select ${SELECT} from accounts where id = $1::uuid`, [ctx.accountId])
    if (!rows.length) throw new ApiError(404, 'E01', 'No account yet.')
    // Opening CueWho is when merge records past their 30 days, and any picture set aside under them, are removed.
    await ctx.sql.query('select cue.purge_merges()')
    return { status: 200, data: rows[0] }
  } },
  { method: 'POST', path: '/account', name: 'account.create', open: true, run: async (ctx, _p, raw) => {
    const body = raw as Record<string, unknown>
    const displayName = text(body.displayName, 'Your name', LIMITS.displayName, true)
    if (body.adult !== true) throw field('Confirm that you are 18 or over.')
    if (body.noticeVersion !== NOTICE_VERSION) throw field('Read and accept the current notice.')
    const had = await ctx.sql.query<{ id: string; version: number }>('select id, version::int as version from accounts where id = $1::uuid', [ctx.accountId])
    if (had.length) return { status: 200, data: had[0] }
    const rows = await ctx.sql.query(
      `insert into accounts(id, subject_key, display_name, notice_version, accepted_at, status, created_at, updated_at)
       values($1::uuid, $1::text, $2, $3, $4::timestamptz, 'active', $4::timestamptz, $4::timestamptz) returning id, version::int as version`,
      [ctx.accountId, displayName, NOTICE_VERSION, ctx.now.toISOString()])
    return { status: 201, data: rows[0] }
  } },
  // Accepting a newer notice. The version must be the current one; an older or made-up version is refused.
  { method: 'POST', path: '/account/notice', name: 'account.notice', run: async (ctx, _p, raw) => {
    if ((raw as Record<string, unknown>).noticeVersion !== NOTICE_VERSION) throw field('Read and accept the current notice.')
    const rows = await ctx.sql.query(
      `update accounts set notice_version = $2, accepted_at = $3::timestamptz where id = $1::uuid
       returning notice_version as "noticeVersion", notice_version = '${NOTICE_VERSION}' as "noticeCurrent", version::int as version`,
      [ctx.accountId, NOTICE_VERSION, ctx.now.toISOString()])
    return { status: 200, data: rows[0] }
  } },
  { method: 'PATCH', path: '/account', name: 'account.edit', edit: true, run: async (ctx, _p, raw, version) => {
    const body = raw as Record<string, unknown>, sets: Sets = {}
    if (sent(body, 'displayName')) sets.display_name = ['', text(body.displayName, 'Your name', LIMITS.displayName, true)]
    if (sent(body, 'reminders')) { if (typeof body.reminders !== 'boolean') throw field('Check reminders.'); sets.reminders = ['::boolean', body.reminders] }
    if (sent(body, 'cardColour')) sets.card_colour = ['', oneOf(body.cardColour, 'card colour', CARD_COLOURS)] // one colour for all the member's contact cards
    return { status: 200, data: await edit(ctx.sql, 'accounts', ctx.accountId, version!, sets) }
  } },
  // The member's own cards, replaced as a whole under the account's version. The first card is the main one.
  { method: 'POST', path: '/account/cards', name: 'account.cards', edit: true, run: async (ctx, _p, raw, version) => {
    const cards = cardsOf(raw)
    const acct = await ctx.sql.query<{ notice: string }>('select notice_version as notice from accounts where id = $1::uuid', [ctx.accountId])
    if (acct[0]?.notice !== NOTICE_VERSION) throw noticeFirst() // the notice that says CueWho keeps the member's own details
    const row = await edit(ctx.sql, 'accounts', ctx.accountId, version!, { updated_at: ['::timestamptz', ctx.now.toISOString()] })
    await ctx.sql.query('select cue.set_own_cards($1::text::jsonb)', [JSON.stringify(cards)])
    // The answer is the account's id and new version only. It is kept for a day as the receipt of this save, and a
    // receipt must not hold the member's details (nor would six cards fit in one). The screens read the account again.
    return { status: 200, data: row }
  } },
]
