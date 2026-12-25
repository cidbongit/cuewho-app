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
  const { store, calls } = fake(); const a = empty(); a.people[0].nickname = 'Bisi'
  await expect(store.save(empty(), a, {})).rejects.toThrow(/not available/); expect(calls).toEqual([])
})

// Release 1C: deleting.
function eraser(failAt: number[] = [], code = 'ABCD-1234') {
  const calls: Array<{ path: string; key: string; body: any }> = []; let n = 0
  const api = { request: async (method: string, path: string, o: any = {}) => {
    calls.push({ path: method + ' ' + path, key: o.key, body: o.body }); n++
    if (failAt.includes(n)) throw new StoreError('E12', 'no answer', true)
    if (path === '/erase') return { receipt: 'r', code, kind: o.body.kind, id: o.body.id }
    if (path === '/account/erase') return { receipt: 'r', code }
    if (path === '/account') return { id: 'me', displayName: 'Felix', timezone: 'Africa/Lagos', reminders: true, version: 1 }
    return { items: [] }
  } }
  return { store: createServiceStore(api), calls }
}
test('a deletion returns the service’s receipt and asks for a full re-read, which refresh then does', async () => {
  const { store, calls } = eraser(), before = empty(), after = empty(); after.people = []
  const r = await store.save(before, after, {})
  expect(calls.map(c => [c.path, c.body])).toEqual([['POST /erase', { kind: 'person', id: 'P' }]])
  expect(r.receipts).toEqual(['ABCD-1234']); expect(r.reload).toBe(true)
  const db = empty(); await store.refresh(db, r)
  expect(db.people).toEqual([]) // everything was read again from the service, which no longer has the person
  expect(calls.map(c => c.path)).toContain('GET /people?limit=500')
})
test('a deletion retried after a lost answer uses the same one-time key, so the receipt is the same one', async () => {
  const { store, calls } = eraser([1]), before = empty(), after = empty(); after.people = []
  await expect(store.save(before, after, {})).rejects.toThrow()
  await store.save(before, after, {})
  expect(calls.length).toBe(2); expect(calls[0].key).toBeTruthy(); expect(calls[1].key).toBe(calls[0].key)
})
test('deleting the account sends the confirmation word with a one-time key and returns the receipt', async () => {
  const { store, calls } = eraser()
  expect(await store.eraseAccount()).toBe('ABCD-1234')
  expect(calls.map(c => [c.path, c.body])).toEqual([['POST /account/erase', { confirm: 'DELETE' }]]); expect(calls[0].key).toMatch(/^[0-9a-f-]{36}$/)
})

// Release 2B
test('a photo is fetched once from the service and shown as a picture address; signing out forgets it', async () => {
  const calls: string[] = []
  const api = { request: async (method: string, path: string) => { calls.push(method + ' ' + path); if (path === '/photos/f1') return { id: 'f1', kind: 'selfie', width: 320, height: 240, jpeg: '/9j/AAAA' }; throw Object.assign(new Error('Not found'), { code: 'E14' }) } }
  const store = createServiceStore(api as any)
  expect(await store.photo('f1')).toBe('data:image/jpeg;base64,/9j/AAAA')
  expect(await store.photo('f1')).toBe('data:image/jpeg;base64,/9j/AAAA')
  expect(calls).toEqual(['GET /photos/f1'])
  await expect(store.photo('nope')).rejects.toThrow()
  await expect(store.photo('nope')).rejects.toThrow() // a failure is not remembered
  store.forgetPhotos(); await store.photo('f1')
  expect(calls).toEqual(['GET /photos/f1', 'GET /photos/nope', 'GET /photos/nope', 'GET /photos/f1'])
})
test('the member’s settings say whether photos are on and whether the current notice is accepted; accepting it is one request', async () => {
  const calls: any[] = []
  let account: any = { id: 'a', displayName: 'Felix', timezone: 'Africa/Lagos', reminders: true, version: 1, photos: true, noticeCurrent: false, noticeVersion: 'founder-test-2026-12' }
  const api = { request: async (method: string, path: string, o: any = {}) => {
    calls.push([method, path, o.body ?? null, !!o.key])
    if (path === '/account/notice') { account = { ...account, noticeCurrent: true, noticeVersion: o.body.noticeVersion }; return { noticeVersion: o.body.noticeVersion, noticeCurrent: true, version: 1 } }
    if (path === '/account') return account
    return { items: [], next: null }
  } }
  const store = createServiceStore(api as any), db: any = {}
  await store.loadAll(db)
  expect(db.user).toMatchObject({ photos: true, noticeCurrent: false })
  await store.acceptNotice('founder-test-2027-05')
  expect(calls.find(c => c[1] === '/account/notice')).toEqual(['POST', '/account/notice', { noticeVersion: 'founder-test-2027-05' }, true])
})
test('after anything is deleted, pictures fetched earlier are dropped from memory', async () => {
  const calls: string[] = []
  const api = { request: async (method: string, path: string) => { calls.push(method + ' ' + path); if (path.startsWith('/photos/')) return { jpeg: '/9j/AAAA' }; if (path === '/erase') return { code: 'AB12-CD34' }; return { items: [], next: null } } }
  const store = createServiceStore(api as any)
  const before: any = { user: {}, people: [{ id: 'P', v: 1, name: 'Ada', state: 'Active', cards: [{ id: 'f1', side: 1 }] }], facts: [], links: [], tasks: [], events: [], projects: [], runs: [], intros: [] }
  const after = JSON.parse(JSON.stringify(before)); after.people[0].cards = []
  await store.photo('f1'); await store.save(before, after, {}); await store.photo('f1')
  expect(calls.filter(c => c === 'GET /photos/f1')).toHaveLength(2)
})

test('the member’s settings say whether merges can be undone; a merge hands back its receipt and asks for everything to be read again', async () => {
  const calls: any[] = []
  let account: any = { id: 'a', displayName: 'Felix', timezone: 'Africa/Lagos', reminders: true, version: 1, photos: true, noticeCurrent: true, cardColour: 'violet' }
  const api = { request: async (method: string, path: string, o: any = {}) => {
    calls.push([method, path, o.version ?? null])
    if (path === '/account') return account
    if (path === '/people/P/merge') return { id: 'P', version: 5, mergeId: 'M1', code: 'ABCD-1234', undoUntil: '2027-01-23T10:00:00Z' }
    return { items: [], next: null }
  } }
  const store = createServiceStore(api as any), db: any = {}
  await store.loadAll(db); expect(db.user.merge).toBe(false)             // a service from before release 2D.2
  account = { ...account, undoDays: 30 }; await store.loadAll(db); expect(db.user).toMatchObject({ merge: true, undoDays: 30 })
  const before = { people: [{ id: 'P', v: 4, name: 'Ada' }, { id: 'Q', v: 2, name: 'Ada O.' }] }
  const after = { people: [{ id: 'P', v: 4, name: 'Ada' }], merging: { keep: 'P', v: 4, body: { otherId: 'Q', otherVersion: 2, phones: [], emails: [] } } }
  const result = await store.save(before as any, after as any, {})
  expect(result).toMatchObject({ receipts: ['ABCD-1234'], reload: true })
  expect(calls.at(-1)).toEqual(['POST', '/people/P/merge', 4])
})

test('when everything is read twice at once, the later reading is the one that stands, however slowly the earlier one arrives', async () => {
  let n = 0; const waits: (() => void)[] = []
  const api = { request: async (_m: string, path: string) => {
    const turn = path === '/account' ? ++n : n
    if (path === '/account') return { id: 'a', displayName: 'Felix', version: 1 }
    if (path.startsWith('/people') && turn === 1) await new Promise<void>(ok => waits.push(ok)) // the first reading is slow
    if (path.startsWith('/people')) return { items: [{ id: turn === 1 ? 'old' : 'new', version: 1, displayName: turn === 1 ? 'Before' : 'After', state: 'active', createdAt: '2026-12-24T10:00:00Z' }], next: null }
    return { items: [], next: null }
  } }
  const store = createServiceStore(api as any), db: any = {}
  const first = store.loadAll(db); await new Promise(r => setTimeout(r, 5))
  await store.loadAll(db); expect(db.people.map((p: any) => p.name)).toEqual(['After'])
  waits.forEach(ok => ok()); await first
  expect(db.people.map((p: any) => p.name)).toEqual(['After'])
})
test('a merge hands the screens the id of the merge, so the receipt can offer to undo it at once', async () => {
  const api = { request: async (_m: string, path: string) => path === '/people/P/merge' ? { id: 'P', version: 5, mergeId: 'M1', code: 'ABCD-1234' } : { items: [], next: null } }
  const store = createServiceStore(api as any)
  const result = await store.save({ people: [] } as any, { people: [], merging: { keep: 'P', v: 4, body: { otherId: 'Q', otherVersion: 2, phones: [], emails: [] } } } as any, {})
  expect(result.made).toMatchObject({ mergeId: 'M1' })
})

// Release 2E.2: the member's own cards arrive with the account.
test('the member’s own cards are read with the account, as copies, and a service from before them is recognised', async () => {
  const card = { id: 'c1', label: 'Harbour', displayName: 'Ngozi Adeyemi', roleTitle: '', organisation: 'Harbour Logistics', phones: ['+2348005550142'], email: '', website: '', city: '', colour: 'violet', hidden: [] }
  let account: any = { id: 'a', displayName: 'Felix', timezone: 'Africa/Lagos', reminders: true, version: 1, photos: true, noticeCurrent: true, cardColour: 'violet', undoDays: 30 }
  const sent: any[] = []
  const api = { request: async (method: string, path: string, o: any = {}) => {
    if (path === '/account') return account
    if (path === '/account/cards') { sent.push([method, o.version, o.body]); account = { ...account, version: 2, cards: o.body.cards.map((c: any, i: number) => ({ ...c, id: 'srv' + i })) }; return { id: 'a', version: 2, cards: account.cards } }
    return { items: [], next: null }
  } }
  const store = createServiceStore(api as any), db: any = {}
  await store.loadAll(db); expect(db.user).toMatchObject({ own: false, myCards: [], maxCards: 0 })      // a service from before release 2E.2
  account = { ...account, cards: [card], maxCards: 6 }; await store.loadAll(db)
  expect(db.user).toMatchObject({ own: true, maxCards: 6 }); expect(db.user.myCards).toEqual([card])
  db.user.myCards[0].phones.push('+2348005550199'); expect(account.cards[0].phones).toEqual(['+2348005550142'])      // a copy: editing on screen does not touch what was read
  const before = JSON.parse(JSON.stringify(db)); before.user.myCards = [card]
  const after = JSON.parse(JSON.stringify(before)); after.user.myCards = [{ ...card, id: 'local-1', label: 'New' }, card]
  const result = await store.save(before, after, {}); await store.refresh(db, result)
  expect(sent).toEqual([['POST', 1, { cards: [{ ...card, id: 'local-1', label: 'New' }, card] }]])
  expect(db.user.v).toBe(2); expect(db.user.myCards.map((c: any) => [c.id, c.label])).toEqual([['srv0', 'New'], ['srv1', 'Harbour']])
})
