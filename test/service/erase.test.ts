// Release 1C: deleting through the service. The database functions are tested in test/db/erase.test.ts;
// these are the routes, the receipts, retries, the second device and the other member.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'
import { seedPractice, bodyFor } from './seed.ts'

let k: any, a: any, b: any
const RANDOM = '00000000-0000-4000-8000-00000000dead'
const count = async (table: string, where = 'true', params: unknown[] = []) => (await k.owner.query(`select count(*)::int n from cue.${table} where ${where}`, params))[0].n as number
const TABLES = ['people', 'facts', 'links', 'tasks', 'events', 'projects', 'requests', 'recommendations', 'drafts', 'feedback']
const census = async (acc: string) => Object.fromEntries(await Promise.all(TABLES.map(async t => [t, await count(t, 'owner_id = $1', [acc])])))
const person = (who: any, name: string) => who.uuid(who.demo.people.find((x: any) => x.name === name).id) as string
const erase = (as: string, kind: unknown, id: unknown, key?: string) => k.call(as, 'POST', '/erase', { body: { kind, id }, key })

beforeAll(async () => {
  k = await kit(); a = await seedPractice(k.owner, A); b = await seedPractice(k.owner, B)
  await k.owner.query('create schema if not exists auth'); await k.owner.query('create table if not exists auth.users(id uuid primary key)')
  await k.owner.query('insert into auth.users(id) values ($1), ($2)', [A, B])
}, 60_000)
afterAll(() => k.close())

test('a deletion answers with a receipt and a short code, and the record is gone from every read', async () => {
  const amaka = person(a, 'Amaka Nwosu'), key = crypto.randomUUID()
  const r = await erase('A', 'person', amaka, key)
  expect(r.status).toBe(200)
  expect(Object.keys(r.json.data).sort()).toEqual(['code', 'id', 'kind', 'receipt'])
  expect(r.json.data.code).toBe(r.json.data.receipt.slice(0, 8).toUpperCase().replace(/^(.{4})(.{4})$/, '$1-$2')); expect(r.json.data.code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  expect([r.json.data.kind, r.json.data.id]).toEqual(['person', amaka])
  expect((await k.call('A', 'GET', '/people/' + amaka)).status).toBe(404)
  expect(JSON.stringify((await k.call('A', 'GET', '/people')).json)).not.toContain(amaka)
  expect(JSON.stringify((await k.call('A', 'GET', '/facts')).json)).not.toContain(amaka)
  // the same request again (the answer was lost): the same receipt, nothing more deleted
  const before = await census(A), again = await erase('A', 'person', amaka, key)
  expect([again.status, again.json.data.receipt]).toEqual([200, r.json.data.receipt]); expect(await census(A)).toEqual(before)
  // a new request for the same record: it is not there
  const fresh = await erase('A', 'person', amaka)
  expect([fresh.status, fresh.json.error.code]).toEqual([404, 'E14']); expect(await census(A)).toEqual(before)
  const stored = await k.owner.query(`select result, pg_column_size(result) size from cue.operations where owner_id = $1 and command = 'erase.record'`, [A])
  expect(stored.length).toBe(1); expect(stored[0].size).toBeLessThan(400)
  expect(k.logs.every((l: any) => Object.keys(l).sort().join() === 'ms,route,status,traceId')).toBe(true)
})

test('another member’s record, a missing record and a wrong kind answer alike, and nothing is deleted', async () => {
  const chidiA = person(a, 'Chidi Okeke'), before = [await census(A), await census(B)]
  const answers = [await erase('B', 'person', chidiA), await erase('B', 'person', RANDOM), await erase('A', 'fact', chidiA), await erase('A', 'project', RANDOM)]
  for (const r of answers) expect([r.status, r.json.error]).toEqual([404, { code: 'E14', message: 'Not found.', retryable: false }])
  for (const [kind, id] of [['account', A], ['people', chidiA], [null, chidiA], ['person', 'x'], ['person', null], [{ $ne: 1 }, chidiA]] as const) {
    const r = await erase('A', kind, id); expect([String(kind), r.status]).toEqual([String(kind), kind === 'person' ? 404 : 422])
  }
  expect((await k.call(null, 'POST', '/erase', { body: { kind: 'person', id: chidiA } })).status).toBe(401)
  expect([await census(A), await census(B)]).toEqual(before)
})

test('each kind can be deleted through the route', async () => {
  const one = async (table: string) => (await k.owner.query(`select id from cue.${table} where owner_id = $1 order by created_at, id limit 1`, [A]))[0].id as string
  const rid = (await k.call('A', 'POST', '/requests', { body: bodyFor(a.core, 'I need a mentor for a first-time builder.') })).json.data.id
  for (const [kind, table, id] of [['fact', 'facts', await one('facts')], ['link', 'links', await one('links')], ['task', 'tasks', await one('tasks')], ['project', 'projects', await one('projects')], ['request', 'requests', rid]] as const) {
    const r = await erase('A', kind, id); expect([kind, r.status]).toEqual([kind, 200]); expect(await count(table, 'id = $1', [id])).toBe(0)
  }
})

test('a record deleted on one device cannot be changed, or brought back, from another', async () => {
  const kemi = person(a, 'Kemi Adebiyi'), seen = (await k.call('A', 'GET', '/people/' + kemi)).json.data
  const fact = seen.facts?.[0] ?? (await k.owner.query('select id, version::int as version from cue.facts where person_id = $1 limit 1', [kemi]))[0]
  expect((await erase('A', 'person', kemi)).status).toBe(200)
  const edits = [
    await k.call('A', 'PATCH', '/people/' + kemi, { version: seen.person?.version ?? seen.version ?? 1, body: { city: 'Lagos' } }),
    await k.call('A', 'PATCH', '/facts/' + fact.id, { version: fact.version, body: { body: 'Still here?' } }),
    await k.call('A', 'POST', '/capture', { body: { sourceKind: 'typed', personId: kemi, fact: { body: 'A note for someone who is gone' } } }),
    await k.call('A', 'POST', '/facts', { body: { personId: kemi, kind: 'skill', body: 'x', sourceKind: 'Conversation' } }),
  ]
  for (const r of edits) expect([r.status, r.json.error.code]).toEqual([404, 'E14'])
  expect(await count('people', 'id = $1', [kemi])).toBe(0); expect(await count('facts', 'person_id = $1', [kemi])).toBe(0)
})

test('deleting the account needs the word, and a recent sign-in', async () => {
  const before = await census(B)
  for (const confirm of [undefined, 'delete', 'DELETE ', true]) expect((await k.call('B', 'POST', '/account/erase', { body: { confirm } })).status).toBe(422)
  expect(await census(B)).toEqual(before); expect(await count('accounts', 'id = $1', [B])).toBe(1)
  const old = await k.call('tok-A-old', 'POST', '/account/erase', { body: { confirm: 'DELETE' } })
  expect([old.status, old.json.error.code]).toEqual([401, 'E13']); expect(await count('accounts', 'id = $1', [A])).toBe(1)
})

test('deleting the account removes everything of that member, the sign-in, and nothing of the other member', async () => {
  const other = await census(A)
  const r = await k.call('B', 'POST', '/account/erase', { body: { confirm: 'DELETE' } })
  expect(r.status).toBe(200); expect(Object.keys(r.json.data).sort()).toEqual(['code', 'receipt']); expect(r.json.data.code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}$/)
  expect(Object.values(await census(B)).every(n => n === 0)).toBe(true); expect(await count('accounts', 'id = $1', [B])).toBe(0)
  expect(await count('operations', 'owner_id = $1', [B])).toBe(0)
  expect((await k.owner.query('select id from auth.users')).map((u: any) => u.id)).toEqual([A])
  expect(await census(A)).toEqual(other)
  // the old token, should it still be honoured for a moment, reaches nothing
  expect((await k.call('B', 'GET', '/account')).status).toBe(404)
  for (const path of ['/people', '/requests', '/projects', '/tasks']) expect((await k.call('B', 'GET', path)).status).toBe(403)
  expect((await k.call('B', 'POST', '/account/erase', { body: { confirm: 'DELETE' } })).status).toBe(403)
})
