// Follow-ups and interactions can be tied to one of the member's own projects, questions or earlier follow-ups.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'
import { seedPractice, bodyFor } from './seed.ts'

let k: Awaited<ReturnType<typeof kit>>, a: Awaited<ReturnType<typeof seedPractice>>, b: Awaited<ReturnType<typeof seedPractice>>
let request = '', theirRequest = ''
beforeAll(async () => {
  k = await kit(); a = await seedPractice(k.owner, A); b = await seedPractice(k.owner, B)
  request = (await k.call('A', 'POST', '/requests', { body: bodyFor(a.core, 'I need a mentor for a first-time builder.') })).json.data.id
  theirRequest = (await k.call('B', 'POST', '/requests', { body: bodyFor(b.core, 'I need a mentor for a first-time builder.') })).json.data.id
}, 60_000)
afterAll(() => k.close())
const task = (extra: Record<string, unknown>) => ({ personId: a.uuid('p1'), sourceKind: 'typed', task: { direction: 'mine', action: 'promise', summary: 'Send the outline', ...extra } })
const tasksOf = async () => (await k.call('A', 'GET', '/people/' + a.uuid('p1'))).json.data.tasks

test('a follow-up can belong to a project, a question and an earlier follow-up of the member’s own', async () => {
  const first = await k.call('A', 'POST', '/capture', { body: task({ projectId: a.uuid('she'), requestId: request }) })
  expect(first.status).toBe(201)
  const second = await k.call('A', 'POST', '/capture', { body: task({ summary: 'Chase the outline', parentId: first.json.data.task.id }) })
  expect(second.status).toBe(201)
  const rows = await tasksOf()
  expect(rows.find((t: any) => t.id === first.json.data.task.id)).toMatchObject({ projectId: a.uuid('she'), requestId: request, parentId: null })
  expect(rows.find((t: any) => t.id === second.json.data.task.id)).toMatchObject({ projectId: null, requestId: null, parentId: first.json.data.task.id })
})
test('it cannot point at another member’s project, question or follow-up, and the refusal says nothing', async () => {
  const theirTask = (await k.owner.query<{ id: string }>('select id from cue.tasks where owner_id = $1 limit 1', [B]))[0].id
  for (const extra of [{ projectId: b.uuid('she') }, { requestId: theirRequest }, { parentId: theirTask }, { projectId: 'nonsense' }]) {
    const r = await k.call('A', 'POST', '/capture', { body: task(extra) })
    expect([r.status, r.json.error.code], JSON.stringify(extra)).toEqual([404, 'E14'])
  }
})
test('an interaction can be tied to the member’s own question only', async () => {
  const body = { personId: a.uuid('p1'), kind: 'spoke', happenedAt: '2026-12-22T12:00:00+01:00', summary: 'Talked it through' }
  const ok = await k.call('A', 'POST', '/events', { body: { ...body, requestId: request } })
  expect(ok.status).toBe(201)
  const events = (await k.call('A', 'GET', '/people/' + a.uuid('p1'))).json.data.events
  expect(events.find((e: any) => e.id === ok.json.data.id).requestId).toBe(request)
  expect((await k.call('A', 'POST', '/events', { body: { ...body, requestId: theirRequest } })).status).toBe(404)
  const inCapture = await k.call('A', 'POST', '/capture', { body: { personId: a.uuid('p1'), sourceKind: 'typed', event: { kind: 'met', happenedAt: '2026-12-22T12:00:00+01:00', requestId: request } } })
  expect(inCapture.status).toBe(201)
})
