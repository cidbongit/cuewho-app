// The service never holds a request larger than the route allows. Before release 2B it read the whole body and
// measured it afterwards, which mattered little at 16 KB a save and matters now that one route takes a photo.
import { test, expect } from 'vitest'
import { readCapped } from '../../supabase/functions/_shared/http.ts'

function endless(chunk = 64 * 1024) {
  let pulled = 0, cancelled = false
  const body = new ReadableStream<Uint8Array>({ pull(c) { pulled += chunk; c.enqueue(new Uint8Array(chunk).fill(65)) }, cancel() { cancelled = true } }, { highWaterMark: 0 })
  return { body, pulled: () => pulled, cancelled: () => cancelled }
}
const post = (body: BodyInit, headers: Record<string, string> = {}) => new Request('https://svc.test/x', { method: 'POST', body, headers, duplex: 'half' } as RequestInit)

test('a body within the limit is read as it was sent', async () => {
  expect(await readCapped(post('{"a":"é ✓"}'), 1024, 'too big')).toBe('{"a":"é ✓"}')
  expect(await readCapped(new Request('https://svc.test/x', { method: 'POST' }), 1024, 'too big')).toBe('')
  expect(await readCapped(post('x'.repeat(1024)), 1024, 'too big')).toHaveLength(1024)
})
test('a body that says it is too large is refused before any of it is read', async () => {
  const s = endless()
  await expect(readCapped(post(s.body, { 'content-length': '99999999' }), 1024, 'too big')).rejects.toMatchObject({ status: 413, code: 'E00', message: 'too big' })
  expect(s.pulled()).toBe(0)
})
test('a body that never ends, and does not say how long it is, is dropped as soon as it passes the limit', async () => {
  const s = endless()
  await expect(readCapped(post(s.body), 200_000, 'too big')).rejects.toMatchObject({ status: 413 })
  expect(s.pulled()).toBeLessThanOrEqual(200_000 + 2 * 64 * 1024); expect(s.cancelled()).toBe(true)
  await expect(readCapped(post('x'.repeat(1025)), 1024, 'too big')).rejects.toMatchObject({ status: 413 })
})
