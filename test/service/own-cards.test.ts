// Release 2E.2: the member's own cards. Every rule is checked by calling the service directly, as someone bypassing
// the app would. Every name, number and organisation here is invented.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from './kit.ts'

let k: any
const code = (r: any) => [r.status, r.json.error?.code]
const account = async (as: string) => (await k.call(as, 'GET', '/account')).json.data
const card = (o: any = {}) => ({ label: 'Harbour', displayName: 'Ngozi Adeyemi', roleTitle: 'Managing Director', organisation: 'Harbour Logistics', phones: ['+2348005550142'], email: 'ngozi@harbour.example', website: 'harbour.example', city: 'Lagos', colour: 'violet', hidden: [], ...o })
const farm = (o: any = {}) => card({ label: 'Farm', roleTitle: 'Founder', organisation: 'Brightfield Farms', phones: ['+2348005550177', '+2348005550178'], email: 'Ngozi@Brightfield.example', colour: 'green', hidden: ['city'], ...o })
async function save(as: string, cards: unknown, o: { version?: number | null; key?: string } = {}) {
  const version = o.version === undefined ? (await account(as)).version : o.version
  return k.call(as, 'POST', '/account/cards', { version, key: o.key, body: { cards } })
}
beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('an account starts with no cards and is told how many it may keep', async () => {
  expect(await account('A')).toMatchObject({ cards: [], maxCards: 6 })
})
test('two cards are saved and read back in order, the first the main one; the email is kept in small letters', async () => {
  const was = (await account('A')).version
  const r = await save('A', [card(), farm()])
  expect(r.status).toBe(200); expect(r.json.data).toEqual({ id: A, version: was + 1 })      // the answer carries no card: the screens read the account again
  const a = await account('A')
  expect(a.version).toBe(was + 1)
  expect(a.cards.map((c: any) => ({ ...c, id: typeof c.id }))).toEqual([
    { id: 'string', label: 'Harbour', displayName: 'Ngozi Adeyemi', roleTitle: 'Managing Director', organisation: 'Harbour Logistics', phones: ['+2348005550142'], email: 'ngozi@harbour.example', website: 'harbour.example', city: 'Lagos', colour: 'violet', hidden: [] },
    { id: 'string', label: 'Farm', displayName: 'Ngozi Adeyemi', roleTitle: 'Founder', organisation: 'Brightfield Farms', phones: ['+2348005550177', '+2348005550178'], email: 'ngozi@brightfield.example', website: 'harbour.example', city: 'Lagos', colour: 'green', hidden: ['city'] }])
})
test('reordering keeps each card’s id; leaving a card out removes it; a card with only a name is enough', async () => {
  const [one, two] = (await account('A')).cards
  await save('A', [{ ...two }, { ...one }, { displayName: 'Ngozi A.', colour: 'ink' }])
  const now = (await account('A')).cards
  expect(now.map((c: any) => c.id).slice(0, 2)).toEqual([two.id, one.id])
  expect(now[2]).toMatchObject({ label: '', displayName: 'Ngozi A.', roleTitle: '', organisation: '', phones: [], email: '', website: '', city: '', colour: 'ink', hidden: [] })
  await save('A', [{ ...one }]); expect((await account('A')).cards.map((c: any) => c.id)).toEqual([one.id])
})
test('sending the same save twice changes nothing the second time', async () => {
  const version = (await account('A')).version, key = crypto.randomUUID()
  const first = await save('A', [card(), farm()], { version, key }), again = await save('A', [card(), farm()], { version, key })
  expect(again.status).toBe(200); expect(again.json.data).toEqual(first.json.data)
  expect((await account('A')).version).toBe(version + 1)
})
test('a save from a stale copy is refused, and a save with no version at all', async () => {
  const version = (await account('A')).version
  expect((await save('A', [card()], { version })).status).toBe(200)
  expect(code(await save('A', [farm()], { version }))).toEqual([412, 'E15'])
  expect(code(await save('A', [farm()], { version: null }))).toEqual([428, 'E15'])
  expect((await account('A')).cards.map((c: any) => c.label)).toEqual(['Harbour'])
})
test('what the design forbids is refused, naming the card, and nothing is saved', async () => {
  const before = await account('A')
  const bad: [unknown, RegExp][] = [
    [Array.from({ length: 7 }, () => card()), /up to 6 cards/],
    [[card(), card({ displayName: '' })], /^Card 2: Name is needed/], [[card({ displayName: 'x'.repeat(121) })], /^Card 1: Name is too long/],
    [[card({ label: 'x'.repeat(41) })], /^Card 1: Label is too long/], [[card({ roleTitle: 'x'.repeat(161) })], /Role is too long/], [[card({ organisation: 'x'.repeat(161) })], /Organisation is too long/],
    [[card({ city: 'x'.repeat(81) })], /City is too long/], [[card({ website: 'x'.repeat(241) })], /Website is too long/],
    [[card({ website: 'javascript:alert(1)' })], /website such as example.org/], [[card({ website: 'my site.example' })], /website such as example.org/],
    [[card({ phones: ['08005550142'] })], /country code/], [[card({ phones: ['+2348005550142', '+2348005550143', '+2348005550144'] })], /up to 2 phone numbers/],
    [[card({ phones: ['+2348005550142', '+2348005550142'] })], /listed twice/], [[card({ phones: '+2348005550142' })], /Check the phone numbers/],
    [[card({ email: 'not-an-email' })], /Check the email/], [[card({ colour: 'pink' })], /colour/], [[card({ colour: undefined })], /colour/],
    [[card({ hidden: ['name'] })], /Check which lines/], [[card({ hidden: 'city' })], /Check which lines/], [[card({ hidden: ['city', 'city'] })], /Check which lines/],
    [[card({ id: 'not-an-id' })], /^Card 1: Check the card/], [[card({ photo: 'x' })], /^Card 1: Check the card/], [[card({ ownerId: B })], /^Card 1: Check the card/],
    [['a card'], /^Card 1: Check the card/], [{ not: 'a list' }, /Check the cards/], [undefined, /Check the cards/],
  ]
  for (const [cards, says] of bad) { const r = await save('A', cards); expect([r.status, r.json.error?.code, says.test(r.json.error?.message ?? ''), r.json.error?.message]).toEqual([422, 'E00', true, r.json.error?.message]) }
  const extra = await k.call('A', 'POST', '/account/cards', { version: before.version, body: { cards: [card()], displayName: 'X' } })
  expect(code(extra)).toEqual([422, 'E00'])
  expect(code(await save('A', [card({ organisation: 'My BVN is 22233344455' })]))).toEqual([422, 'E11'])
  expect(await account('A')).toEqual(before)
})
test('a card is saved only after the current notice is accepted', async () => {
  await k.owner.query(`update cue.accounts set notice_version = 'founder-test-2027-02' where id = $1`, [B])
  expect(code(await save('B', [card()]))).toEqual([409, 'E19'])
  expect((await account('B')).cards).toEqual([])
  await k.call('B', 'POST', '/account/notice', { body: { noticeVersion: 'founder-test-2027-03' } })
  expect((await save('B', [card({ label: 'B’s card' })])).status).toBe(200)
})
test('each member has their own cards: neither reads nor changes the other’s, even by naming a card’s id', async () => {
  const mine = (await account('A')).cards
  expect((await account('B')).cards.map((c: any) => c.label)).toEqual(['B’s card'])
  await save('B', [{ ...card({ label: 'Taken?' }), id: mine[0].id }])
  expect((await account('B')).cards[0].id).not.toBe(mine[0].id)
  expect((await account('A')).cards).toEqual(mine)
})
test('without a sign-in, and without an account, there is nothing to save to', async () => {
  expect(code(await k.call(null, 'POST', '/account/cards', { version: 1, body: { cards: [] } }))).toEqual([401, 'E13'])
  const bare = await kit({ accounts: false })
  expect(code(await bare.call('A', 'POST', '/account/cards', { version: 1, body: { cards: [] } }))).toEqual([403, 'E14']) // the pipeline's answer for a sign-in with no account
  await bare.close()
})
test('the logs name the route and nothing from a card', async () => {
  await save('A', [card({ organisation: 'Quietwater Holdings' })])
  const lines = JSON.stringify(k.logs)
  expect(lines).toContain('account.cards'); expect(lines).not.toMatch(/Quietwater|Ngozi|5550142|harbour/)
})
test('the export lists the member’s own cards, and only theirs', async () => {
  await save('A', [card(), farm()])
  const ticket = (await k.call('A', 'POST', '/export', { body: {} })).json.data.ticket
  const d = (await k.call('A', 'GET', '/export/' + ticket)).json.data
  expect(d.myCards.map((c: any) => [c.label, c.organisation, c.phones, c.hidden])).toEqual([['Harbour', 'Harbour Logistics', ['+2348005550142'], []], ['Farm', 'Brightfield Farms', ['+2348005550177', '+2348005550178'], ['city']]])
  expect(d.readme).toContain('myCards')
  const tb = (await k.call('B', 'POST', '/export', { body: {} })).json.data.ticket
  expect((await k.call('B', 'GET', '/export/' + tb)).json.data.myCards.map((c: any) => c.label)).toEqual(['Taken?'])
})
test('six cards are saved and read back', async () => {
  const r = await save('A', Array.from({ length: 6 }, (_, i) => card({ organisation: 'Business ' + (i + 1) })))
  expect([r.status, r.json.error?.message]).toEqual([200, undefined])
  expect((await account('A')).cards.map((c: any) => c.organisation)).toEqual([1, 2, 3, 4, 5, 6].map(i => 'Business ' + i))
})
test('the receipt kept for a save holds nothing from a card', async () => {
  await save('A', [card({ organisation: 'Stillwater Trading' })])
  const kept = JSON.stringify(await k.owner.query(`select result from cue.operations where command = 'account.cards'`))
  expect(kept).toContain('"version"'); expect(kept).not.toMatch(/Stillwater|Ngozi|5550142|harbour|Brightfield/)
})
