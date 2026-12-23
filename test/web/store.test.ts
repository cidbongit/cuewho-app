import { test, expect } from 'vitest'
import { createServiceStore } from '../../web/src/store.js'
import { StoreError } from '../../web/src/plan.js'

const ada = { id: 'P', v: 4, name: 'Ada Obi', tie: 1, state: 'Active' }
const empty = (): any => ({ user: { name: 'Felix', remind: true, v: 1 }, people: [{ ...ada }], facts: [], links: [], tasks: [], events: [], projects: [], runs: [], intros: [] })
/** A save that creates a promise and a confirmed offer for Ada; the screen's made-up ids differ on every attempt. */
const change = (n: string, summary = 'Send the rate card') => { const a = empty()
  a.tasks.push({ id: 'task-' + n, pid: 'P', summary, side: 'Mine', type: 'Promise', status: 'Open', due: '', tags: [] })
  a.facts.push({ id: 'fact-' + n, pid: 'P', body: 'Offered studio time', kind: 'Offer', date: '2026-12-20', tags: ['studio'], match: true }); return a }
function fake(failAt: number[] = []) {
  const calls: Array<{ path: string; key: string; body: any }> = []; let n = 0
  const api = { request: async (method: string, path: string, o: any = {}) => {
    calls.push({ path: method + ' ' + path, key: o.key, body: o.body }); n++
    if (failAt.includes(n)) throw new StoreError('E12', 'no answer', true)
    if (path === '/capture') return { task: { id: 'srv-task', version: 1 } }
    if (path === '/facts') return { id: 'srv-fact', version: 1 }
    return { id: 'srv-fact', version: 2 }
  } }
  return { store: createServiceStore(api), calls }
}

test('ids the screen made up are swapped for the service’s ids as they are created', async () => {
  const { store, calls } = fake()
  const r = await store.save(empty(), change('a'), {})
  expect(calls.map(c => c.path)).toEqual(['POST /capture', 'POST /facts', 'PATCH /facts/srv-fact'])
  expect(Object.fromEntries(r.ids)).toEqual({ 'task-a': 'srv-task', 'fact-a': 'srv-fact' }); expect(r.touched).toEqual(['P'])
})
test('a retry reuses every one-time key, although the screen’s made-up ids are new each time', async () => {
  const { store, calls } = fake([2])
  await expect(store.save(empty(), change('a'), {})).rejects.toMatchObject({ code: 'E12' })
  await store.save(empty(), change('b'), {})
  const first = calls.slice(0, 2), second = calls.slice(2)
  expect(second.map(c => c.path)).toEqual(['POST /capture', 'POST /facts', 'PATCH /facts/srv-fact'])
  expect(second[0].key).toBe(first[0].key); expect(second[1].key).toBe(first[1].key)
  expect(new Set(second.map(c => c.key)).size).toBe(3)
})
test('after a failure, an edited step gets a new key and the untouched steps keep theirs', async () => {
  const { store, calls } = fake([2])
  await expect(store.save(empty(), change('a'), {})).rejects.toThrow()
  await store.save(empty(), change('b', 'Send the NEW rate card'), {})
  expect(calls[2].key).not.toBe(calls[0].key) // the capture changed
  expect(calls[3].key).toBe(calls[1].key)     // the offer did not
})
test('once a save has gone through, doing the same thing again is a new save', async () => {
  const { store, calls } = fake()
  await store.save(empty(), change('a'), {}); await store.save(empty(), change('b'), {})
  expect(calls[3].key).not.toBe(calls[0].key)
})
test('a change that cannot be stored sends nothing', async () => {
  const { store, calls } = fake(); const a = empty(); a.people[0].website = 'https://x.example'
  await expect(store.save(empty(), a, {})).rejects.toThrow(/not available/); expect(calls).toEqual([])
})
