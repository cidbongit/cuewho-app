// A member's own copy of everything they have saved. Asked for with a recent sign-in, at most three times an hour.
// The ticket is redeemed once, within two minutes, by the same member. The copy is built for that answer and is not
// stored anywhere: only the ticket's receipt row exists, and it holds the ticket and its expiry.
import type { Route } from '../types.ts'
import { ApiError, notFound } from '../errors.ts'
import { isUuid } from '../http.ts'
import { EVENT, FACT, LINK, PERSON, TASK } from './people.ts'
import { PROJECT } from './projects.ts'
import { REQUEST, readRequests } from './requests.ts'
import { TS, fresh } from './util.ts'
import { CARDS_JSON } from './cards.ts'

const PER_HOUR = 3, TICKET_MS = 120_000
const README = 'Your CueWho records. people: who you know. details: what you noted about them, including private notes. routes: who can introduce whom. '
  + 'photos: how many meeting selfies, card pictures and contact photos CueWho holds for you; the pictures themselves are not in this file. merges: contacts you put together in the last 30 days, which you can still undo, each with the other contact as it was. myCards: your own cards, with the lines you switched off listed under hidden. followUps: promises you owe or are owed. history: what happened and when; a line with a meeting carries its event, place and private note. projects and questions: what you asked, the shortlists, your drafts and your review answers. '
  + 'A question whose status is stale is out of date: something it rested on has changed. Its drafts are included here although the screens no longer show them. '
  + 'Times are UTC; days are days in Lagos. This file was built when you asked for it and CueWho keeps no copy of it.'

export const exportRoutes: Route[] = [
  { method: 'POST', path: '/export', name: 'export.create', run: async ctx => {
    fresh(ctx)
    const recent = await ctx.sql.query<{ n: number }>(`select count(*)::int as n from operations where command = 'export.create' and created_at > $1::timestamptz`,
      [new Date(ctx.now.getTime() - 3_600_000).toISOString()])
    if (recent[0].n >= PER_HOUR) throw new ApiError(429, 'E17', 'You can export three times an hour. Try again later.', true)
    return { status: 201, data: { ticket: ctx.uuid(), expiresAt: new Date(ctx.now.getTime() + TICKET_MS).toISOString() } }
  } },
  { method: 'GET', path: '/export/:ticket', name: 'export.read', run: async (ctx, params) => {
    if (!isUuid(params.ticket)) throw notFound()
    // The receipt row is this member's own (the row rules see to that), unused, and under two minutes old. It is marked used first.
    const used = await ctx.sql.query(
      `update operations set consumed_at = $2::timestamptz
        where command = 'export.create' and result->'data'->>'ticket' = $1 and consumed_at is null and created_at > $3::timestamptz returning id`,
      [params.ticket.toLowerCase(), ctx.now.toISOString(), new Date(ctx.now.getTime() - TICKET_MS).toISOString()])
    if (!used.length) throw notFound()
    const all = <T = any>(select: string, table: string) => ctx.sql.query<T>(`select ${select} from ${table} order by created_at, id`)
    const account = (await ctx.sql.query('select display_name as "displayName", timezone, reminders from accounts where id = $1::uuid', [ctx.accountId]))[0]
    const myCards = (await ctx.sql.query<{ cards: unknown }>(`select ${CARDS_JSON} as cards from accounts where id = $1::uuid`, [ctx.accountId]))[0].cards
    return { status: 200, data: {
      format: 'cuewho-export-1', exportedAt: ctx.now.toISOString(), readme: README, account, myCards,
      // Photos are counted, never included.
      photos: (await ctx.sql.query<{ selfies: number; cards: number }>(`select count(*) filter (where kind = 'selfie')::int as selfies, count(*) filter (where kind = 'card' and merge_id is null)::int as cards,
         count(*) filter (where kind = 'contact' and merge_id is null)::int as contacts, count(*) filter (where merge_id is not null)::int as "setAside" from photos`))[0],
      merges: await ctx.sql.query(`select id, keep_id as "keptId", ${TS('merged_at')} as "mergedAt", ${TS('expires_at')} as "undoUntil",
        (select jsonb_build_object('displayName', g.display_name, 'organisation', coalesce(g.organisation,''), 'roleTitle', coalesce(g.role_title,''), 'city', coalesce(g.city,''),
           'email', coalesce(g.email,''), 'phoneE164', coalesce(g.phone_e164,''), 'metAt', coalesce(g.met_at,''), 'website', coalesce(g.website,''), 'workAddress', coalesce(g.work_address,''),
           'numbersAndEmails', record->'gonePoints') from jsonb_populate_record(null::people, record->'gone') g) as other
        from merges where expires_at > current_timestamp order by merged_at, id`),
      people: await all(PERSON, 'people'), details: await all(FACT, 'facts'), routes: await all(LINK, 'links'),
      followUps: await all(TASK, 'tasks'), history: await all(EVENT, 'events'), projects: await all(PROJECT, 'projects'),
      questions: await readRequests(ctx, await all(REQUEST, 'requests'), undefined, { everyDraft: true }),
    } }
  } },
]
