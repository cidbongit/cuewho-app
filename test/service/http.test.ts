import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, ORIGIN } from './kit.ts'
import { ApiError } from '../../supabase/functions/_shared/errors.ts'
import type { Route } from '../../supabase/functions/_shared/types.ts'

let runs = 0
const routes: Route[] = [
  { method: 'POST', path: '/echo', name: 'echo.create', run: async (_c, _p, body: any) => { runs++; return { status: 201, data: { n: runs, size: JSON.stringify(body).length } } } },
  { method: 'PATCH', path: '/echo/:id', name: 'echo.edit', edit: true, run: async (_c, p, _b, version) => ({ status: 200, data: { id: p.id, version } }) },
  { method: 'POST', path: '/boom', name: 'echo.boom', run: async () => { throw new Error('secret detail') } },
  { method: 'POST', path: '/refuse', name: 'echo.refuse', run: async () => { throw new ApiError(422, 'E00', 'Check the name.') } },
  { method: 'GET', path: '/who', name: 'echo.who', run: async c => ({ status: 200, data: { accountId: c.accountId, today: c.today } }) },
  { method: 'GET', path: '/open', name: 'echo.open', open: true, run: async () => ({ status: 200, data: { ok: true } }) },
]
let k: Awaited<ReturnType<typeof kit>>, bare: Awaited<ReturnType<typeof kit>>
beforeAll(async () => { k = await kit({ routes }); bare = await kit({ routes, accounts: false }) })
afterAll(async () => { await k.close(); await bare.close() })

test('health needs no sign-in', async () => {
  expect((await k.call(null, 'GET', '/health')).status).toBe(200)
})
test('no token and a bad token are refused identically', async () => {
  const a = await k.call(null, 'GET', '/who'), b = await k.call('garbage', 'GET', '/who')
  expect(a.status).toBe(401); expect(b.status).toBe(401)
  expect(a.json.error).toEqual({ code: 'E13', message: 'Sign in again to continue.', retryable: false })
  expect(b.json.error).toEqual(a.json.error)
})
test('the account comes from the token and the day from Lagos', async () => {
  const r = await k.call('A', 'GET', '/who')
  expect(r.json.data).toEqual({ accountId: '00000000-0000-4000-8000-0000000000a1', today: '2026-12-23' })
  expect(r.headers.get('cache-control')).toBe('no-store')
})
test('a write without a key is refused', async () => {
  expect((await k.call('A', 'POST', '/echo', { key: null })).status).toBe(400)
  expect((await k.call('A', 'POST', '/echo', { key: 'not-a-uuid' })).status).toBe(400)
})
test('an edit without a version is refused', async () => {
  expect((await k.call('A', 'PATCH', '/echo/7')).status).toBe(428)
  expect((await k.call('A', 'PATCH', '/echo/7', { version: 3 })).json.data).toEqual({ id: '7', version: 3 })
})
test('an oversized or non-JSON body is refused', async () => {
  expect((await k.call('A', 'POST', '/echo', { raw: JSON.stringify({ x: 'y'.repeat(17 * 1024) }) })).status).toBe(413)
  expect((await k.call('A', 'POST', '/echo', { raw: 'not json' })).status).toBe(400)
  expect((await k.call('A', 'POST', '/echo', { raw: '[1,2]' })).status).toBe(400)
})
test('the same key and body replays the stored answer without running again', async () => {
  const key = crypto.randomUUID(), before = runs
  const one = await k.call('A', 'POST', '/echo', { key, body: { a: 1, b: 2 } })
  const two = await k.call('A', 'POST', '/echo', { key, body: { b: 2, a: 1 } })
  expect(one.status).toBe(201); expect(two.status).toBe(201)
  expect(two.json.data).toEqual(one.json.data)
  expect(runs).toBe(before + 1)
})
test('the same key with a different body is a conflict', async () => {
  const key = crypto.randomUUID()
  await k.call('A', 'POST', '/echo', { key, body: { a: 1 } })
  const r = await k.call('A', 'POST', '/echo', { key, body: { a: 2 } })
  expect(r.status).toBe(409); expect(r.json.error.code).toBe('E16')
})
test('one account’s key means nothing to another account', async () => {
  const key = crypto.randomUUID()
  const a = await k.call('A', 'POST', '/echo', { key, body: { a: 1 } })
  const b = await k.call('B', 'POST', '/echo', { key, body: { a: 2 } })
  expect(b.status).toBe(201); expect(b.json.data.n).not.toBe(a.json.data.n)
})
test('an unexpected failure says nothing about its cause', async () => {
  const r = await k.call('A', 'POST', '/boom')
  expect(r.status).toBe(500); expect(r.json.error.code).toBe('E99')
  expect(JSON.stringify(r.json)).not.toContain('secret detail')
})
test('a refusal from a route keeps its code and is not receipted', async () => {
  const key = crypto.randomUUID()
  const r = await k.call('A', 'POST', '/refuse', { key })
  expect(r.status).toBe(422); expect(r.json.error).toEqual({ code: 'E00', message: 'Check the name.', retryable: false })
  expect(await k.owner.query('select 1 from cue.operations where command=$1', ['echo.refuse'])).toEqual([])
})
test('every log line holds a trace, a route, a status and a time, and nothing else', async () => {
  await k.call('A', 'POST', '/echo', { body: { note: 'Ada Obi promised samples' } })
  expect(k.logs.length).toBeGreaterThan(5)
  for (const l of k.logs) expect(Object.keys(l).sort()).toEqual(['ms', 'route', 'status', 'traceId'])
  expect(JSON.stringify(k.logs)).not.toContain('Ada')
})
test('preflight answers the test site only', async () => {
  const ok = await k.call(null, 'OPTIONS', '/echo', { origin: ORIGIN })
  expect(ok.status).toBe(204); expect(ok.headers.get('access-control-allow-origin')).toBe(ORIGIN)
  const no = await k.call(null, 'OPTIONS', '/echo', { origin: 'https://evil.example' })
  expect(no.headers.get('access-control-allow-origin')).toBeNull()
})
test('an unknown route is not found', async () => {
  const r = await k.call('A', 'GET', '/nothing-here')
  expect(r.status).toBe(404); expect(r.json.error.code).toBe('E14')
})
test('a signed-in person with no account row reaches only open routes', async () => {
  const r = await bare.call('A', 'GET', '/who')
  expect(r.status).toBe(403); expect(r.json.error.code).toBe('E14')
  expect((await bare.call('A', 'GET', '/open')).status).toBe(200)
})
test('the 121st write inside a minute is refused, and the limit clears', async () => {
  const start = new Date('2027-01-02T09:00:00Z'); k.setNow(start)
  for (let i = 0; i < 120; i++) expect((await k.call('B', 'POST', '/echo')).status).toBe(201)
  const r = await k.call('B', 'POST', '/echo')
  expect(r.status).toBe(429); expect(r.json.error.code).toBe('E17'); expect(r.headers.get('retry-after')).toBe('60')
  k.setNow(new Date(start.getTime() + 61_000))
  expect((await k.call('B', 'POST', '/echo')).status).toBe(201)
})
