import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit } from './kit.ts'
let k: Awaited<ReturnType<typeof kit>>, ada = ''
beforeAll(async () => { k = await kit() })
afterAll(() => k.close())
const RANDOM = '11111111-1111-4111-8111-111111111111'

test('adding a person answers with an id and version, and no text', async () => {
  const r = await k.call('A', 'POST', '/people', { body: { displayName: ' Ada Obi ', noticeRef: 'Met in person', city: 'Abuja', tie: 1 } })
  expect(r.status).toBe(201); expect(Object.keys(r.json.data).sort()).toEqual(['id', 'version']); expect(r.json.data.version).toBe(1)
  ada = r.json.data.id
})
test('the person reads back as saved, owned by nobody visible', async () => {
  const r = await k.call('A', 'GET', '/people/' + ada)
  expect(r.json.data.person).toMatchObject({ id: ada, version: 1, displayName: 'Ada Obi', noticeRef: 'Met in person', city: 'Abuja', tie: 1, state: 'active', organisation: '', roleTitle: '' })
  expect(r.json.data.person.ownerId).toBeUndefined(); expect(r.json.data.person.owner_id).toBeUndefined()
  expect(r.json.data).toMatchObject({ facts: [], links: [], tasks: [], events: [] })
})
test('a client cannot choose the id or the owner', async () => {
  const r = await k.call('A', 'POST', '/people', { body: { displayName: 'Bola Ige', noticeRef: 'Colleague', id: RANDOM, ownerId: RANDOM, owner_id: RANDOM } })
  expect(r.status).toBe(201); expect(r.json.data.id).not.toBe(RANDOM)
  expect(await k.owner.query('select 1 from cue.people where owner_id = $1::uuid or id = $1::uuid', [RANDOM])).toEqual([])
})
test('a same-name person is not merged silently', async () => {
  const r = await k.call('A', 'POST', '/people', { body: { displayName: 'ada  obi', noticeRef: 'Met in person' } })
  expect(r.status).toBe(422); expect(r.json.error.code).toBe('E04')
  expect(r.json.error.matches).toEqual([{ id: ada, displayName: 'Ada Obi', organisation: '', city: 'Abuja', state: 'active' }])
  expect((await k.owner.query(`select 1 from cue.people where lower(display_name) like 'ada%'`)).length).toBe(1)
})
test('keeping both saves a separate record', async () => {
  const r = await k.call('A', 'POST', '/people', { body: { displayName: 'Ada Obi', noticeRef: 'Met in person', keepSeparate: true } })
  expect(r.status).toBe(201); expect(r.json.data.id).not.toBe(ada)
})
test('an edit needs the current version', async () => {
  const one = await k.call('A', 'PATCH', '/people/' + ada, { version: 1, body: { roleTitle: 'Producer' } })
  expect(one.json.data).toEqual({ id: ada, version: 2 })
  const stale = await k.call('A', 'PATCH', '/people/' + ada, { version: 1, body: { roleTitle: 'Director' } })
  expect(stale.status).toBe(412); expect(stale.json.error.code).toBe('E15')
  expect((await k.call('A', 'GET', '/people/' + ada)).json.data.person.roleTitle).toBe('Producer')
})
test('a person can be blocked', async () => {
  await k.call('A', 'PATCH', '/people/' + ada, { version: 2, body: { state: 'blocked' } })
  expect((await k.call('A', 'GET', '/people/' + ada)).json.data.person).toMatchObject({ state: 'blocked', version: 3, city: 'Abuja' })
})
test('a phone number with its country code is accepted', async () => {
  const r = await k.call('A', 'POST', '/people', { body: { displayName: 'Phone Holder', noticeRef: 'Met', phoneE164: '+2348030000000', email: 'Holder@Example.test' } })
  expect(r.status).toBe(201)
  expect((await k.call('A', 'GET', '/people/' + r.json.data.id)).json.data.person).toMatchObject({ phoneE164: '+2348030000000', email: 'holder@example.test' })
})
test('bad fields are refused', async () => {
  const bad = async (body: object) => (await k.call('A', 'POST', '/people', { body })).json.error?.code
  expect(await bad({ displayName: 'x'.repeat(121), noticeRef: 'Met' })).toBe('E00')
  expect(await bad({ displayName: 'No Basis' })).toBe('E00')
  expect(await bad({ displayName: 'Tie Four', noticeRef: 'Met', tie: 4 })).toBe('E00')
  expect(await bad({ displayName: 'Bad Mail', noticeRef: 'Met', email: 'not-an-email' })).toBe('E00')
  expect(await bad({ displayName: 'Bad Phone', noticeRef: 'Met', phoneE164: '0803 123' })).toBe('E00')
  expect(await bad({ displayName: 'Uche, a member of the APC', noticeRef: 'Met' })).toBe('E11')
  expect((await k.call('A', 'PATCH', '/people/' + ada, { version: 3, body: { state: 'deleted' } })).json.error.code).toBe('E00')
})
test('another account sees none of it, and a refusal looks like a missing record', async () => {
  expect((await k.call('B', 'GET', '/people')).json.data).toEqual({ items: [], next: null })
  const missing = await k.call('B', 'GET', '/people/' + RANDOM)
  const theirs = await k.call('B', 'GET', '/people/' + ada)
  expect(theirs.status).toBe(404); expect(theirs.json.error).toEqual(missing.json.error); expect(theirs.json.error.code).toBe('E14')
  const edit = await k.call('B', 'PATCH', '/people/' + ada, { version: 3, body: { city: 'Lagos' } })
  const editMissing = await k.call('B', 'PATCH', '/people/' + RANDOM, { version: 3, body: { city: 'Lagos' } })
  expect(edit.status).toBe(404); expect(edit.json.error).toEqual(editMissing.json.error)
  expect((await k.call('A', 'GET', '/people/' + ada)).json.data.person.city).toBe('Abuja')
  expect((await k.call('B', 'GET', '/people/not-a-uuid')).status).toBe(404)
})
test('another account adding the same name gets no match from this one', async () => {
  const r = await k.call('B', 'POST', '/people', { body: { displayName: 'Ada Obi', noticeRef: 'Met in person' } })
  expect(r.status).toBe(201)
})
test('the list pages through everything in a stable order', async () => {
  const first = await k.call('A', 'GET', '/people?limit=2')
  expect(first.json.data.items.length).toBe(2); expect(first.json.data.next).toBeTruthy()
  const rest = await k.call('A', 'GET', '/people?limit=2&cursor=' + first.json.data.next)
  expect(rest.json.data.items.length).toBe(2); expect(rest.json.data.next).toBeNull()
  const ids = [...first.json.data.items, ...rest.json.data.items].map((p: any) => p.id)
  expect(new Set(ids).size).toBe(4); expect([...ids].sort()).toEqual(ids)
  expect((await k.call('A', 'GET', '/people?limit=9999')).status).toBe(422)
})
