import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit } from './kit.ts'
let k: Awaited<ReturnType<typeof kit>>, ada = '', archived = '', theirs = ''
const RANDOM = '11111111-1111-4111-8111-111111111111'
const person = async (as: 'A' | 'B', displayName: string) => (await k.call(as, 'POST', '/people', { body: { displayName, noticeRef: 'Met in person' } })).json.data.id
beforeAll(async () => {
  k = await kit(); ada = await person('A', 'Ada Obi'); archived = await person('A', 'Old Contact'); theirs = await person('B', 'Bisi Kola')
  await k.call('A', 'PATCH', '/people/' + archived, { version: 1, body: { state: 'archived' } })
})
afterAll(() => k.close())
const rows = async () => (await k.owner.query<any>(`select (select count(*)::int from cue.people) people, (select count(*)::int from cue.tasks) tasks,
  (select count(*)::int from cue.facts) facts, (select count(*)::int from cue.events) events`))[0]
const promise = { direction: 'mine', action: 'promise', summary: 'Send bottled zobo samples', dueOn: '2026-12-25' }
const cap = (body: object, as: 'A' | 'B' = 'A') => k.call(as, 'POST', '/capture', { body: { sourceKind: 'typed', ...body } })
const refused = async (body: object, want: string) => {
  const before = await rows(), r = await cap(body)
  expect(r.status + ' ' + r.json.error?.code).toBe(want); expect(await rows()).toEqual(before)
  return r
}

test('a new person and a promise are saved together', async () => {
  const before = await rows()
  const r = await cap({ person: { displayName: 'Kemi Ade', noticeRef: 'Met in person' }, task: promise })
  expect(r.status).toBe(201); expect(r.json.data.person.version).toBe(1)
  expect(r.json.data.task).toMatchObject({ version: 1, status: 'open', direction: 'mine', dueOn: '2026-12-25', personId: r.json.data.person.id })
  expect(JSON.stringify(r.json.data)).not.toContain('zobo'); expect(JSON.stringify(r.json.data)).not.toContain('Kemi')
  expect(await rows()).toEqual({ ...before, people: before.people + 1, tasks: before.tasks + 1 })
})
test('a note for an existing person is saved private', async () => {
  const r = await cap({ personId: ada, fact: { body: 'Prefers WhatsApp voice notes', tags: ['contact'] } })
  expect(r.status).toBe(201); expect(r.json.data.person).toBeUndefined()
  expect(await k.owner.query<any>('select kind, searchable, provenance, source_kind from cue.facts where id = $1::uuid', [r.json.data.fact.id]))
    .toEqual([{ kind: 'note', searchable: false, provenance: 'entered', source_kind: 'typed' }])
})
test('a pasted message keeps its source', async () => {
  const r = await k.call('A', 'POST', '/capture', { body: { sourceKind: 'pasted', personId: ada, fact: { body: 'Thanks for today. Send me the rate card when you can.' }, task: { direction: 'mine', action: 'promise', summary: 'Send the rate card' } } })
  expect((await k.owner.query<any>('select source_kind from cue.facts where id = $1::uuid', [r.json.data.fact.id]))[0].source_kind).toBe('pasted')
  expect(r.json.data.task.dueOn).toBeNull()
})
test('an interaction is tied to the promise saved with it', async () => {
  const r = await cap({ personId: ada, event: { kind: 'met', happenedAt: '2026-12-23T09:00:00+01:00', summary: 'Coffee at the hub' }, task: { direction: 'theirs', action: 'promise', summary: 'Share the tender list' } })
  expect(r.json.data.event.kind).toBe('met')
  expect((await k.owner.query<any>('select task_id from cue.events where id = $1::uuid', [r.json.data.event.id]))[0].task_id).toBe(r.json.data.task.id)
})
test('a bad field anywhere saves nothing at all', async () => {
  await refused({ person: { displayName: 'Brand New', noticeRef: 'Met in person' }, task: { ...promise, summary: 'x'.repeat(501) } }, '422 E00')
  await refused({ person: { displayName: 'Brand New', noticeRef: 'Met in person' }, task: { ...promise, action: 'gossip' } }, '422 E00')
  await refused({ personId: ada, task: promise, event: { kind: 'spoke', happenedAt: '2026-12-25T09:00:00+01:00' } }, '422 E00')
  await refused({ personId: ada, task: promise, event: { kind: 'snoozed', happenedAt: '2026-12-22T09:00:00+01:00' } }, '422 E00')
  await refused({ personId: ada, task: { ...promise, dueOn: 'Friday' } }, '422 E00')
})
test('a new person with a name already in the network is not merged or saved', async () => {
  const r = await refused({ person: { displayName: 'ADA OBI', noticeRef: 'Met in person' }, task: promise }, '422 E04')
  expect(r.json.error.matches[0].id).toBe(ada)
})
test('keeping both saves the second person and the promise', async () => {
  const r = await cap({ person: { displayName: 'Ada Obi', noticeRef: 'Different Ada', keepSeparate: true }, task: promise })
  expect(r.status).toBe(201); expect(r.json.data.person.id).not.toBe(ada)
})
test('a sensitive detail inside an ordinary pasted message is refused by the service itself', async () => {
  await refused({ sourceKind: 'pasted', personId: ada, fact: { body: 'Great meeting you at the summit. By the way he is a member of the APC, so mind the timing. Send the deck on Friday.' }, task: promise }, '422 E11')
  await refused({ personId: ada, task: { ...promise, summary: 'Send her the card number 4111111111111111' } }, '422 E11')
  await refused({ sourceKind: 'pasted', personId: ada, fact: { body: 'Thanks for today.\nBy the way he is a member of\nthe APC.\nSend the deck.' } }, '422 E11')
})
test('a capture must name one person and at least one thing to save', async () => {
  await refused({ personId: ada, person: { displayName: 'Two Ways', noticeRef: 'Met' }, task: promise }, '422 E00')
  await refused({ task: promise }, '422 E00')
  await refused({ personId: ada }, '422 E00')
  await refused({ sourceKind: 'dictated', personId: ada, task: promise }, '422 E00')
})
test('project and request links are not accepted yet', async () => {
  await refused({ personId: ada, task: promise, projectId: RANDOM }, '422 E00')
  await refused({ personId: ada, task: promise, requestId: RANDOM }, '422 E00')
})
test('another account’s person looks like a missing person', async () => {
  const a = await refused({ personId: theirs, task: promise }, '404 E14')
  const b = await refused({ personId: RANDOM, task: promise }, '404 E14')
  expect(a.json.error).toEqual(b.json.error)
})
test('an archived person takes no new captures', async () => { await refused({ personId: archived, task: promise }, '422 E07') })
