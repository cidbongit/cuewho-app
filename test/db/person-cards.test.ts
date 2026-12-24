// Release 2E.3, migration 10: a contact's other cards. The main card stays on the person row; up to five more are
// kept here, each owner's own, written only through functions. Every name and number here is invented.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A, B } from '../service/kit.ts'

let k: any
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const set = (acc: string | null, pid: string, cards: unknown) => as(acc, 'select cue.set_person_cards($1::uuid, $2::jsonb)', [pid, JSON.stringify(cards)])
const rows = (pid: string) => k.owner.query(`select id, role_title as role, organisation as org, website, work_address as address, city, phones, emails, came_from from cue.person_cards where person_id = $1 order by position, created_at, id`, [pid])
async function person(acc: string, name: string) { const id = crypto.randomUUID(); await as(acc, `insert into people(id, owner_id, display_name, notice_ref) values($1::uuid, $2::uuid, $3, 'n')`, [id, acc, name]); return id }
const card = (o: any = {}) => ({ roleTitle: 'Founder', organisation: 'Brightfield Farms', website: 'brightfield.example', workAddress: '4 Ring Road, Ibadan', city: 'Ibadan', phones: ['+2348005550177'], emails: ['ngozi@brightfield.example'], ...o })

beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('other cards are stored in order; setting again replaces them and keeps a card’s id', async () => {
  const p = await person(A, 'Ngozi Adeyemi')
  await set(A, p, [card(), card({ organisation: 'Lagos Makers Guild', roleTitle: 'Board Member', website: '', workAddress: '', city: '', phones: [], emails: [] })])
  const first = await rows(p)
  expect(first.map((r: any) => [r.role, r.org, r.website, r.address, r.city, r.phones, r.emails])).toEqual([
    ['Founder', 'Brightfield Farms', 'brightfield.example', '4 Ring Road, Ibadan', 'Ibadan', ['+2348005550177'], ['ngozi@brightfield.example']],
    ['Board Member', 'Lagos Makers Guild', null, null, null, [], []]])
  await set(A, p, [{ ...card({ organisation: 'Lagos Makers Guild', roleTitle: 'Chair' }), id: first[1].id }, { ...card(), id: first[0].id }])
  const next = await rows(p)
  expect(next.map((r: any) => [r.id, r.role])).toEqual([[first[1].id, 'Chair'], [first[0].id, 'Founder']])
  await set(A, p, []); expect(await rows(p)).toEqual([])
})
test('the database refuses what the design forbids', async () => {
  const p = await person(A, 'Bola')
  const bad = [
    Array.from({ length: 6 }, (_, i) => card({ organisation: 'Org ' + i })),        // the main card and five more is the most
    [card({ roleTitle: '', organisation: '', website: '', workAddress: '', city: '', phones: [], emails: [] })],   // an empty card
    [card({ organisation: 'x'.repeat(241) })], [card({ roleTitle: 'x'.repeat(241) })], [card({ workAddress: 'x'.repeat(241) })], [card({ website: 'has space.example' })],
    [card({ phones: ['08005550177'] })], [card({ phones: Array.from({ length: 7 }, (_, i) => '+234800555010' + i) })],
    [card({ emails: ['not-an-email'] })], [card({ emails: ['Ngozi@Brightfield.example'] })], [card({ emails: Array.from({ length: 5 }, (_, i) => `a${i}@example.test`) })],
    [card({ phones: 'x' })], { not: 'a list' }, ['not a card'],
  ]
  for (const cards of bad) await expect(set(A, p, cards)).rejects.toThrow()
  expect(await rows(p)).toEqual([])
})
test('only the owner sets or sees a contact’s cards; an id from another contact is not taken over; the service login cannot write the table', async () => {
  const p = await person(A, 'Chidi'), q = await person(A, 'Dayo'), other = await person(B, 'Efe')
  await set(A, p, [card()]); const mine = (await rows(p))[0].id
  await expect(set(B, p, [card()])).rejects.toThrow(/no such person/); await expect(set(null, p, [])).rejects.toThrow(/no account/)
  await set(A, q, [{ ...card({ organisation: 'Second' }), id: mine }]); await set(B, other, [{ ...card({ organisation: 'Third' }), id: mine }])
  expect((await rows(q))[0].id).not.toBe(mine); expect((await rows(other))[0].id).not.toBe(mine); expect((await rows(p)).map((r: any) => [r.id, r.org])).toEqual([[mine, 'Brightfield Farms']])
  expect((await as(B, 'select organisation from person_cards')).map((r: any) => r.organisation)).toEqual(['Third'])
  await expect(as(A, `insert into person_cards(id, owner_id, person_id, organisation) values(gen_random_uuid(), $1::uuid, $2::uuid, 'X')`, [A, p])).rejects.toThrow(/permission/)
  await expect(as(A, `update person_cards set organisation = 'Y'`)).rejects.toThrow(/permission/)
  await expect(as(A, `delete from person_cards`)).rejects.toThrow(/permission/)
  const fns = await k.owner.query(`select p.proname, p.prosecdef, p.proconfig, has_function_privilege('cue_service', p.oid, 'execute') svc, has_function_privilege('public', p.oid, 'execute') pub from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'cue' and p.proname in ('set_person_cards','move_person_cards','return_person_cards') order by 1`)
  expect(fns.map((f: any) => [f.proname, f.prosecdef, f.proconfig, f.svc, f.pub])).toEqual(['move_person_cards', 'return_person_cards', 'set_person_cards'].map(n => [n, true, ['search_path=pg_catalog, pg_temp'], true, false]))
  expect(await k.owner.query(`select relrowsecurity, relforcerowsecurity from pg_class where oid = 'cue.person_cards'::regclass`)).toEqual([{ relrowsecurity: true, relforcerowsecurity: true }])
})
test('for a merge, one contact’s cards move to the other and can be moved back; more than five together is refused', async () => {
  const keep = await person(A, 'Kemi Ade'), gone = await person(A, 'Kemi A.'), bs = await person(B, 'Other')
  await set(A, keep, [card({ organisation: 'Keep One' })]); await set(A, gone, [card({ organisation: 'Gone One' }), card({ organisation: 'Gone Two' })])
  await expect(as(B, 'select cue.move_person_cards($1::uuid, $2::uuid)', [gone, bs])).rejects.toThrow(/no such person/)
  expect((await as(A, 'select cue.move_person_cards($1::uuid, $2::uuid) as n', [gone, keep]))[0].n).toBe(2)
  expect((await rows(keep)).map((r: any) => [r.org, r.came_from])).toEqual([['Keep One', null], ['Gone One', gone], ['Gone Two', gone]]); expect(await rows(gone)).toEqual([])
  expect((await as(A, 'select cue.return_person_cards($1::uuid, $2::uuid) as n', [keep, gone]))[0].n).toBe(2)
  expect((await rows(gone)).map((r: any) => [r.org, r.came_from])).toEqual([['Gone One', null], ['Gone Two', null]]); expect((await rows(keep)).map((r: any) => r.org)).toEqual(['Keep One'])
  await set(A, keep, Array.from({ length: 4 }, (_, i) => card({ organisation: 'K' + i })))
  await expect(as(A, 'select cue.move_person_cards($1::uuid, $2::uuid)', [gone, keep])).rejects.toThrow(/too many cards/)
  expect((await rows(gone)).length).toBe(2); expect((await rows(keep)).length).toBe(4)
})
test('a contact’s cards go when the contact is deleted, and when the account is', async () => {
  const p = await person(B, 'Femi'), q = await person(B, 'Gbenga')
  await set(B, p, [card()]); await set(B, q, [card({ organisation: 'Stays' })])
  await as(B, 'select cue.erase_record($1, $2::uuid)', ['person', p])
  expect(await rows(p)).toEqual([]); expect((await rows(q)).length).toBe(1)
  await as(B, 'select cue.erase_account()')
  expect((await k.owner.query('select count(*)::int n from cue.person_cards where owner_id = $1', [B]))[0].n).toBe(0)
})
