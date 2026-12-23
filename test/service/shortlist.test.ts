// Changing a stored shortlist: order, replace, dismiss, save, rate, drafts and the two review answers.
import { test, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { kit, A } from './kit.ts'
import { seedPractice, bodyFor } from './seed.ts'

let k: Awaited<ReturnType<typeof kit>>, seed: Awaited<ReturnType<typeof seedPractice>>
beforeAll(async () => { k = await kit(); seed = await seedPractice(k.owner, A) }, 60_000)
afterAll(() => k.close())
// Three needs, three calls and one more eligible person on the practice network.
const BRIEF = 'Who can advise on mentoring, EV charging and safeguarding?'
let rid = '', version = 1, people: string[] = [], spare = ''
const read = async (as: 'A' | 'B' = 'A') => (await k.call(as, 'GET', '/requests/' + rid)).json.data
const slots = (r: any) => r.cards.filter((c: any) => c.slot).sort((a: any, b: any) => a.slot - b.slot).map((c: any) => c.personId)
const patch = async (body: unknown, v = version) => { const r = await k.call('A', 'PATCH', '/requests/' + rid, { body, version: v }); if (r.status === 200) version = r.json.data.version; return r }
beforeEach(async () => {
  rid = (await k.call('A', 'POST', '/requests', { body: bodyFor(seed.core, BRIEF) })).json.data.id; version = 1
  const r = await read(); people = slots(r); spare = r.cards.find((c: any) => !c.slot)?.personId ?? ''
})

test('the practice brief gives three calls and at least one other eligible person', () => {
  expect(people.map(seed.nameOf)).toEqual(['Hadiza Lawal', 'Chidi Okeke', 'Tunde Afolayan']); expect(seed.nameOf(spare)).toBe('Ifeoma Eze')
})
test('three calls can be put in a new order in one request', async () => {
  const next = [people[2], people[0], people[1]]
  const r = await patch({ order: next, custom: true })
  expect(r.status).toBe(200); expect(r.json.data).toEqual({ id: rid, version: 2, status: 'ready' })
  const after = await read(); expect(slots(after)).toEqual(next); expect(after.filters.custom).toBe(true)
})
test('one call can be replaced by another eligible person', async () => {
  expect((await patch({ order: [people[0], spare, people[2]] })).status).toBe(200)
  expect(slots(await read())).toEqual([people[0], spare, people[2]])
})
test('a dismissed call leaves the order and is remembered; the earlier order can be sent back to undo it', async () => {
  expect((await patch({ order: [people[0], people[2]], omit: [people[1]] })).status).toBe(200)
  let r = await read(); expect(slots(r)).toEqual([people[0], people[2]]); expect(r.filters.omit).toEqual([people[1]])
  expect((await patch({ order: people, omit: [] })).status).toBe(200)
  r = await read(); expect(slots(r)).toEqual(people); expect(r.filters.omit).toEqual([])
})
test('dismissing every call leaves an empty shortlist', async () => {
  expect((await patch({ order: [], omit: people })).json.data.status).toBe('empty')
  expect(slots(await read())).toEqual([])
})
test('an order must be made of this shortlist’s own people, each once, at most three, none dismissed', async () => {
  const stranger = seed.uuid('buyer')
  const want: [string[], number, string][] = [[[people[0], people[0]], 422, 'E00'], [[...people, spare], 422, 'E00'], [[stranger], 404, 'E14'], [['nonsense'], 404, 'E14']] // an id that is not an id is answered as one that is not there
  for (const [order, status, code] of want) { const r = await patch({ order }); expect([JSON.stringify(order), r.status, r.json.error.code]).toEqual([JSON.stringify(order), status, code]) }
  expect((await patch({ order: people, omit: [people[0]] })).status).toBe(422)
  expect(slots(await read())).toEqual(people) // nothing changed
})
test('a call can be saved, marked prepared and rated, and all three can be taken back', async () => {
  const p = people[0]
  expect((await patch({ saved: { [p]: true }, prepared: { [p]: true }, ratings: { [p]: 'relevant', [people[1]]: 'uncertain' } })).status).toBe(200)
  let cards = (await read()).cards
  expect(cards.find((c: any) => c.personId === p)).toMatchObject({ saved: true, prepared: true, rating: 'relevant' })
  expect(cards.find((c: any) => c.personId === people[1]).rating).toBe('uncertain')
  expect((await patch({ saved: { [p]: false }, prepared: { [p]: false }, ratings: { [p]: null } })).status).toBe(200)
  cards = (await read()).cards
  expect(cards.find((c: any) => c.personId === p)).toMatchObject({ saved: false, prepared: false, rating: null })
  expect((await patch({ ratings: { [p]: 'brilliant' } })).status).toBe(422)
})
test('a draft is kept per person and channel, checked, and can be cleared', async () => {
  const p = people[1]
  expect((await patch({ drafts: { [p]: { whatsapp: { body: 'Hi Tunde,\n\nCould we talk on Friday?' }, email: { subject: 'A quick question', body: 'Hi Tunde' } } } })).status).toBe(200)
  let card = (await read()).cards.find((c: any) => c.personId === p)
  expect(card.drafts).toEqual({ whatsapp: { subject: '', body: 'Hi Tunde,\n\nCould we talk on Friday?' }, email: { subject: 'A quick question', body: 'Hi Tunde' } })
  expect((await patch({ drafts: { [p]: { whatsapp: { body: 'Hello again' }, email: null } } })).status).toBe(200)
  card = (await read()).cards.find((c: any) => c.personId === p)
  expect(card.drafts).toEqual({ whatsapp: { subject: '', body: 'Hello again' } })
  expect((await patch({ drafts: { [p]: { email: { body: 'No subject' } } } })).status).toBe(422)
  expect((await patch({ drafts: { [p]: { whatsapp: { body: 'Call me on +234 801 234 5678' } } } })).json.error.code).toBe('E11')
  expect((await patch({ drafts: { [p]: { sms: { body: 'x' } } } })).status).toBe(422)
})
test('the two review answers are kept, can change, and can be left unknown', async () => {
  expect((await patch({ review: { useful: true } })).status).toBe(200)
  expect((await read()).review).toEqual({ useful: true, newValue: null })
  expect((await patch({ review: { newValue: false } })).status).toBe(200)
  expect((await read()).review).toEqual({ useful: true, newValue: false })
  expect((await patch({ review: { useful: null } })).status).toBe(200)
  expect((await read()).review).toEqual({ useful: null, newValue: false })
  expect((await patch({ review: { useful: 'yes' } })).status).toBe(422)
})
test('the order rule, priority and preferred city can change with the order', async () => {
  expect((await patch({ rankMode: 'close', priority: 1, cities: 'Lagos', order: people })).status).toBe(200)
  expect(await read()).toMatchObject({ rankMode: 'close', priority: 1, filters: { cities: 'Lagos' } })
  expect((await patch({ rankMode: 'alphabetical' })).status).toBe(422)
  expect((await patch({ priority: 3 })).status).toBe(422)
})
test('a change needs the current version, and an old one is told the record changed', async () => {
  expect((await k.call('A', 'PATCH', '/requests/' + rid, { body: { custom: true } })).status).toBe(428)
  expect((await patch({ custom: true })).status).toBe(200)
  const old = await patch({ custom: false }, 1)
  expect([old.status, old.json.error.code]).toEqual([412, 'E15'])
  expect((await patch({})).status).toBe(422)
})
test('another member cannot change it or learn that it exists', async () => {
  const theirs = await k.call('B', 'PATCH', '/requests/' + rid, { body: { custom: true }, version: 1 })
  const missing = await k.call('B', 'PATCH', '/requests/00000000-0000-4000-8000-00000000dead', { body: { custom: true }, version: 1 })
  expect([theirs.status, theirs.json.error.code]).toEqual([404, 'E14']); expect(theirs.json.error).toEqual(missing.json.error)
})
test('an out-of-date shortlist takes the review answers, lets a bookmark be removed (review-1b.test.ts), and nothing else', async () => {
  expect((await patch({ drafts: { [people[1]]: { whatsapp: { body: 'Hello' } } } })).status).toBe(200)
  const fact = (await read()).cards.find((c: any) => c.personId === people[1]).basis.refs[0][0]
  await k.owner.query(`update cue.facts set body = body || ' (changed)' where id = $1`, [fact])
  const stale = await read(); expect(stale.status).toBe('stale'); expect(stale.cards.every((c: any) => !Object.keys(c.drafts).length)).toBe(true)
  const refused = await patch({ order: [people[0]] })
  expect([refused.status, refused.json.error.code]).toEqual([409, 'E15']); expect(refused.json.error.message).toMatch(/evidence has changed/i) // its own answer since the review of 1B
  expect((await patch({ saved: { [people[0]]: true } })).status).toBe(409)
  const reviewed = await patch({ review: { useful: false } })
  expect(reviewed.status).toBe(200); expect(reviewed.json.data.status).toBe('stale')
  await k.owner.query(`update cue.facts set body = replace(body, ' (changed)', '') where id = $1`, [fact]) // leave the evidence text as it was; its version stays changed
})
test('a retried change is applied once', async () => {
  const key = crypto.randomUUID(), body = { order: [people[1], people[0], people[2]] }
  const one = await k.call('A', 'PATCH', '/requests/' + rid, { body, version: 1, key }), two = await k.call('A', 'PATCH', '/requests/' + rid, { body, version: 1, key })
  expect(one.status).toBe(200); expect(two.json.data).toEqual(one.json.data)
  expect((await read()).version).toBe(2)
})
