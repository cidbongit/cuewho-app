// Repair 1 after the Stage 2 independent review (24 December 2026): merge and undo. Each test is a fault the review
// proved, written to fail on migration 8 as it stood. Invented people.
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

const pts = async (pid: string) => (await own(`select kind, value, is_main as main from cue.contact_points where person_id = $1 order by kind desc, position`, [pid])).map((r: any) => `${r.value}${r.main ? '*' : ''}`)
const row = async (pid: string) => one('select phone_e164 as phone, email from cue.people where id = $1', [pid])
const ends = async (id: string) => { const l = await one('select via_id as via, target_id as target from cue.links where id = $1', [id]); return l ? [l.via, l.target] : null }
const cards = (acc: string, pid: string, list: unknown[]) => as(acc, 'select cue.set_person_cards($1::uuid, $2::jsonb)', [pid, JSON.stringify(list)])
const cardsOf = async (pid: string) => (await own('select organisation as org, came_from from cue.person_cards where person_id = $1 order by position, created_at, id', [pid])).map((r: any) => r.org)

test('undo gives the kept contact back a number and an email the merge dropped, and its main number', async () => {
  const keep = await person(A, 'Keep', { phone_e164: '+2348030000001', email: 'keep@example.test' }), gone = await person(A, 'Gone', { phone_e164: '+2348030000002' })
  await points(A, keep, [P('+2348030000001', { main: true }), E('keep@example.test', { main: true })]); await points(A, gone, [P('+2348030000002', { main: true })])
  const m = await merge(A, keep, gone, {}, [P('+2348030000002', { main: true })])              // the member unticked the kept contact's own number and email
  expect(await pts(keep)).toEqual(['+2348030000002*'])
  await points(A, keep, [P('+2348030000002', { main: true }), P('+2348030000009')])            // and added a number since
  await undo(A, m.merge)
  expect(await pts(keep)).toEqual(['+2348030000009', '+2348030000001*', 'keep@example.test*'])  // what came from the other contact goes; what was added stays; what was dropped is back
  expect(await row(keep)).toEqual({ phone: '+2348030000001', email: 'keep@example.test' })
  expect(await pts(gone)).toEqual(['+2348030000002*'])
})
test('what comes back on undo never takes the kept contact past six numbers', async () => {
  const keep = await person(A, 'Full'), gone = await person(A, 'Full G')
  await points(A, keep, [P('+2348030000100'), P('+2348030000101', { main: true })]); await points(A, gone, [P('+2348030000102', { main: true })])   // the main one is listed second
  const m = await merge(A, keep, gone, {}, [P('+2348030000102', { main: true })])                // both of the kept contact's own numbers unticked
  await points(A, keep, [P('+2348030000102', { main: true }), ...[3, 4, 5, 6, 7].map(n => P('+234803000010' + n))])   // five added since: six in all
  await undo(A, m.merge)                                                                         // one goes, two want to come back, only one fits: the one that was main
  expect(await pts(keep)).toEqual(['+2348030000103', '+2348030000104', '+2348030000105', '+2348030000106', '+2348030000107', '+2348030000101*'])
})
test('three records of one person: undoing the first merge leaves a number the still-merged contact also had', async () => {
  const a = await person(A, 'Tri A'), b = await person(A, 'Tri B'), c = await person(A, 'Tri C')
  await points(A, a, [P('+2348030000201', { main: true })]); await points(A, b, [P('+2348030000202', { main: true })]); await points(A, c, [P('+2348030000202', { main: true })])
  const both = [P('+2348030000201', { main: true }), P('+2348030000202')]
  const m1 = await merge(A, a, b, {}, both); await merge(A, a, c, {}, both)
  await undo(A, m1.merge)
  expect(await pts(a)).toEqual(['+2348030000201*', '+2348030000202']); expect(await pts(b)).toEqual(['+2348030000202*'])
})
test('routes come back to the right contacts whichever merge is undone first', async () => {
  const a = await person(A, 'R A'), b = await person(A, 'R B'), c = await person(A, 'R C'), d = await person(A, 'R D')
  const l = await link(A, c, b)                                                                   // C can introduce B
  const m1 = await merge(A, a, b), m2 = await merge(A, d, c)
  expect(await ends(l)).toEqual([d, a])
  await undo(A, m1.merge); await undo(A, m2.merge)                                               // oldest first
  expect(await ends(l)).toEqual([c, b])
  // both ends merged into one contact: the route is taken out by the second merge, and still comes back right
  const p = await person(A, 'S A'), q = await person(A, 'S B'), r = await person(A, 'S C'), l2 = await link(A, q, r)
  const n1 = await merge(A, p, q), n2 = await merge(A, p, r)
  expect(await ends(l2)).toBeNull()
  await undo(A, n1.merge); await undo(A, n2.merge)
  expect(await ends(l2)).toEqual([q, r])
})
test('a contact photo set aside by a later merge takes the empty place when an earlier merge is undone, and goes home when its own is', async () => {
  const a = await person(A, 'Ph A'), b = await person(A, 'Ph B'), c = await person(A, 'Ph C')
  const pb = await photo(A, 'contact', { person: b }), pc = await photo(A, 'contact', { person: c })
  const m1 = await merge(A, a, b), m2 = await merge(A, a, c)
  expect(await owners('photos', [pb, pc])).toEqual({ [pb]: a, [pc]: null })
  await undo(A, m1.merge)
  expect(await owners('photos', [pb, pc])).toEqual({ [pb]: b, [pc]: a })                          // not left hidden, to be purged in 30 days
  await undo(A, m2.merge)
  expect(await owners('photos', [pb, pc])).toEqual({ [pb]: b, [pc]: c })
})
test('a shortlist place that used a route the merge takes out keeps its drafted message, on the kept contact’s route; undo points it back', async () => {
  const keep = await person(A, 'Dr Keep'), gone = await person(A, 'Dr Gone'), conn = await person(A, 'Connector'), rid = uuid(), rec = uuid(), draft = uuid()
  const lk = await link(A, conn, keep), lg = await link(A, conn, gone)
  await as(A, `insert into requests(id,owner_id,family_id,revision,brief,help_type,rule_version,status,evaluated_at) values($1,$2,$1,1,'Who can advise?','advice','Personal 1.1','ready',now())`, [rid, A])
  await as(A, `insert into recommendations(id,owner_id,request_id,person_id,link_id,slot,quality) values($1,$2,$3,$4,$5,1,2)`, [rec, A, rid, conn, lg])
  await as(A, `insert into drafts(id,owner_id,recommendation_id,channel,body,template_version) values($1,$2,$3,'whatsapp','Hello, could you introduce me?','t1')`, [draft, A, rec])
  const m = await merge(A, keep, gone)
  expect(await one('select link_id from cue.recommendations where id = $1', [rec])).toEqual({ link_id: lk })
  expect((await one('select body from cue.drafts where id = $1', [draft]))?.body).toBe('Hello, could you introduce me?')
  await undo(A, m.merge)
  expect(await one('select link_id from cue.recommendations where id = $1', [rec])).toEqual({ link_id: lg }); expect(await ends(lg)).toEqual([conn, gone])
  expect((await own('select 1 from cue.drafts where id = $1', [draft])).length).toBe(1)
})
test('deleting a third person removes the route note about them that a merge had kept in its record', async () => {
  const keep = await person(A, 'E Keep'), gone = await person(A, 'E Gone'), third = await person(A, 'Xavier Third'), other = await person(A, 'Other Third')
  await link(A, keep, third); await link(A, gone, third); await link(A, keep, other); await link(A, gone, other)
  await own(`update cue.links set source_note = 'shared a flat in Yaba' where via_id = $1 and target_id = $2`, [gone, third])
  const m = await merge(A, keep, gone)
  const held = async () => JSON.stringify((await one('select record from cue.merges where id = $1', [m.merge])).record.removedLinks)
  expect(await held()).toContain('shared a flat in Yaba')
  await as(A, 'select cue.erase_record($1, $2::uuid)', ['person', third])
  expect(await held()).not.toContain('shared a flat in Yaba'); expect(await held()).not.toContain(third); expect(await held()).toContain(other)   // only theirs goes
  await undo(A, m.merge)                                                                           // and the undo still works
  expect(await exists(gone)).toBe(true)
})
test('the merge itself carries the other contact’s cards across and the undo itself sends them back; too many together is refused whole', async () => {
  const keep = await person(A, 'C Keep'), gone = await person(A, 'C Gone')
  await cards(A, keep, [{ organisation: 'Keep Two' }]); await cards(A, gone, [{ organisation: 'Gone Two' }, { organisation: 'Gone Three' }])
  const m = await merge(A, keep, gone)                                                             // no helper called before it
  expect(await cardsOf(keep)).toEqual(['Keep Two', 'Gone Two', 'Gone Three'])
  await undo(A, m.merge)                                                                           // nor after
  expect(await cardsOf(keep)).toEqual(['Keep Two']); expect(await cardsOf(gone)).toEqual(['Gone Two', 'Gone Three'])
  await cards(A, keep, [1, 2, 3, 4].map(n => ({ organisation: 'K' + n })))
  await expect(merge(A, keep, gone)).rejects.toThrow(/too many cards/)
  expect(await exists(gone)).toBe(true); expect((await cardsOf(gone)).length).toBe(2); expect((await own('select 1 from cue.merges where keep_id = $1', [keep])).length).toBe(0)
})
test('the service version still live when this migration lands (it moves the cards itself, before and after) gets the same answer', async () => {
  const keep = await person(A, 'W Keep'), gone = await person(A, 'W Gone')
  await cards(A, keep, [{ organisation: 'W Keep Two' }]); await cards(A, gone, [{ organisation: 'W Gone Two' }])
  await as(A, 'select cue.move_person_cards($1::uuid, $2::uuid)', [gone, keep])
  const m = await merge(A, keep, gone)
  expect(await cardsOf(keep)).toEqual(['W Keep Two', 'W Gone Two'])
  await undo(A, m.merge)
  expect((await as(A, 'select cue.return_person_cards($1::uuid, $2::uuid) as n', [keep, gone]))[0].n).toBe(0)
  expect(await cardsOf(keep)).toEqual(['W Keep Two']); expect(await cardsOf(gone)).toEqual(['W Gone Two'])
})
test('undoing both merges, oldest first, leaves the kept contact with only what was its own', async () => {
  const a = await person(A, 'Own A'), b = await person(A, 'Own B'), c = await person(A, 'Own C')
  await points(A, a, [P('+2348030000301', { main: true })]); await points(A, b, [P('+2348030000302', { main: true })]); await points(A, c, [P('+2348030000302', { main: true })])
  const m1 = await merge(A, a, b, {}, [P('+2348030000301', { main: true }), P('+2348030000302')])
  const m2 = await merge(A, a, c, {}, [P('+2348030000301', { main: true }), P('+2348030000302')])
  await undo(A, m1.merge); await undo(A, m2.merge)
  expect(await pts(a)).toEqual(['+2348030000301*']); expect(await pts(b)).toEqual(['+2348030000302*']); expect(await pts(c)).toEqual(['+2348030000302*'])
  // and a number the first merge brought, unticked at the second, is not handed to the kept contact by the second undo
  const d = await person(A, 'Own D'), e = await person(A, 'Own E'), f = await person(A, 'Own F')
  await points(A, d, [P('+2348030000311', { main: true })]); await points(A, e, [P('+2348030000312', { main: true })]); await points(A, f, [P('+2348030000313', { main: true })])
  const n1 = await merge(A, d, e, {}, [P('+2348030000311', { main: true }), P('+2348030000312')])
  const n2 = await merge(A, d, f, {}, [P('+2348030000311', { main: true }), P('+2348030000313')])
  await undo(A, n1.merge); await undo(A, n2.merge)
  expect(await pts(d)).toEqual(['+2348030000311*']); expect(await pts(e)).toEqual(['+2348030000312*']); expect(await pts(f)).toEqual(['+2348030000313*'])
})
test('a shortlist place that used the route between the two contacts keeps its drafted message too, and undo puts it back as it was', async () => {
  const keep = await person(A, 'Self Keep'), gone = await person(A, 'Self Gone'), rid = uuid(), rec = uuid(), draft = uuid()
  const l = await link(A, keep, gone)                                                             // Keep can introduce Gone: no route at all once they are one contact
  await as(A, `insert into requests(id,owner_id,family_id,revision,brief,help_type,rule_version,status,evaluated_at) values($1,$2,$1,1,'Who can advise?','advice','Personal 1.1','ready',now())`, [rid, A])
  await as(A, `insert into recommendations(id,owner_id,request_id,person_id,link_id,slot,quality) values($1,$2,$3,$4,$5,1,2)`, [rec, A, rid, gone, l])
  await as(A, `insert into drafts(id,owner_id,recommendation_id,channel,body,template_version) values($1,$2,$3,'whatsapp','Could you put me in touch?','t1')`, [draft, A, rec])
  const m = await merge(A, keep, gone)
  expect(await one('select person_id, link_id from cue.recommendations where id = $1', [rec])).toEqual({ person_id: keep, link_id: null })
  expect((await one('select body from cue.drafts where id = $1', [draft]))?.body).toBe('Could you put me in touch?')
  await undo(A, m.merge)
  expect(await one('select person_id, link_id from cue.recommendations where id = $1', [rec])).toEqual({ person_id: gone, link_id: l })
  expect((await own('select 1 from cue.drafts where id = $1', [draft])).length).toBe(1)
})
