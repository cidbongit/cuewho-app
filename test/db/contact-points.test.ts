// Release 2D.1, migration 7: a person's phone numbers and emails, each owner's own, written only through one function.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { kit, A, B } from '../service/kit.ts'

let k: any
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const set = (acc: string | null, pid: string, points: unknown) => as(acc, 'select cue.set_contact_points($1::uuid, $2::jsonb)', [pid, JSON.stringify(points)])
const rows = (pid: string) => k.owner.query(`select kind, value, label, whatsapp, is_main as main, position from cue.contact_points where person_id = $1 order by kind, position`, [pid])
const uuid = () => crypto.randomUUID()
async function person(acc: string, name: string) { const id = uuid(); await as(acc, `insert into people(id, owner_id, display_name, notice_ref) values($1::uuid, $2::uuid, $3, 'n')`, [id, acc, name]); return id }
const phone = (value: string, o: any = {}) => ({ kind: 'phone', value, label: 'mobile', whatsapp: false, main: false, ...o })
const email = (value: string, o: any = {}) => ({ kind: 'email', value, main: false, ...o })

beforeAll(async () => { k = await kit() }, 60_000)
afterAll(() => k.close())

test('a set of numbers and emails is stored in order, and setting again replaces it', async () => {
  const p = await person(A, 'Ada')
  await set(A, p, [phone('+2348030000001', { main: true, whatsapp: true }), phone('+2348030000002', { label: 'office' }), email('ada@example.test', { main: true })])
  expect(await rows(p)).toEqual([
    { kind: 'email', value: 'ada@example.test', label: null, whatsapp: false, main: true, position: 3 },
    { kind: 'phone', value: '+2348030000001', label: 'mobile', whatsapp: true, main: true, position: 1 },
    { kind: 'phone', value: '+2348030000002', label: 'office', whatsapp: false, main: false, position: 2 }])
  await set(A, p, [phone('+2348030000009', { main: true })])
  expect((await rows(p)).map((r: any) => r.value)).toEqual(['+2348030000009'])
  await set(A, p, []); expect(await rows(p)).toEqual([])
})
test('the database refuses what the design forbids', async () => {
  const p = await person(A, 'Bola')
  const bad = [
    [phone('08030000001', { main: true })], [phone('+2348030000001', { label: 'fax', main: true })], [phone('+2348030000001', { label: null, main: true })],
    [phone('+2348030000001', { main: true }), phone('+2348030000002', { main: true })],            // two main numbers
    [phone('+2348030000001', { main: true }), phone('+2348030000001')],                             // the same number twice
    [email('not-an-email', { main: true })], [email('a@example.test', { main: true, whatsapp: true })], [email('a@example.test', { main: true, label: 'home' })],
    [email('A@example.test', { main: true }), email('a@example.test')],                             // the same address twice, whatever its capitals
    [{ kind: 'fax', value: '+2348030000001', main: true }],
    Array.from({ length: 7 }, (_, i) => phone('+234803000001' + i, { main: i === 0 })),             // more than six numbers
    Array.from({ length: 5 }, (_, i) => email(`a${i}@example.test`, { main: i === 0 })),            // more than four emails
    [phone('+2348030000001')],                                                                      // numbers, but none of them the main one
    { not: 'a list' },
  ]
  for (const points of bad) await expect(set(A, p, points)).rejects.toThrow()
  expect(await rows(p)).toEqual([])
})
test('only the owner can set or see a person’s numbers, and the service login cannot write the table directly', async () => {
  const p = await person(A, 'Chidi')
  await set(A, p, [phone('+2348030000003', { main: true })])
  await expect(set(B, p, [phone('+2348030000004', { main: true })])).rejects.toThrow()
  await expect(set(null, p, [])).rejects.toThrow()
  expect(await as(B, 'select * from contact_points')).toEqual([]); expect(await as(A, 'select value from contact_points where person_id = $1', [p])).toEqual([{ value: '+2348030000003' }])
  await expect(as(A, `insert into contact_points(id, owner_id, person_id, kind, value, label, is_main) values(gen_random_uuid(), $1::uuid, $2::uuid, 'phone', '+2348030000005', 'mobile', false)`, [A, p])).rejects.toThrow(/permission/)
  await expect(as(A, `update contact_points set value = '+2348030000006'`)).rejects.toThrow(/permission/)
  await expect(as(A, `delete from contact_points`)).rejects.toThrow(/permission/)
  expect((await rows(p)).map((r: any) => r.value)).toEqual(['+2348030000003'])
})
test('numbers go when the person is deleted, and when the account is', async () => {
  const p = await person(B, 'Dayo'), q = await person(B, 'Efe')
  await set(B, p, [phone('+2348030000007', { main: true })]); await set(B, q, [email('efe@example.test', { main: true })])
  await as(B, 'select cue.erase_record($1, $2::uuid)', ['person', p])
  expect(await rows(p)).toEqual([]); expect((await rows(q)).length).toBe(1)
  await as(B, 'select cue.erase_account()')
  expect((await k.owner.query('select count(*)::int n from cue.contact_points where owner_id = $1', [B]))[0].n).toBe(0)
})
test('the account carries a card colour: violet unless chosen, and only one of the five', async () => {
  expect((await k.owner.query('select card_colour from cue.accounts where id = $1', [A]))[0].card_colour).toBe('violet')
  await as(A, `update accounts set card_colour = 'green' where id = $1::uuid`, [A])
  await expect(as(A, `update accounts set card_colour = 'pink' where id = $1::uuid`, [A])).rejects.toThrow()
})
test('people saved before this release keep their number and email as the main ones', async () => {
  // build a database as it was before migration 7, save two people, then apply migration 7
  const pg = new PGlite(), files = readdirSync('supabase/migrations').filter(f => f.endsWith('.sql')).sort()
  for (const f of files.filter(f => f < '20261224000007')) await pg.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
  await pg.exec(`insert into cue.accounts(id,subject_key,display_name,notice_version,accepted_at,status) values('${A}','${A}','F','n',now(),'active');
    insert into cue.people(id,owner_id,display_name,notice_ref,phone_e164,email) values
      ('00000000-0000-4000-8000-000000000001','${A}','Both','n','+2348030000008','Both@Example.test'),
      ('00000000-0000-4000-8000-000000000002','${A}','Neither','n',null,null),
      ('00000000-0000-4000-8000-000000000003','${A}','Odd','n','0803 000','no-at-sign')`)
  for (const f of files.filter(f => f >= '20261224000007')) await pg.exec(readFileSync('supabase/migrations/' + f, 'utf8'))
  const got = (await pg.query(`select p.display_name as who, c.kind, c.value, c.label, c.is_main as main from cue.contact_points c join cue.people p on p.id = c.person_id order by 1, 2`)).rows
  expect(got).toEqual([{ who: 'Both', kind: 'email', value: 'both@example.test', label: null, main: true }, { who: 'Both', kind: 'phone', value: '+2348030000008', label: 'mobile', main: true }])
  expect((await pg.query(`select count(*)::int n from cue.people`)).rows[0]).toEqual({ n: 3 }) // nobody is lost; the odd values stay on the person as they were
  await pg.close()
}, 60_000)
