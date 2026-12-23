import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit } from './kit.ts'
let k: Awaited<ReturnType<typeof kit>>, ada = '', blocked = '', theirs = '', fact = '', note = ''
const RANDOM = '11111111-1111-4111-8111-111111111111'
const person = async (as: 'A' | 'B', displayName: string) => (await k.call(as, 'POST', '/people', { body: { displayName, noticeRef: 'Met in person' } })).json.data.id
beforeAll(async () => {
  k = await kit(); ada = await person('A', 'Ada Obi'); blocked = await person('A', 'Blocked Person'); theirs = await person('B', 'Bisi Kola')
  await k.call('A', 'PATCH', '/people/' + blocked, { version: 1, body: { state: 'blocked' } })
})
afterAll(() => k.close())
const row = async (id: string) => (await k.owner.query<any>('select * from cue.facts where id = $1::uuid', [id]))[0]

test('new evidence is private and marked as entered', async () => {
  const r = await k.call('A', 'POST', '/facts', { body: { personId: ada, kind: 'experience', body: 'Ran a 12-seat EV shuttle pilot in Abuja', sourceKind: 'Conversation', observedOn: '2026-12-20', tags: ['EV Charging', 'ev charging'] } })
  expect(r.status).toBe(201); expect(r.json.data).toMatchObject({ version: 1, searchable: false }); expect(r.json.data.body).toBeUndefined()
  fact = r.json.data.id
  expect(await row(fact)).toMatchObject({ searchable: false, provenance: 'entered', confirmed_at: null, tags: ['ev charging'] })
})
test('approving evidence for matching marks it confirmed', async () => {
  const r = await k.call('A', 'PATCH', '/facts/' + fact, { version: 1, body: { searchable: true } })
  expect(r.json.data).toMatchObject({ version: 2, searchable: true, disputed: false })
  const f = await row(fact); expect(f.provenance).toBe('confirmed'); expect(f.confirmed_at).not.toBeNull()
})
test('rewording approved evidence takes it out of matching until approved again', async () => {
  const r = await k.call('A', 'PATCH', '/facts/' + fact, { version: 2, body: { body: 'Ran a 20-seat EV shuttle pilot in Abuja' } })
  expect(r.json.data).toMatchObject({ version: 3, searchable: false })
  expect((await row(fact)).provenance).toBe('entered')
  await k.call('A', 'PATCH', '/facts/' + fact, { version: 3, body: { searchable: true } })
})
test('disputing evidence takes it out of matching in the same step', async () => {
  const r = await k.call('A', 'PATCH', '/facts/' + fact, { version: 4, body: { disputed: true } })
  expect(r.json.data).toMatchObject({ version: 5, searchable: false, disputed: true })
  const again = await k.call('A', 'PATCH', '/facts/' + fact, { version: 5, body: { searchable: true } })
  expect(again.status).toBe(422); expect(again.json.error.code).toBe('E00')
})
test('a private note is never used for matching', async () => {
  note = (await k.call('A', 'POST', '/facts', { body: { personId: ada, kind: 'note', body: 'Prefers calls after 4pm', sourceKind: 'Conversation' } })).json.data.id
  const r = await k.call('A', 'PATCH', '/facts/' + note, { version: 1, body: { searchable: true } })
  expect(r.status).toBe(422); expect(r.json.error.message).toBe('Private notes are not used for matching.')
  expect((await row(note)).searchable).toBe(false)
})
test('evidence cannot be dated after today in Lagos', async () => {
  const r = await k.call('A', 'POST', '/facts', { body: { personId: ada, kind: 'skill', body: 'Grant writing', sourceKind: 'Conversation', observedOn: '2026-12-24' } })
  expect(r.status).toBe(422); expect(r.json.error.code).toBe('E00')
})
test('a sensitive detail is refused and nothing is written', async () => {
  const before = (await k.owner.query('select 1 from cue.facts')).length
  const r = await k.call('A', 'POST', '/facts', { body: { personId: ada, kind: 'note', body: 'Lovely chat. She told me she was diagnosed last month, and wants the deck.', sourceKind: 'Conversation' } })
  expect(r.status).toBe(422); expect(r.json.error.code).toBe('E11')
  expect((await k.owner.query('select 1 from cue.facts')).length).toBe(before)
})
test('a blocked person takes no new evidence', async () => {
  const r = await k.call('A', 'POST', '/facts', { body: { personId: blocked, kind: 'skill', body: 'Welding', sourceKind: 'Conversation' } })
  expect(r.status).toBe(422); expect(r.json.error.code).toBe('E07')
})
test('evidence on another account’s person looks like a missing person', async () => {
  const body = { kind: 'skill', body: 'Welding', sourceKind: 'Conversation' }
  const a = await k.call('A', 'POST', '/facts', { body: { ...body, personId: theirs } })
  const b = await k.call('A', 'POST', '/facts', { body: { ...body, personId: RANDOM } })
  expect(a.status).toBe(404); expect(a.json.error).toEqual(b.json.error)
  const e = await k.call('B', 'PATCH', '/facts/' + fact, { version: 5, body: { disputed: false } })
  expect(e.status).toBe(404)
})
test('topics and wording change in one step, with one version bump', async () => {
  const r = await k.call('A', 'PATCH', '/facts/' + note, { version: 1, body: { tags: ['Timing', 'calls'], body: 'Prefers calls after 5pm' } })
  expect(r.json.data).toMatchObject({ id: note, version: 2, searchable: false })
  const f = (await k.call('A', 'GET', '/people/' + ada)).json.data.facts.find((x: any) => x.id === note)
  expect(f).toMatchObject({ tags: ['timing', 'calls'], body: 'Prefers calls after 5pm', version: 2 })
  expect((await k.call('A', 'PATCH', '/facts/' + note, { version: 2, body: {} })).status).toBe(422)
})
test('the source and its reference can be corrected', async () => {
  const r = await k.call('A', 'PATCH', '/facts/' + note, { version: 2, body: { sourceKind: 'Email', sourceRef: 'https://example.test/thread/1' } })
  expect(r.json.data).toMatchObject({ id: note, version: 3 })
  const f = (await k.call('A', 'GET', '/people/' + ada)).json.data.facts.find((x: any) => x.id === note)
  expect(f).toMatchObject({ sourceKind: 'Email', sourceRef: 'https://example.test/thread/1' })
  expect((await k.call('A', 'PATCH', '/facts/' + note, { version: 3, body: { sourceKind: '' } })).status).toBe(422)
})
test('the list shows only the caller’s evidence', async () => {
  expect((await k.call('A', 'GET', '/facts')).json.data.items.map((f: any) => f.id).sort()).toEqual([fact, note].sort())
  expect((await k.call('B', 'GET', '/facts')).json.data).toEqual({ items: [], next: null })
  expect((await k.call('A', 'GET', '/people/' + ada)).json.data.facts.length).toBe(2)
})
