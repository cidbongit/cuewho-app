// The engineering pack's own request examples B1 to B6, replayed in order against the service.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { kit } from './kit.ts'
const ex: Record<string, any> = Object.fromEntries(JSON.parse(readFileSync('docs/pack-1.1/API_examples.json', 'utf8')).examples.map((e: any) => [e.case, e]))
let k: Awaited<ReturnType<typeof kit>>, kemi = '', task = '', event = ''
beforeAll(async () => {
  k = await kit(); k.setNow(new Date('2026-12-24T14:00:00Z'))
  kemi = (await k.call('A', 'POST', '/people', { body: { displayName: 'Kemi Ade', noticeRef: 'Buyer met at a tasting' } })).json.data.id
})
afterAll(() => k.close())
/** The pack's body with its placeholder ids swapped for real ones; project and request links are not in release 1A. */
const body = (c: string) => {
  const { projectId: _p, requestId: _r, ...b } = ex[c].request.body
  if (b.personId) b.personId = kemi; if (b.taskId) b.taskId = task; if (b.referenceId) b.referenceId = event
  return { sourceKind: 'typed', ...b }
}
const key = (c: string) => ex[c].request.headers['Idempotency-Key']
const counts = async () => (await k.owner.query<any>('select (select count(*)::int from cue.tasks) t, (select count(*)::int from cue.events) e'))[0]

test('B1 saves a promise and the actual conversation together', async () => {
  const r = await k.call('A', 'POST', '/capture', { key: key('B1'), body: body('B1') })
  expect(r.status).toBe(201)
  expect(r.json.data.event).toMatchObject({ version: 1, kind: 'spoke' })
  expect(r.json.data.task).toMatchObject({ version: 1, status: 'open', direction: 'mine', dueOn: '2026-12-25', personId: kemi })
  task = r.json.data.task.id; event = r.json.data.event.id
  expect(await counts()).toEqual({ t: 1, e: 1 })
})
test('B2 replays after a lost acknowledgement with no additional writes', async () => {
  const r = await k.call('A', 'POST', '/capture', { key: key('B2'), body: body('B2') })
  expect(r.status).toBe(201); expect(r.json.data.task.id).toBe(task); expect(r.json.data.event.id).toBe(event)
  expect(await counts()).toEqual({ t: 1, e: 1 })
})
test('B3 rejects an altered replay', async () => {
  const r = await k.call('A', 'POST', '/capture', { key: key('B3'), body: body('B3') })
  expect(r.status).toBe(409); expect(r.json.error.code).toBe('E16')
  expect(await counts()).toEqual({ t: 1, e: 1 })
})
test('B4 closes with a confirmed delivery and no inferred reply', async () => {
  const r = await k.call('A', 'POST', `/tasks/${task}/transition`, { key: key('B4'), version: 1, body: ex.B4.request.body })
  expect(r.status).toBe(200)
  expect(r.json.data.task).toMatchObject({ id: task, version: 2, status: 'done' })
  expect(r.json.data.event).toMatchObject({ kind: 'delivered', taskId: task, version: 1 })
  expect((await k.owner.query<any>(`select kind from cue.events order by created_at, kind`)).map(e => e.kind).sort()).toEqual(['delivered', 'spoke'])
})
test('B5 rejects a stale change from a second device', async () => {
  const r = await k.call('A', 'POST', `/tasks/${task}/transition`, { key: key('B5'), version: 1, body: ex.B5.request.body })
  expect(r.status).toBe(412); expect(r.json.error.code).toBe('E15')
})
test('B6 records an actual reply separately, and the task stays done', async () => {
  const { sourceKind: _s, ...b } = body('B6')
  const r = await k.call('A', 'POST', '/events', { key: key('B6'), body: b })
  expect(r.status).toBe(201); expect(r.json.data).toMatchObject({ version: 1, kind: 'reply', referenceId: event, taskId: task })
  expect((await k.owner.query<any>('select status from cue.tasks'))[0].status).toBe('done')
})
