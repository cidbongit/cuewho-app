// Release 1C: a member's own copy of everything. A ticket is asked for with a recent sign-in, redeemed once within
// two minutes, and nothing is stored: the copy exists only in the answer.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'
import { seedPractice, bodyFor } from './seed.ts'

let k: any, a: any, b: any, rid = ''
const count = async (table: string, acc = A) => (await k.owner.query(`select count(*)::int n from cue.${table} where owner_id = $1`, [acc]))[0].n as number
const ticket = async (as = 'A') => { const r = await k.call(as, 'POST', '/export'); return r.status === 201 ? r.json.data.ticket as string : r }
const redeem = (as: string, t: string) => k.call(as, 'GET', '/export/' + t)

beforeAll(async () => {
  k = await kit(); a = await seedPractice(k.owner, A); b = await seedPractice(k.owner, B)
  const chidi = a.uuid(a.demo.people.find((x: any) => x.name === 'Chidi Okeke').id)
  await k.call('A', 'POST', '/capture', { body: { sourceKind: 'typed', personId: chidi, fact: { body: 'A-ONLY private note: prefers calls after four' } } })
  rid = (await k.call('A', 'POST', '/requests', { body: bodyFor(a.core, 'Who can advise on mentoring, EV charging and safeguarding?') })).json.data.id
  const r = (await k.call('A', 'GET', '/requests/' + rid)).json.data
  await k.call('A', 'PATCH', '/requests/' + rid, { version: r.version, body: { drafts: { [r.cards.find((c: any) => c.slot === 1).personId]: { whatsapp: { body: 'A-ONLY draft: could we talk on Friday?' } } }, review: { useful: true } } })
  const chidiB = b.uuid(b.demo.people.find((x: any) => x.name === 'Chidi Okeke').id)
  await k.call('B', 'POST', '/capture', { body: { sourceKind: 'typed', personId: chidiB, fact: { body: 'B-ONLY private note' } } })
  await k.call('B', 'POST', '/projects', { body: { title: 'B-ONLY project' } })
}, 60_000)
afterAll(() => k.close())

test('the copy holds everything the member has saved, in the shapes the screens already read', async () => {
  const t = await ticket(); expect(t).toMatch(/^[0-9a-f-]{36}$/)
  const r = await redeem('A', t as string); expect(r.status).toBe(200)
  const d = r.json.data
  expect(Object.keys(d).sort()).toEqual(['account', 'details', 'exportedAt', 'followUps', 'format', 'history', 'merges', 'myCards', 'people', 'photos', 'projects', 'questions', 'readme', 'routes'])
  expect([d.format, d.exportedAt, d.account.displayName]).toEqual(['cuewho-export-1', k.now().toISOString(), 'Founder A'])
  expect(Object.keys(d.account).sort()).toEqual(['cardColour', 'displayName', 'noticeAcceptedAt', 'noticeVersion', 'photos', 'reminders', 'timezone'])   // repair 5: the colour, the photos switch and the notice accepted are held, so they are here
  for (const [key, table] of [['people', 'people'], ['details', 'facts'], ['routes', 'links'], ['followUps', 'tasks'], ['history', 'events'], ['projects', 'projects'], ['questions', 'requests']])
    expect([key, d[key].length]).toEqual([key, await count(table)])
  expect(d.details.some((f: any) => f.kind === 'note' && f.body.startsWith('A-ONLY private note'))).toBe(true)
  const q = d.questions.find((x: any) => x.id === rid)
  expect(q.cards.filter((c: any) => c.slot).length).toBe(3); expect(JSON.stringify(q)).toContain('A-ONLY draft'); expect(q.review.useful).toBe(true); expect(q.needs.length).toBe(3)
  expect(d.people[0]).toHaveProperty('displayName'); expect(d.followUps[0]).toHaveProperty('summary'); expect(d.readme).toMatch(/CueWho/)
})

test('nothing of another member is in it, and the copy is never stored', async () => {
  const r = await redeem('A', await ticket() as string), text = JSON.stringify(r.json)
  expect(text).not.toContain('B-ONLY'); expect(text).not.toContain(B)
  for (const row of await k.owner.query('select id from cue.people where owner_id = $1', [B])) expect(text).not.toContain(row.id)
  const kept = await k.owner.query(`select result from cue.operations where owner_id = $1 and command = 'export.create'`, [A])
  for (const row of kept) expect(Object.keys(row.result.data).sort()).toEqual(['expiresAt', 'ticket'])
  expect(JSON.stringify(await k.owner.query('select result from cue.operations'))).not.toContain('A-ONLY')
})

test('a ticket works once, for its owner, for two minutes', async () => {
  const start = k.now()
  const t1 = await ticket() as string
  expect((await redeem('B', t1)).status).toBe(404)                        // another member
  expect((await redeem('A', t1)).status).toBe(200); const again = await redeem('A', t1)
  expect([again.status, again.json.error.code, JSON.stringify(again.json).includes('Chidi')]).toEqual([404, 'E14', false]) // used
  k.setNow(new Date(start.getTime() + 61 * 60_000)) // a new hour, so the hourly limit is not what refuses below
  const t2 = await ticket() as string
  k.setNow(new Date(k.now().getTime() + 121_000)); expect((await redeem('A', t2)).status).toBe(404) // too late
  expect((await redeem('A', '00000000-0000-4000-8000-00000000dead')).status).toBe(404); expect((await redeem('A', 'nonsense')).status).toBe(404)
  expect((await k.call(null, 'GET', '/export/' + t2)).status).toBe(401); expect((await k.call(null, 'POST', '/export')).status).toBe(401)
  k.setNow(start)
})

test('a ticket needs a recent sign-in, and no more than three are given in an hour', async () => {
  k.setNow(new Date(k.now().getTime() + 3 * 3_600_000))
  const old = await k.call('tok-A-old', 'POST', '/export'); expect([old.status, old.json.error.code]).toEqual([401, 'E13'])
  for (let i = 0; i < 3; i++) expect(typeof await ticket()).toBe('string')
  const fourth = await k.call('A', 'POST', '/export')
  expect([fourth.status, fourth.json.error.code, fourth.headers.get('retry-after')]).toEqual([429, 'E17', '60'])
  expect(typeof await ticket('B')).toBe('string') // the limit is each member's own
  k.setNow(new Date(k.now().getTime() + 61 * 60_000)); expect(typeof await ticket()).toBe('string')
})

// Acceptance case A12: a download asked for before a deletion must not carry what was deleted.
test('a ticket issued before a deletion gives the records as they are when it is used: the deleted person, their notes and the draft written to them are not in it', async () => {
  k.setNow(new Date(k.now().getTime() + 2 * 3_600_000)) // clear of the hourly limit used by the tests above
  const r0 = (await k.call('A', 'GET', '/requests/' + rid)).json.data, first = r0.cards.find((c: any) => c.slot === 1).personId
  const t = await ticket(); expect(t).toMatch(/^[0-9a-f-]{36}$/)
  expect((await k.call('A', 'POST', '/erase', { body: { kind: 'person', id: first } })).status).toBe(200)
  const d = (await redeem('A', t as string)).json.data, text = JSON.stringify(d)
  expect(d.people.some((p: any) => p.id === first)).toBe(false); expect(d.details.some((f: any) => f.personId === first)).toBe(false)
  expect(text).not.toContain(first); expect(text).not.toContain('A-ONLY draft') // the draft addressed to them went with their card
  expect(d.questions.find((q: any) => q.id === rid).status).toBe('stale')
})

// From the 1C review: "everything" has to include what the screens no longer show.
test('a draft on a shortlist that has gone out of date is still in the copy, with the shortlist marked out of date', async () => {
  k.setNow(new Date(k.now().getTime() + 2 * 3_600_000))
  const id = (await k.call('A', 'POST', '/requests', { body: bodyFor(a.core, 'I need a mentor for a first-time builder.') })).json.data.id
  const made = (await k.call('A', 'GET', '/requests/' + id)).json.data, card = made.cards.find((c: any) => c.slot === 1)
  expect((await k.call('A', 'PATCH', '/requests/' + id, { version: made.version, body: { drafts: { [card.personId]: { email: { subject: 'KEPT subject', body: 'KEPT draft body' } } } } })).status).toBe(200)
  await k.owner.query(`update cue.facts set body = body || ' (edited)', version = version + 1 where id = $1`, [card.basis.refs[0][0]])
  const onScreen = (await k.call('A', 'GET', '/requests/' + id)).json.data
  expect(onScreen.status).toBe('stale'); expect(JSON.stringify(onScreen)).not.toContain('KEPT draft body') // the screens hide it
  const d = (await redeem('A', await ticket() as string)).json.data, q = d.questions.find((x: any) => x.id === id)
  expect(q.status).toBe('stale')
  expect(q.cards.find((c: any) => c.personId === card.personId).drafts).toEqual({ email: { subject: 'KEPT subject', body: 'KEPT draft body' } })
  expect(d.readme).toContain('out of date')
})
