// Release 1C plumbing: a route can require a recent sign-in, and a route can ask the pipeline to keep no receipt.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A } from './kit.ts'
import { fresh } from '../../supabase/functions/_shared/routes/util.ts'
import type { Route } from '../../supabase/functions/_shared/types.ts'

const routes: Route[] = [
  { method: 'POST', path: '/needs-fresh', name: 'probe.fresh', run: async ctx => { fresh(ctx); return { status: 200, data: { ok: true, at: ctx.signedInAt?.toISOString() ?? null } } } },
  { method: 'POST', path: '/bare', name: 'probe.bare', bare: true, run: async () => ({ status: 200, data: { ok: true } }) },
  { method: 'POST', path: '/kept', name: 'probe.kept', run: async () => ({ status: 200, data: { ok: true } }) },
]
let k: any
beforeAll(async () => { k = await kit({ routes }) }, 60_000)
afterAll(() => k.close())
const ops = async (command: string) => (await k.owner.query('select count(*)::int n from cue.operations where owner_id = $1 and command = $2', [A, command]))[0].n

test('a route that needs a recent sign-in passes at nine minutes and refuses at eleven, or when the time is unknown', async () => {
  const start = k.now()
  expect((await k.call('A', 'POST', '/needs-fresh')).status).toBe(200)
  k.setNow(new Date(start.getTime() + 9 * 60_000)); expect((await k.call('tok-A-at-start', 'POST', '/needs-fresh')).status).toBe(200)
  k.setNow(new Date(start.getTime() + 11 * 60_000))
  const late = await k.call('tok-A-at-start', 'POST', '/needs-fresh')
  // the same code as a sign-in that has ended, but marked, so the screen can ask for a new sign-in without treating the session as dead
  expect([late.status, late.json.error.code, late.json.error.message, late.json.error.recent]).toEqual([401, 'E13', 'Sign in again to confirm it is you.', true])
  expect((await k.call(null, 'POST', '/needs-fresh')).json.error.recent).toBeUndefined() // no sign-in at all is the ordinary answer
  expect((await k.call('tok-A-old', 'POST', '/needs-fresh')).status).toBe(401)
  expect((await k.call('tok-A-unknown', 'POST', '/needs-fresh')).status).toBe(401)
  expect((await k.call('tok-A-unknown', 'POST', '/kept')).status).toBe(200) // ordinary routes do not care
  k.setNow(start)
})
test('a bare route leaves no receipt row; an ordinary route leaves one', async () => {
  expect((await k.call('A', 'POST', '/bare')).status).toBe(200); expect(await ops('probe.bare')).toBe(0)
  const before = await ops('probe.kept'); expect((await k.call('A', 'POST', '/kept')).status).toBe(200); expect(await ops('probe.kept')).toBe(before + 1)
})
