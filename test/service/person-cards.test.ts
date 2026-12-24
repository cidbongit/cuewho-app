// Release 2E.3: a contact with more than one card. Checked by calling the service directly. Invented people.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit } from './kit.ts'

let k: any
const code = (r: any) => [r.status, r.json.error?.code]
const add = async (as: string, body: any) => (await k.call(as, 'POST', '/people', { body: { noticeRef: 'n', keepSeparate: true, ...body } })).json.data.id as string
const read = async (as: string, pid: string) => (await k.call(as, 'GET', '/people/' + pid)).json.data?.person
const card = (o: any = {}) => ({ roleTitle: 'Founder', organisation: 'Brightfield Farms', website: 'brightfield.example', workAddress: '4 Ring Road, Ibadan', city: 'Ibadan', phones: ['+2348005550177'], emails: ['Ngozi@Brightfield.example'], ...o })
async function setCards(as: string, pid: string, otherCards: unknown, o: { version?: number } = {}) {
  return k.call(as, 'PATCH', '/people/' + pid, { version: o.version ?? (await read(as, pid))?.version ?? 1, body: { otherCards } })
}
beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('a contact starts with no other cards; two are added and read back in order, each with its id', async () => {
  const p = await add('A', { displayName: 'Ngozi Adeyemi', organisation: 'Harbour Logistics', roleTitle: 'Managing Director' })
  expect((await read('A', p)).otherCards).toEqual([])
  const was = (await read('A', p)).version
  const r = await setCards('A', p, [card(), { organisation: 'Lagos Makers Guild', roleTitle: 'Board Member' }])
  expect(r.status).toBe(200); expect(r.json.data).toEqual({ id: p, version: was + 1 })
  const got = await read('A', p)
  expect(got).toMatchObject({ organisation: 'Harbour Logistics', roleTitle: 'Managing Director' })                       // the main card is untouched
  expect(got.otherCards.map((c: any) => ({ ...c, id: typeof c.id }))).toEqual([
    { id: 'string', roleTitle: 'Founder', organisation: 'Brightfield Farms', website: 'brightfield.example', workAddress: '4 Ring Road, Ibadan', city: 'Ibadan', phones: ['+2348005550177'], emails: ['ngozi@brightfield.example'] },
    { id: 'string', roleTitle: 'Board Member', organisation: 'Lagos Makers Guild', website: '', workAddress: '', city: '', phones: [], emails: [] }])
  const list = (await k.call('A', 'GET', '/people?limit=500')).json.data.items.find((x: any) => x.id === p)
  expect(list.otherCards).toEqual(got.otherCards)
  // reorder and drop one, together with a change to the main card, in one save
  const again = await k.call('A', 'PATCH', '/people/' + p, { version: got.version, body: { roleTitle: 'Group MD', otherCards: [got.otherCards[1]] } })
  expect(again.status).toBe(200)
  const now = await read('A', p)
  expect(now.roleTitle).toBe('Group MD'); expect(now.otherCards.map((c: any) => [c.id, c.organisation])).toEqual([[got.otherCards[1].id, 'Lagos Makers Guild']])
})
test('what the design forbids is refused, naming the card, and nothing changes', async () => {
  const p = await add('A', { displayName: 'Bola Ige' }), before = await read('A', p)
  const bad: [unknown, RegExp][] = [
    [Array.from({ length: 6 }, (_, i) => card({ organisation: 'Org ' + i })), /up to 6 cards/],
    [[{ roleTitle: '', organisation: '' }], /^Card 2: Add a role, an organisation/], [[card({ organisation: 'x'.repeat(241) })], /^Card 2: Organisation is too long/],
    [[card({ website: 'javascript:alert(1)' })], /website such as example.org/], [[card({ phones: ['0800555'] })], /country code/], [[card({ phones: Array.from({ length: 7 }, (_, i) => '+234800555010' + i) })], /up to 6 phone numbers/],
    [[card({ emails: ['nope'] })], /Check the email/], [[card({ emails: ['a@example.test', 'A@example.test'] })], /listed twice/], [[card({ id: 'x' })], /^Card 2: Check the card/], [[card({ ownerId: 'x' })], /^Card 2: Check the card/],
    [['a card'], /^Card 2: Check the card/], [{ not: 'a list' }, /Check the cards/],
  ]
  for (const [cards, says] of bad) { const r = await setCards('A', p, cards); expect([r.status, r.json.error?.code, says.test(r.json.error?.message ?? ''), r.json.error?.message]).toEqual([422, 'E00', true, r.json.error?.message]) }
  expect(code(await setCards('A', p, [card({ organisation: 'My BVN is 22233344455' })]))).toEqual([422, 'E11'])
  expect(await read('A', p)).toEqual(before)
})
test('a stale copy is refused; another member can neither read nor set these cards', async () => {
  const p = await add('A', { displayName: 'Chidi Okeke' }), v = (await read('A', p)).version
  expect((await setCards('A', p, [card()], { version: v })).status).toBe(200)
  expect(code(await setCards('A', p, [], { version: v }))).toEqual([412, 'E15'])
  expect(code(await setCards('B', p, [], { version: v + 1 }))).toEqual([404, 'E14']); expect(code(await k.call('B', 'GET', '/people/' + p))).toEqual([404, 'E14'])
  expect((await read('A', p)).otherCards.length).toBe(1)
})
test('merging two contacts carries the other cards across; undo sends them back; more than six together is refused before anything changes', async () => {
  const keep = await add('A', { displayName: 'Kemi Ade', organisation: 'Keep Co' }), gone = await add('A', { displayName: 'Kemi A.', organisation: 'Gone Co' })
  await setCards('A', keep, [card({ organisation: 'Keep Two' })]); await setCards('A', gone, [card({ organisation: 'Gone Two' }), card({ organisation: 'Gone Three' })])
  const merge = async () => k.call('A', 'POST', `/people/${keep}/merge`, { version: (await read('A', keep)).version, body: { otherId: gone, otherVersion: (await read('A', gone)).version, phones: [], emails: [] } })
  const m = await merge(); expect(m.status).toBe(200)
  expect((await read('A', keep)).otherCards.map((c: any) => c.organisation)).toEqual(['Keep Two', 'Gone Two', 'Gone Three'])
  expect(code(await k.call('A', 'GET', '/people/' + gone))).toEqual([404, 'E14'])
  const u = await k.call('A', 'POST', `/merges/${m.json.data.mergeId}/undo`); expect(u.status).toBe(200)
  expect((await read('A', keep)).otherCards.map((c: any) => c.organisation)).toEqual(['Keep Two'])
  expect((await read('A', gone)).otherCards.map((c: any) => c.organisation)).toEqual(['Gone Two', 'Gone Three'])
  await setCards('A', keep, Array.from({ length: 4 }, (_, i) => card({ organisation: 'K' + i })))
  const full = await merge()
  expect(code(full)).toEqual([422, 'E00']); expect(full.json.error.message).toMatch(/more than six cards/)
  expect((await read('A', gone)).otherCards.length).toBe(2); expect((await read('A', keep)).otherCards.length).toBe(4)
})
test('the export carries every card of every contact, and the account is on the notice that covers saving to the phone', async () => {
  const p = await add('B', { displayName: 'Dayo Bello', organisation: 'First Co' }); await setCards('B', p, [card({ organisation: 'Second Co' })])
  const ticket = (await k.call('B', 'POST', '/export', { body: {} })).json.data.ticket
  const d = (await k.call('B', 'GET', '/export/' + ticket)).json.data
  expect(d.people.find((x: any) => x.id === p).otherCards.map((c: any) => c.organisation)).toEqual(['Second Co'])
  expect((await k.call('B', 'GET', '/account')).json.data).toMatchObject({ noticeVersion: 'founder-test-2027-04', noticeCurrent: true })
})
