import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit } from './kit.ts'
let k: Awaited<ReturnType<typeof kit>>, ada = '', bola = '', chidi = '', theirs = '', link = ''
const person = async (as: 'A' | 'B', displayName: string) => (await k.call(as, 'POST', '/people', { body: { displayName, noticeRef: 'Met in person' } })).json.data.id
beforeAll(async () => { k = await kit(); ada = await person('A', 'Ada Obi'); bola = await person('A', 'Bola Ige'); chidi = await person('A', 'Chidi Eze'); theirs = await person('B', 'Bisi Kola') })
afterAll(() => k.close())
const base = { relation: 'can_introduce', sourceNote: 'Ada said she can introduce Bola', observedOn: '2026-12-20' }
const code = async (body: object) => { const r = await k.call('A', 'POST', '/links', { body }); return r.status + ' ' + (r.json.error?.code ?? 'ok') }

test('a route between two of my people is saved', async () => {
  const r = await k.call('A', 'POST', '/links', { body: { ...base, viaId: ada, targetId: bola } })
  expect(r.status).toBe(201); expect(Object.keys(r.json.data).sort()).toEqual(['id', 'version']); link = r.json.data.id
  expect((await k.call('A', 'GET', '/people/' + bola)).json.data.links[0]).toMatchObject({ id: link, viaId: ada, targetId: bola, active: true })
})
test('a person cannot introduce themselves', async () => { expect(await code({ ...base, viaId: ada, targetId: ada })).toBe('422 E08') })
test('the same route twice is refused', async () => { expect(await code({ ...base, viaId: ada, targetId: bola })).toBe('422 E08') })
test('the reverse of an introduction route is refused', async () => { expect(await code({ ...base, viaId: bola, targetId: ada })).toBe('422 E08') })
test('a different relation between the same pair is allowed', async () => { expect(await code({ ...base, relation: 'worked_with', viaId: bola, targetId: ada })).toBe('201 ok') })
test('a route needs a note, a real past date and a known relation', async () => {
  expect(await code({ ...base, viaId: ada, targetId: chidi, sourceNote: '' })).toBe('422 E00')
  expect(await code({ ...base, viaId: ada, targetId: chidi, observedOn: '2026-12-24' })).toBe('422 E00')
  expect(await code({ ...base, viaId: ada, targetId: chidi, relation: 'friend' })).toBe('422 E00')
})
test('a route to another account’s person looks like a missing person', async () => {
  expect(await code({ ...base, viaId: ada, targetId: theirs })).toBe('404 E14')
  expect(await code({ ...base, viaId: theirs, targetId: ada })).toBe('404 E14')
})
test('a route can be switched off with the current version', async () => {
  const r = await k.call('A', 'PATCH', '/links/' + link, { version: 1, body: { active: false } })
  expect(r.json.data).toEqual({ id: link, version: 2, active: false })
  expect((await k.call('A', 'PATCH', '/links/' + link, { version: 1, body: { active: true } })).status).toBe(412)
  expect((await k.call('B', 'PATCH', '/links/' + link, { version: 2, body: { active: true } })).status).toBe(404)
})
test('the list shows only the caller’s routes', async () => {
  expect((await k.call('A', 'GET', '/links')).json.data.items.length).toBe(2)
  expect((await k.call('B', 'GET', '/links')).json.data.items).toEqual([])
})
