// Repair 5, first batch (after the Stage 2 review): the database's own guards. Each test is a minor finding of the review,
// written to fail on the eleven migrations as they stood. Invented people.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from '../service/kit.ts'

let k: any
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const own = (text: string, params: unknown[] = []) => k.owner.query(text, params)
const uuid = () => crypto.randomUUID()
const one = async (text: string, params: unknown[] = []) => (await own(text, params))[0]
async function person(acc: string, name: string, extra: Record<string, unknown> = {}) {
  const id = uuid(), cols = Object.keys(extra)
  await as(acc, `insert into people(id, owner_id, display_name, notice_ref${cols.map(c => ', ' + c).join('')}) values($1::uuid, $2::uuid, $3, 'n'${cols.map((_, i) => `, $${i + 4}`).join('')})`, [id, acc, name, ...Object.values(extra)])
  return id
}
const fact = async (acc: string, pid: string, body: string) => { const id = uuid(); await as(acc, `insert into facts(id, owner_id, person_id, kind, body, source_kind, provenance) values($1::uuid,$2::uuid,$3::uuid,'note',$4,'typed','entered')`, [id, acc, pid, body]); return id }
const task = async (acc: string, pid: string, summary: string) => { const id = uuid(); await as(acc, `insert into tasks(id, owner_id, person_id, direction, action, summary) values($1::uuid,$2::uuid,$3::uuid,'mine','promise',$4)`, [id, acc, pid, summary]); return id }
const met = async (acc: string, pid: string) => {
  const id = uuid()
  await as(acc, `insert into events(id, owner_id, person_id, kind, happened_at) values($1::uuid,$2::uuid,$3::uuid,'met',now())`, [id, acc, pid])
  await as(acc, `insert into meetings(id, owner_id, event) values($1::uuid,$2::uuid,'Launch')`, [id, acc]); return id
}
const link = async (acc: string, via: string, target: string, relation = 'can_introduce') => { const id = uuid(); await as(acc, `insert into links(id, owner_id, via_id, target_id, relation, source_note, observed_on) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,'said so',current_date)`, [id, acc, via, target, relation]); return id }
// A stand-in picture: the table checks the first bytes, the byte count and the recorded size, not the image.
const photo = async (acc: string, kind: string, o: { person?: string; meeting?: string; side?: number; w?: number; h?: number; bytes?: number }) => {
  const id = uuid(), n = o.bytes ?? 8
  await as(acc, `insert into photos(id, owner_id, kind, meeting_id, person_id, side, jpeg, bytes, width, height, notice_version, consented_at)
    values($1::uuid,$2::uuid,$3,$4::uuid,$5::uuid,$6::smallint, decode('ffd8ff','hex') || decode(repeat('00', $7::int - 3),'hex'), $7::int, $8::int, $9::int, 'n', now())`,
    [id, acc, kind, o.meeting ?? null, o.person ?? null, o.side ?? null, n, o.w ?? 320, o.h ?? (kind === 'contact' ? o.w ?? 320 : 240)])
  return id
}
const points = (acc: string, pid: string, list: unknown[]) => as(acc, 'select cue.set_contact_points($1::uuid, $2::jsonb)', [pid, JSON.stringify(list)])
const P = (value: string, o: any = {}) => ({ kind: 'phone', value, label: 'mobile', whatsapp: false, main: false, ...o })
const E = (value: string, o: any = {}) => ({ kind: 'email', value, main: false, ...o })
const version = async (pid: string) => Number((await one('select version from cue.people where id = $1', [pid])).version)
async function merge(acc: string, keep: string, gone: string, details: Record<string, unknown> = {}, pts: unknown[] = [], versions?: [number, number]) {
  const v = versions ?? [await version(keep), await version(gone)]
  const r = await as(acc, 'select cue.merge_people($1::uuid, $2::uuid, $3::bigint, $4::bigint, $5::jsonb, $6::jsonb) as r', [keep, gone, v[0], v[1], JSON.stringify(details), JSON.stringify(pts)])
  return r[0].r as { merge: string; receipt: string }
}
const undo = async (acc: string, mid: string) => (await as(acc, 'select cue.undo_merge($1::uuid) as r', [mid]))[0].r
const owners = async (table: string, ids: string[], col = 'person_id') => Object.fromEntries((await own(`select id, ${col} as p from cue.${table} where id = any($1::uuid[])`, [ids])).map((r: any) => [r.id, r.p]))
const exists = async (pid: string) => (await own('select 1 from cue.people where id = $1', [pid])).length === 1

beforeAll(async () => { k = await kit() }, 60_000)
const refused = async (p: Promise<unknown>) => { try { await p; return 'accepted' } catch (e: any) { return 'refused' } }
const card = (pid: string, cols: Record<string, unknown>) => own(`insert into cue.person_cards(id, owner_id, person_id, organisation, phones, emails) values(gen_random_uuid(), $1::uuid, $2::uuid, 'Co', $3::text[], $4::text[])`, [A, pid, cols.phones ?? [], cols.emails ?? []])

test('a contact’s other card holds one number or one email in each entry, and no empty entry', async () => {
  const p = await person(A, 'Card Checks')
  for (const [what, cols] of [['two numbers in one entry', { phones: ['+2348030000001 +2348030000002'] }], ['an empty number', { phones: ['+2348030000001', ''] }], ['a missing number', { phones: [null] }],
    ['two emails in one entry', { emails: ['a@example.test b@example.test'] }], ['an empty email', { emails: [''] }], ['a missing email', { emails: ['a@example.test', null] }], ['an email with a line break in it', { emails: ['a@example.test\nb@example.test'] }]] as const)
    expect([what, await refused(card(p, cols))]).toEqual([what, 'refused'])
  expect(await refused(card(p, { phones: ['+2348030000001', '+2348030000002'], emails: ['a@example.test', 'b@example.test'] }))).toBe('accepted')
})
test('the switched-off lines of a member’s own card cannot be listed without end', async () => {
  const ins = (hidden: string[]) => own(`insert into cue.own_cards(id, owner_id, position, display_name, colour, hidden) values(gen_random_uuid(), $1::uuid, 1, 'N', 'violet', $2::text[])`, [B, hidden])
  expect(await refused(ins(Array(8).fill('role')))).toBe('refused')
  expect(await refused(ins(['role', 'organisation', 'phone1', 'phone2', 'email', 'website', 'city']))).toBe('accepted')
})
test('the database itself refuses a photo for an account with photos switched off, and a photo filed straight under a merge', async () => {
  const p = await person(A, 'Photo Guard'), q = await person(A, 'Photo Guard Two')
  await own('update cue.accounts set photos = false where id = $1', [A])
  expect(await refused(photo(A, 'contact', { person: p }))).toBe('refused')                       // the service's own check was the only one
  await own('update cue.accounts set photos = true where id = $1', [A])
  expect(await refused(photo(A, 'contact', { person: p }))).toBe('accepted')
  const m = await merge(A, p, q)
  const under = as(A, `insert into photos(id, owner_id, kind, merge_id, jpeg, bytes, width, height, notice_version, consented_at) values(gen_random_uuid(), $1::uuid, 'contact', $2::uuid, decode('ffd8ff','hex') || decode(repeat('00', 5),'hex'), 8, 320, 320, 'n', now())`, [A, m.merge])
  expect(await refused(under)).toBe('refused')                                                     // only a merge sets a picture aside
  // a merge still sets one aside, and undo still returns it
  const r = await person(A, 'Has One'), s = await person(A, 'Has One Too'), pr = await photo(A, 'contact', { person: r }), ps = await photo(A, 'contact', { person: s })
  const m2 = await merge(A, r, s)
  expect(await owners('photos', [pr, ps])).toEqual({ [pr]: r, [ps]: null })
  await undo(A, m2.merge); expect(await owners('photos', [pr, ps])).toEqual({ [pr]: r, [ps]: s })
})
test('each replace-all function holds its contact or account for the length of its work, so two at once cannot cross', async () => {
  for (const fn of ['set_contact_points', 'set_person_cards', 'set_own_cards']) {
    const def = (await one(`select pg_get_functiondef(p.oid) as d from pg_proc p where p.pronamespace = 'cue'::regnamespace and p.proname = $1`, [fn])).d as string
    expect([fn, /FOR UPDATE/.test(def)]).toEqual([fn, true])
  }
})
test('merge records past their thirty days, with any picture they set aside, and ledger rows past their time, are cleared by one call that only the owner can make', async () => {
  const k1 = await person(A, 'Old Keep'), g1 = await person(A, 'Old Gone'), p1 = await photo(A, 'contact', { person: k1 }), p2 = await photo(A, 'contact', { person: g1 })
  const old = await merge(A, k1, g1)
  const k2 = await person(A, 'New Keep'), g2 = await person(A, 'New Gone'), fresh = await merge(A, k2, g2)
  await own(`update cue.merges set expires_at = now() - interval '1 minute' where id = $1`, [old.merge])
  await own(`insert into cue.erasures(id, kind, record_id, erased_at, expires_at) values(gen_random_uuid(), 'fact', gen_random_uuid(), now() - interval '36 days', now() - interval '1 day')`)
  const count = async () => (await one(`select (select count(*) from cue.merges where id = any($1::uuid[]))::int as merges, (select count(*) from cue.photos where id = any($2::uuid[]))::int as photos, (select count(*) from cue.erasures where expires_at < now())::int as stale`, [[old.merge, fresh.merge], [p1, p2]]))
  expect(await count()).toEqual({ merges: 2, photos: 2, stale: 1 })
  expect(await refused(as(A, 'select cue.expire_old()'))).toBe('refused')                         // not the service's to call
  expect((await one('select cue.expire_old() as r')).r).toEqual({ merges: 1, ledger: 1 })
  expect(await count()).toEqual({ merges: 1, photos: 1, stale: 0 })                                // the picture set aside went with its record; the kept contact's own stays
  expect((await own('select id from cue.merges where id = $1', [fresh.merge])).length).toBe(1); expect(await exists(k1)).toBe(true)
})
test('a contact marked "Do not contact" after a merge is still so, on both contacts, when the merge is undone', async () => {
  const keep = await person(A, 'Block Keep'), gone = await person(A, 'Block Gone'), m = await merge(A, keep, gone)
  await own(`update cue.people set state = 'blocked' where id = $1`, [keep])
  await undo(A, m.merge)
  expect((await own('select state from cue.people where id = any($1::uuid[]) order by display_name', [[keep, gone]])).map((r: any) => r.state)).toEqual(['blocked', 'blocked'])
  // one that was already so before the merge: the other contact comes back as it was
  const k = await person(A, 'Was Blocked', { state: 'blocked' }), g = await person(A, 'Was Active'), m2 = await merge(A, k, g)
  await undo(A, m2.merge)
  expect((await one('select state from cue.people where id = $1', [g])).state).toBe('active'); expect((await one('select state from cue.people where id = $1', [k])).state).toBe('blocked')
})
