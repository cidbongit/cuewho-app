import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A } from './kit.ts'
let k: Awaited<ReturnType<typeof kit>>
beforeAll(async () => { k = await kit({ accounts: false }) })
afterAll(() => k.close())
const good = { displayName: 'Felix Alaita', adult: true, noticeVersion: 'founder-test-2027-03' }

test('before the notice is accepted there is no account', async () => {
  const r = await k.call('A', 'GET', '/account')
  expect(r.status).toBe(404); expect(r.json.error.code).toBe('E01')
})
test('an account needs the 18-or-over confirmation', async () => {
  expect((await k.call('A', 'POST', '/account', { body: { ...good, adult: false } })).status).toBe(422)
  expect((await k.call('A', 'POST', '/account', { body: { displayName: 'Felix', noticeVersion: good.noticeVersion } })).status).toBe(422)
})
test('an account needs the current notice version', async () => {
  expect((await k.call('A', 'POST', '/account', { body: { ...good, noticeVersion: 'old' } })).status).toBe(422)
})
test('accepting the notice creates the account under the signed-in identity', async () => {
  const r = await k.call('A', 'POST', '/account', { body: { ...good, id: '00000000-0000-4000-8000-0000000000b1' } })
  expect(r.status).toBe(201); expect(r.json.data).toEqual({ id: A, version: 1 })
  const g = await k.call('A', 'GET', '/account')
  expect(g.json.data).toMatchObject({ id: A, displayName: 'Felix Alaita', timezone: 'Africa/Lagos', noticeVersion: 'founder-test-2027-03', reminders: true, status: 'active', version: 1 })
})
test('accepting again does not make a second account', async () => {
  const r = await k.call('A', 'POST', '/account', { body: good })
  expect(r.status).toBe(200); expect(r.json.data.id).toBe(A)
  expect((await k.owner.query('select id from cue.accounts')).length).toBe(1)
})
test('the name and reminders can be changed with the current version', async () => {
  const r = await k.call('A', 'PATCH', '/account', { version: 1, body: { displayName: 'Felix A.', reminders: false } })
  expect(r.json.data).toEqual({ id: A, version: 2 })
  expect((await k.call('A', 'PATCH', '/account', { version: 1, body: { reminders: true } })).status).toBe(412)
  expect((await k.call('A', 'GET', '/account')).json.data).toMatchObject({ displayName: 'Felix A.', reminders: false, version: 2 })
})
test('another signed-in person still has no account', async () => {
  expect((await k.call('B', 'GET', '/account')).json.error.code).toBe('E01')
})
