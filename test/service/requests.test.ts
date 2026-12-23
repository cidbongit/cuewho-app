// Asking "Who should I call first?" through the service, on demo 1.1's practice network loaded into account A.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { kit, A, B } from './kit.ts'
import { seedPractice, bodyFor } from './seed.ts'

type Locked = { id: string; query: string; interpretation: string[]; help: string; people: string[]; decision: 'clarify' | 'gap' | 'supported' }
const locked: Locked[] = JSON.parse(readFileSync('docs/pack-1.1/Demo_regression.json', 'utf8')).lockedQuestions
let k: Awaited<ReturnType<typeof kit>>, seed: Awaited<ReturnType<typeof seedPractice>>, other: Awaited<ReturnType<typeof seedPractice>>
beforeAll(async () => { k = await kit(); seed = await seedPractice(k.owner, A); other = await seedPractice(k.owner, B) }, 60_000)
afterAll(() => k.close())
const MENTOR = 'I need a mentor for a first-time builder.'
const ask = (as: 'A' | 'B', q: string, extra: Record<string, unknown> = {}, key?: string) => k.call(as, 'POST', '/requests', { body: bodyFor(seed.core, q, extra), key })
const read = async (as: 'A' | 'B', id: string) => (await k.call(as, 'GET', '/requests/' + id)).json.data
const slots = (r: any) => r.cards.filter((c: any) => c.slot).sort((a: any, b: any) => a.slot - b.slot)

test.each(locked.filter(q => q.decision !== 'clarify'))('$id $decision through the service: $query', async q => {
  const made = await ask('A', q.query)
  expect(made.status).toBe(201)
  expect(made.json.data).toEqual({ id: expect.any(String), version: 1, familyId: expect.any(String), revision: 1, status: q.people.length ? 'ready' : 'empty' })
  const r = await read('A', made.json.data.id)
  expect(slots(r).map((c: any) => seed.nameOf(c.personId))).toEqual(q.people)
  expect(r.needs.map((n: any) => n.label)).toEqual(q.interpretation)
  expect(r).toMatchObject({ brief: q.query, ruleVersion: 'Personal 1.1', revision: 1, review: { useful: null, newValue: null } })
})
test.each(locked.filter(q => q.decision === 'clarify'))('$id needs clarifying, so nothing is stored: $query', async q => {
  const before = (await k.owner.query<{ n: number }>('select count(*)::int n from cue.requests'))[0].n
  const r = await ask('A', q.query)
  expect([r.status, r.json.error.code]).toEqual([422, 'E00'])
  expect((await k.owner.query<{ n: number }>('select count(*)::int n from cue.requests'))[0].n).toBe(before)
})

test('a shortlist records the evidence it used, with versions, and a card for every eligible person', async () => {
  const id = (await ask('A', MENTOR)).json.data.id, r = await read('A', id)
  const top = slots(r)[0]
  expect(top).toMatchObject({ slot: 1, quality: 2, rating: null, saved: false, prepared: false, drafts: {}, linkId: null })
  expect(top.basis.refs).toEqual([[seed.uuid('f1'), 1]])
  const cites = await k.owner.query<any>('select fact_id, fact_version::int v, scope from cue.citations where recommendation_id = $1', [top.id])
  expect(cites).toEqual([{ fact_id: seed.uuid('f1'), v: 1, scope: 'direct' }])
  expect(r.filters).toMatchObject({ omit: [], custom: false, unaided: [] })
})
test('the same question sent twice with one key is one shortlist', async () => {
  const key = crypto.randomUUID()
  const one = await ask('A', MENTOR, {}, key), two = await ask('A', MENTOR, {}, key)
  expect(two.status).toBe(201); expect(two.json.data).toEqual(one.json.data)
  expect((await k.owner.query<{ n: number }>('select count(*)::int n from cue.requests where id = $1', [one.json.data.id]))[0].n).toBe(1)
})
test('a revision joins its family and takes the next number', async () => {
  const first = (await ask('A', MENTOR)).json.data
  const second = (await ask('A', MENTOR, { familyId: first.familyId })).json.data
  expect(second).toMatchObject({ familyId: first.familyId, revision: 2 })
  const stranger = await ask('B', MENTOR, { familyId: first.familyId })
  expect([stranger.status, stranger.json.error.code]).toEqual([404, 'E14'])
})
test('a question can sit under one of the member’s own projects, if it is not archived', async () => {
  const she = seed.uuid('she')
  const id = (await ask('A', MENTOR, { projectId: she })).json.data.id
  expect((await read('A', id)).projectId).toBe(she)
  expect((await ask('B', MENTOR, { projectId: she })).status).toBe(404)
  await k.owner.query('update cue.projects set archived_at = now() where id = $1', [seed.uuid('shield')])
  expect((await ask('A', MENTOR, { projectId: seed.uuid('shield') })).status).toBe(422)
})
test('the unaided list is kept privately with the question and must be the member’s own people', async () => {
  const mine = [seed.uuid('p1'), seed.uuid('p9')]
  const id = (await ask('A', MENTOR, { unaided: mine })).json.data.id
  expect((await read('A', id)).filters.unaided).toEqual(mine)
  expect((await ask('A', MENTOR, { unaided: [other.uuid('p1')] })).status).toBe(404)
  expect((await ask('A', MENTOR, { unaided: Array.from({ length: 6 }, (_, i) => seed.uuid('p' + i)) })).status).toBe(422)
})
test('another member cannot read a shortlist, and their own question never returns this member’s people', async () => {
  const id = (await ask('A', MENTOR)).json.data.id
  const theirs = await k.call('B', 'GET', '/requests/' + id), missing = await k.call('B', 'GET', '/requests/00000000-0000-4000-8000-00000000dead')
  expect([theirs.status, theirs.json.error.code]).toEqual([404, 'E14']); expect(theirs.json.error).toEqual(missing.json.error)
  const bId = (await ask('B', MENTOR)).json.data.id, b = await read('B', bId)
  const aPeople = new Set((await k.owner.query<{ id: string }>('select id from cue.people where owner_id = $1', [A])).map(p => p.id))
  expect(b.cards.length).toBeGreaterThan(0)
  expect(b.cards.every((c: any) => !aPeople.has(c.personId))).toBe(true)
  const list = (await k.call('B', 'GET', '/requests')).json.data.items
  expect(list.map((r: any) => r.id)).toEqual([bId])
})
test('the submit rules of the demo are enforced by the service', async () => {
  const base = bodyFor(seed.core, MENTOR)
  const bad = async (change: Record<string, unknown>) => (await k.call('A', 'POST', '/requests', { body: { ...base, ...change } })).status
  expect(await bad({ needs: [] })).toBe(422)
  expect(await bad({ needs: [1, 2, 3, 4].map(i => ({ label: 'Need ' + i, required: ['mentoring'], optional: [] })) })).toBe(422)
  expect(await bad({ needs: [{ label: 'Mentoring', required: [], optional: [] }] })).toBe(422)
  expect(await bad({ needs: [{ label: 'Mentoring', required: ['help'], optional: [] }] })).toBe(422)
  expect(await bad({ needs: [{ label: 'Mentoring', required: ['mentoring'], optional: [] }, { label: 'mentoring', required: ['coaching'], optional: [] }] })).toBe(422)
  expect(await bad({ helpType: 'charity' })).toBe(422)
  expect(await bad({ filters: { ...base.filters, location: 'Only', cities: '' } })).toBe(422)
  expect(await bad({ needs: [{ label: 'Confirmed funding', required: ['confirmed funding'], optional: [] }] })).toBe(422) // funding needs its own search
  expect(await bad({ brief: 'Who can introduce me to a mentor?' })).toBe(422) // an introduction question must keep Introduction selected
  expect(await bad({ brief: 'x'.repeat(651) })).toBe(422)
  expect((await k.call('A', 'POST', '/requests', { body: { ...base, brief: 'Who can help? My NIN is 12345678901' } })).json.error.code).toBe('E11')
})
test('editing a piece of evidence a shortlist used marks it out of date, in the list too, and asking again is ready', async () => {
  const id = (await ask('A', MENTOR)).json.data.id
  expect((await read('A', id)).status).toBe('ready')
  await k.owner.query(`update cue.facts set body = body || ' (edited)' where id = $1`, [seed.uuid('f1')])
  const after = await read('A', id)
  expect(after.status).toBe('stale')
  expect((await k.call('A', 'GET', '/requests')).json.data.items.find((r: any) => r.id === id).status).toBe('stale')
  const fresh = (await ask('A', MENTOR)).json.data
  expect(fresh.status).toBe('ready') // asking again uses the evidence as it now stands
})
test('the log holds no question text', async () => {
  expect(JSON.stringify(k.logs)).not.toMatch(/mentor|builder|zobo/i)
  expect(k.logs.some(l => l.route === 'requests.create' && l.status === 201)).toBe(true)
})
