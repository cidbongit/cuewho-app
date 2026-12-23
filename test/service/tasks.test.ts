import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit } from './kit.ts'
let k: Awaited<ReturnType<typeof kit>>, ada = ''
beforeAll(async () => { k = await kit(); ada = (await k.call('A', 'POST', '/people', { body: { displayName: 'Ada Obi', noticeRef: 'Met in person' } })).json.data.id })
afterAll(() => k.close())
const make = async (direction = 'mine') => (await k.call('A', 'POST', '/capture', { body: { sourceKind: 'typed', personId: ada, task: { direction, action: 'promise', summary: 'Send the rate card', dueOn: '2026-12-25' } } })).json.data.task.id
const move = (id: string, version: number, body: object, as: 'A' | 'B' = 'A') => k.call(as, 'POST', `/tasks/${id}/transition`, { version, body })
const kinds = async (id: string) => (await k.owner.query<any>('select kind from cue.events where task_id = $1::uuid order by created_at, id', [id])).map(e => e.kind)

test('snoozing keeps the promise open and remembers the day', async () => {
  const id = await make(), r = await move(id, 1, { action: 'snooze', until: '2026-12-30' })
  expect(r.json.data.task).toEqual({ id, version: 2, status: 'open', dueOn: '2026-12-25', snoozedUntil: '2026-12-30' })
  expect(r.json.data.event).toMatchObject({ kind: 'snoozed', taskId: id, version: 1 })
  expect((await move(id, 2, { action: 'snooze', until: '2026-12-23' })).status).toBe(422)
})
test('done needs an outcome', async () => {
  const id = await make()
  expect((await move(id, 1, { action: 'done' })).json.error.code).toBe('E00')
  expect((await move(id, 1, { action: 'done', outcome: '  ' })).json.error.code).toBe('E00')
  const r = await move(id, 1, { action: 'done', outcome: 'Sent by email' })
  expect(r.json.data.task).toMatchObject({ status: 'done', version: 2 }); expect(JSON.stringify(r.json.data)).not.toContain('Sent by email')
  expect(await kinds(id)).toEqual(['delivered'])
})
test('done on something owed to me records that I received it', async () => {
  const id = await make('theirs')
  expect((await move(id, 1, { action: 'done', outcome: 'List arrived' })).json.data.event.kind).toBe('received')
})
test('an outcome cannot be dated after today', async () => {
  const id = await make()
  expect((await move(id, 1, { action: 'done', outcome: 'Sent', happenedAt: '2026-12-24T09:00:00+01:00' })).status).toBe(422)
  expect((await move(id, 1, { action: 'done', outcome: 'Sent', happenedAt: '2026-12-22T09:00:00+01:00' })).status).toBe(200)
})
test('skip, reopen and reschedule each leave a trace', async () => {
  const id = await make()
  expect((await move(id, 1, { action: 'skip', outcome: 'No longer needed' })).json.data.task.status).toBe('skipped')
  expect((await move(id, 2, { action: 'done', outcome: 'x' })).status).toBe(422)
  expect((await move(id, 2, { action: 'reopen' })).json.data.task).toMatchObject({ status: 'open', version: 3 })
  expect((await move(id, 3, { action: 'reschedule', dueOn: '2027-01-05' })).json.data.task).toMatchObject({ dueOn: '2027-01-05', version: 4 })
  expect((await move(id, 4, { action: 'reopen' })).status).toBe(422)
  expect((await move(id, 4, { action: 'explode' })).status).toBe(422)
  expect((await kinds(id)).sort()).toEqual(['reopened', 'rescheduled', 'skipped'])
})
test('a sensitive outcome is refused and the promise stays open', async () => {
  const id = await make()
  expect((await move(id, 1, { action: 'done', outcome: 'She was hospitalised so I dropped it at her office' })).json.error.code).toBe('E11')
  expect((await k.owner.query<any>('select status, version::int v from cue.tasks where id = $1::uuid', [id]))[0]).toEqual({ status: 'open', v: 1 })
})
test('a reply needs a real interaction kind and my own person', async () => {
  const ev = (body: object, as: 'A' | 'B' = 'A') => k.call(as, 'POST', '/events', { body })
  expect((await ev({ personId: ada, kind: 'snoozed', happenedAt: '2026-12-22T10:00:00Z' })).status).toBe(422)
  expect((await ev({ personId: ada, kind: 'reply', happenedAt: '2026-12-22T10:00:00Z', taskId: '11111111-1111-4111-8111-111111111111' })).status).toBe(404)
  expect((await ev({ personId: ada, kind: 'reply', happenedAt: '2026-12-22T10:00:00Z', summary: 'Got it, thanks' }, 'B')).status).toBe(404)
  expect((await ev({ personId: ada, kind: 'reply', happenedAt: 'yesterday' })).status).toBe(422)
})
test('a delivery can be logged by hand without closing anything', async () => {
  const id = await make()
  const r = await k.call('A', 'POST', '/events', { body: { personId: ada, kind: 'delivered', happenedAt: '2026-12-22T10:00:00Z', summary: 'Dropped the samples at reception', taskId: id } })
  expect(r.status).toBe(201); expect(r.json.data).toMatchObject({ kind: 'delivered', taskId: id })
  expect((await k.owner.query<any>('select status from cue.tasks where id = $1::uuid', [id]))[0].status).toBe('open')
})
test('another account sees no follow-ups and cannot move mine', async () => {
  const id = await make()
  expect((await k.call('B', 'GET', '/tasks')).json.data).toEqual({ items: [], next: null })
  expect((await k.call('B', 'GET', '/events')).json.data.items).toEqual([])
  const theirs = await move(id, 1, { action: 'done', outcome: 'x' }, 'B'), missing = await move('11111111-1111-4111-8111-111111111111', 1, { action: 'done', outcome: 'x' }, 'B')
  expect(theirs.status).toBe(404); expect(theirs.json.error).toEqual(missing.json.error)
})
test('the list can be narrowed to open follow-ups', async () => {
  const all = (await k.call('A', 'GET', '/tasks')).json.data.items, open = (await k.call('A', 'GET', '/tasks?status=open')).json.data.items
  expect(open.length).toBeLessThan(all.length); expect(open.every((t: any) => t.status === 'open')).toBe(true)
  expect(open[0]).toMatchObject({ summary: 'Send the rate card', direction: 'mine', action: 'promise' })
  expect((await k.call('A', 'GET', '/tasks?status=lost')).status).toBe(422)
})
