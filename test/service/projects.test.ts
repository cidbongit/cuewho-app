import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit } from './kit.ts'

let k: Awaited<ReturnType<typeof kit>>
beforeAll(async () => { k = await kit() })
afterAll(() => k.close())
let pid = ''

test('a project is created and listed for its owner only', async () => {
  const made = await k.call('A', 'POST', '/projects', { body: { title: 'SheCode.ai pilot', purpose: 'Twenty-five learners' } })
  expect(made.status).toBe(201); expect(made.json.data).toEqual({ id: expect.any(String), version: 1 }); pid = made.json.data.id
  const mine = await k.call('A', 'GET', '/projects')
  expect(mine.json.data.items).toEqual([{ id: pid, version: 1, title: 'SheCode.ai pilot', purpose: 'Twenty-five learners', archived: false, createdAt: expect.any(String) }])
  expect((await k.call('B', 'GET', '/projects')).json.data.items).toEqual([])
})
test('a title is needed, limited, checked like a question, and not reused', async () => {
  expect((await k.call('A', 'POST', '/projects', { body: { title: ' ' } })).status).toBe(422)
  expect((await k.call('A', 'POST', '/projects', { body: { title: 'x'.repeat(101) } })).status).toBe(422)
  expect((await k.call('A', 'POST', '/projects', { body: { title: 'Fund 4111111111111111' } })).json.error.code).toBe('E11')
  expect((await k.call('A', 'POST', '/projects', { body: { title: 'Sickle cell awareness campaign' } })).status).toBe(201)
  const again = await k.call('A', 'POST', '/projects', { body: { title: '  shecode.ai  PILOT ' } })
  expect(again.status).toBe(422); expect(again.json.error.message).toMatch(/already in use/)
  expect((await k.call('B', 'POST', '/projects', { body: { title: 'SheCode.ai pilot' } })).status).toBe(201) // another member may use the same name
})
test('rename, archive and restore need the current version', async () => {
  expect((await k.call('A', 'PATCH', `/projects/${pid}`, { body: { title: 'SheCode.ai cohort 2' } })).status).toBe(428)
  const renamed = await k.call('A', 'PATCH', `/projects/${pid}`, { body: { title: 'SheCode.ai cohort 2', purpose: '' }, version: 1 })
  expect(renamed.status).toBe(200); expect(renamed.json.data).toEqual({ id: pid, version: 2 })
  expect((await k.call('A', 'PATCH', `/projects/${pid}`, { body: { archived: true }, version: 1 })).status).toBe(412)
  expect((await k.call('A', 'PATCH', `/projects/${pid}`, { body: { archived: true }, version: 2 })).json.data.version).toBe(3)
  let row = (await k.call('A', 'GET', '/projects')).json.data.items.find((p: any) => p.id === pid)
  expect(row).toMatchObject({ title: 'SheCode.ai cohort 2', purpose: '', archived: true })
  expect((await k.call('A', 'PATCH', `/projects/${pid}`, { body: { archived: false }, version: 3 })).status).toBe(200)
  row = (await k.call('A', 'GET', '/projects')).json.data.items.find((p: any) => p.id === pid)
  expect(row.archived).toBe(false)
  const clash = await k.call('A', 'PATCH', `/projects/${pid}`, { body: { title: 'sickle cell awareness campaign' }, version: 4 })
  expect(clash.status).toBe(422)
})
test('another member cannot change it or learn that it exists', async () => {
  const r = await k.call('B', 'PATCH', `/projects/${pid}`, { body: { title: 'Mine now' }, version: 4 })
  const missing = await k.call('B', 'PATCH', '/projects/00000000-0000-4000-8000-00000000dead', { body: { title: 'Mine now' }, version: 4 })
  expect([r.status, r.json.error.code]).toEqual([404, 'E14']); expect(r.json.error).toEqual(missing.json.error)
})
test('the same create sent twice makes one project', async () => {
  const key = crypto.randomUUID(), body = { title: 'Kalmev school run' }
  const one = await k.call('A', 'POST', '/projects', { body, key }), two = await k.call('A', 'POST', '/projects', { body, key })
  expect(two.json.data).toEqual(one.json.data)
  expect((await k.owner.query(`select count(*)::int n from cue.projects where title='Kalmev school run'`))[0]).toEqual({ n: 1 })
})
