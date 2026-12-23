import { test, expect, afterEach, vi } from 'vitest'
import { createApi } from '../../web/src/api.js'

afterEach(() => vi.unstubAllGlobals())
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const setup = (answers: Array<Response | Error>, refreshOk = true) => {
  const calls: Array<{ url: string; key: string | null; auth: string | null; version: string | null }> = []
  let n = 0, token = 'old'
  vi.stubGlobal('fetch', async (url: string, init: any) => {
    const h = new Headers(init.headers); calls.push({ url, key: h.get('idempotency-key'), auth: h.get('authorization'), version: h.get('if-match') })
    const a = answers[n++]; if (a instanceof Error) throw a; return a
  })
  const auth = { token: async () => token, refresh: vi.fn(async () => { if (refreshOk) token = 'new'; return refreshOk }), ended: vi.fn() }
  return { api: createApi('/api/v1', auth), calls, auth }
}

test('a save carries the token, the one-time key and the version', async () => {
  const { api, calls } = setup([json(200, { data: { id: 'x', version: 3 }, traceId: 't' })])
  expect(await api.request('PATCH', '/people/x', { body: { city: 'Jos' }, key: 'k-1', version: 2 })).toEqual({ id: 'x', version: 3 })
  expect(calls).toEqual([{ url: '/api/v1/people/x', key: 'k-1', auth: 'Bearer old', version: '"2"' }])
})
test('an expired token is refreshed once and the save replayed with the same key', async () => {
  const { api, calls, auth } = setup([json(401, { error: { code: 'E13', message: 'Sign in again to continue.' } }), json(201, { data: { id: 'p' }, traceId: 't' })])
  expect(await api.request('POST', '/capture', { body: { a: 1 }, key: 'k-7' })).toEqual({ id: 'p' })
  expect(auth.refresh).toHaveBeenCalledTimes(1); expect(auth.ended).not.toHaveBeenCalled()
  expect(calls.map(c => c.key)).toEqual(['k-7', 'k-7']); expect(calls.map(c => c.auth)).toEqual(['Bearer old', 'Bearer new'])
})
test('a session ended elsewhere is reported once and nothing is retried further', async () => {
  const { api, calls, auth } = setup([json(401, {}), json(401, {})])
  await expect(api.request('POST', '/capture', { body: {}, key: 'k' })).rejects.toMatchObject({ code: 'E13' })
  expect(calls.length).toBe(2); expect(auth.ended).toHaveBeenCalledTimes(1)
})
test('when the refresh itself fails the save is not replayed', async () => {
  const { api, calls, auth } = setup([json(401, {})], false)
  await expect(api.request('POST', '/capture', { body: {}, key: 'k' })).rejects.toMatchObject({ code: 'E13' })
  expect(calls.length).toBe(1); expect(auth.ended).toHaveBeenCalledTimes(1)
})
test('no connection is a retryable failure that says the text is safe', async () => {
  const { api } = setup([new TypeError('Failed to fetch')])
  await expect(api.request('POST', '/capture', { body: {}, key: 'k' })).rejects.toMatchObject({ code: 'E12', retryable: true, message: expect.stringContaining('Your text is still here') })
})
test('a refusal carries the service’s code, message and matches', async () => {
  const { api } = setup([json(422, { error: { code: 'E04', message: 'A person with this name is already in your network.', retryable: false, matches: [{ id: 'm' }] } })])
  await expect(api.request('POST', '/people', { body: {}, key: 'k' })).rejects.toMatchObject({ code: 'E04', matches: [{ id: 'm' }], status: 422 })
})
test('a broken answer is a plain failure, never a crash', async () => {
  const { api } = setup([new Response('<html>bad gateway</html>', { status: 502 })])
  await expect(api.request('GET', '/people')).rejects.toMatchObject({ code: 'E99' })
})

test('a step that needs a recent sign-in is reported as that: no refresh, no replay, and the session is not treated as ended', async () => {
  const { api, calls, auth } = setup([json(401, { error: { code: 'E13', message: 'Sign in again to confirm it is you.', recent: true } })])
  await expect(api.request('POST', '/export', { key: 'k' })).rejects.toMatchObject({ code: 'E13', recent: true, message: 'Sign in again to confirm it is you.' })
  expect(calls.length).toBe(1); expect(auth.refresh).not.toHaveBeenCalled(); expect(auth.ended).not.toHaveBeenCalled()
})
