// Release 2E.2, migration 9: the member's own cards. Up to six, each account's own, written only through one function.
// Every name, number and organisation here is invented.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from '../service/kit.ts'

let k: any
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const set = (acc: string | null, cards: unknown) => as(acc, 'select cue.set_own_cards($1::jsonb)', [JSON.stringify(cards)])
const rows = (acc: string) => k.owner.query(`select id, position, label, display_name as name, role_title as role, organisation as org, phone1, phone2, email, website, city, colour, hidden from cue.own_cards where owner_id = $1 order by position`, [acc])
const card = (o: any = {}) => ({ label: 'Harbour', displayName: 'Ngozi Adeyemi', roleTitle: 'Managing Director', organisation: 'Harbour Logistics', phone1: '+2348005550142', phone2: null, email: 'ngozi@harbour.example', website: 'harbour.example', city: 'Lagos', colour: 'violet', hidden: [], ...o })

beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('cards are stored in the order given, and setting again replaces the set but keeps a card’s id', async () => {
  await set(A, [card(), card({ label: 'Farm', organisation: 'Brightfield Farms', roleTitle: 'Founder', colour: 'green', phone2: '+2348005550177', hidden: ['city', 'phone2'] })])
  const first = await rows(A)
  expect(first.map((r: any) => [r.position, r.label, r.org, r.colour, r.phone2, r.hidden])).toEqual([[1, 'Harbour', 'Harbour Logistics', 'violet', null, []], [2, 'Farm', 'Brightfield Farms', 'green', '+2348005550177', ['city', 'phone2']]])
  // the second card becomes the main one, and a third is added: the two kept cards keep their ids
  await set(A, [{ ...card({ label: 'Farm', organisation: 'Brightfield Farms', colour: 'green' }), id: first[1].id }, { ...card(), id: first[0].id }, card({ label: 'Guild', organisation: 'Lagos Makers Guild', colour: 'coral' })])
  const next = await rows(A)
  expect(next.map((r: any) => r.label)).toEqual(['Farm', 'Harbour', 'Guild'])
  expect([next[0].id, next[1].id]).toEqual([first[1].id, first[0].id]); expect(next[2].id).not.toBe(first[0].id)
  await set(A, []); expect(await rows(A)).toEqual([])
})
test('the database refuses what the design forbids', async () => {
  const bad = [
    Array.from({ length: 7 }, (_, i) => card({ label: 'C' + i })),                              // more than six
    [card({ displayName: '' })], [card({ displayName: 'x'.repeat(121) })], [card({ label: 'x'.repeat(41) })],
    [card({ roleTitle: 'x'.repeat(161) })], [card({ organisation: 'x'.repeat(161) })], [card({ website: 'x'.repeat(241) })], [card({ city: 'x'.repeat(81) })],
    [card({ phone1: '08005550142' })], [card({ phone2: '+12' })], [card({ email: 'not-an-email' })], [card({ email: 'Ngozi@Harbour.example' })],
    [card({ colour: 'pink' })], [card({ hidden: ['name'] })], [card({ hidden: ['salary'] })], [card({ hidden: 'city' })],
    { not: 'a list' }, [['not a card']],
  ]
  for (const cards of bad) await expect(set(A, cards)).rejects.toThrow()
  expect(await rows(A)).toEqual([])
})
test('an id that belongs to another member’s card is not taken over: the card gets a new id', async () => {
  await set(A, [card()]); const mine = (await rows(A))[0].id
  await set(B, [{ ...card({ label: 'Other' }), id: mine }])
  expect((await rows(B))[0].id).not.toBe(mine); expect((await rows(A)).map((r: any) => [r.id, r.label])).toEqual([[mine, 'Harbour']])
  await set(A, []); await set(B, [])
})
test('only the member can set or see their cards, and the service login cannot write the table directly', async () => {
  await set(A, [card()])
  await expect(set(null, [card()])).rejects.toThrow(/no account/)
  expect(await as(B, 'select * from own_cards')).toEqual([]); expect((await as(A, 'select label from own_cards')).length).toBe(1)
  await set(B, [card({ label: 'Mine' })]); await set(B, [])                                   // another member's set leaves the first member's cards alone
  expect((await rows(A)).map((r: any) => r.label)).toEqual(['Harbour'])
  await expect(as(A, `insert into own_cards(id, owner_id, position, display_name, colour) values(gen_random_uuid(), $1::uuid, 2, 'X', 'ink')`, [A])).rejects.toThrow(/permission/)
  await expect(as(A, `update own_cards set display_name = 'Y'`)).rejects.toThrow(/permission/)
  await expect(as(A, `delete from own_cards`)).rejects.toThrow(/permission/)
  const fn = await k.owner.query(`select p.prosecdef, p.proconfig, has_function_privilege('cue_service', p.oid, 'execute') svc, has_function_privilege('public', p.oid, 'execute') pub from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'cue' and p.proname = 'set_own_cards'`)
  expect(fn).toEqual([{ prosecdef: true, proconfig: ['search_path=pg_catalog, pg_temp'], svc: true, pub: false }])
  const tbl = await k.owner.query(`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'cue.own_cards'::regclass`)
  expect(tbl).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }])
})
test('a member’s cards go when their account is deleted', async () => {
  await set(B, [card(), card({ label: 'Two' })])
  await as(B, 'select cue.erase_account()')
  expect((await k.owner.query('select count(*)::int n from cue.own_cards where owner_id = $1', [B]))[0].n).toBe(0)
  expect((await rows(A)).length).toBe(1)
})
test('six cards are kept, each with its place in the order', async () => {
  await set(A, Array.from({ length: 6 }, (_, i) => card({ label: 'Card ' + (i + 1) })))
  expect((await rows(A)).map((r: any) => [r.position, r.label])).toEqual([[1, 'Card 1'], [2, 'Card 2'], [3, 'Card 3'], [4, 'Card 4'], [5, 'Card 5'], [6, 'Card 6']])
})
