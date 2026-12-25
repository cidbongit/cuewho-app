// Tidy-up after the Stage 2 repairs (25 December 2026): two faults held over for "the next database change".
// Written to fail on migration 12 as it stood. Invented people.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { kit, A } from '../service/kit.ts'

let k: any
const as = (acc: string | null, text: string, params: unknown[] = []) => k.db.tx(acc, (s: any) => s.query(text, params))
const own = (text: string, params: unknown[] = []) => k.owner.query(text, params)
const uuid = () => crypto.randomUUID()
const one = async (text: string, params: unknown[] = []) => (await own(text, params))[0]
const person = async (name: string) => { const id = uuid(); await as(A, `insert into people(id, owner_id, display_name, notice_ref) values($1::uuid, $2::uuid, $3, 'n')`, [id, A, name]); return id }
const task = async (pid: string, summary: string) => { const id = uuid(); await as(A, `insert into tasks(id, owner_id, person_id, direction, action, summary) values($1::uuid,$2::uuid,$3::uuid,'mine','promise',$4)`, [id, A, pid, summary]); return id }
const line = async (pid: string, kind: string, taskId: string | null = null) => { const id = uuid(); await as(A, `insert into events(id, owner_id, person_id, task_id, kind, happened_at) values($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,now())`, [id, A, pid, taskId, kind]); return id }
const version = async (pid: string) => Number((await one('select version from cue.people where id = $1', [pid])).version)
const merge = async (keep: string, gone: string) => (await as(A, 'select cue.merge_people($1::uuid, $2::uuid, $3::bigint, $4::bigint, $5::jsonb, $6::jsonb) as r', [keep, gone, await version(keep), await version(gone), '{}', '[]']))[0].r as { merge: string; receipt: string }
const undo = (mid: string) => as(A, 'select cue.undo_merge($1::uuid) as r', [mid])
const on = async (table: string, id: string) => (await one(`select person_id from cue.${table} where id = $1`, [id])).person_id as string

beforeAll(async () => { k = await kit() })
afterAll(async () => { await k?.close?.() })

test('a follow-up closed while two contacts were merged goes back with its history when the merge is undone', async () => {
  const keep = await person('Kept Kemi'), gone = await person('Other Kemi')
  const theirs = await task(gone, 'send the deck'), before = await line(gone, 'attempted', theirs)   // the other contact's follow-up, with a line from before
  const own1 = await task(keep, 'call back'), ownLine0 = await line(keep, 'attempted', own1)
  const m = await merge(keep, gone)
  // while they are one contact the member closes both follow-ups, and logs a call tied to neither
  const closed = await line(keep, 'completed', theirs), ownClosed = await line(keep, 'completed', own1), loose = await line(keep, 'spoke')
  await undo(m.merge)
  expect(await on('tasks', theirs)).toBe(gone)
  expect([await on('events', before), await on('events', closed)]).toEqual([gone, gone])             // the whole history of that follow-up is with it
  expect([await on('tasks', own1), await on('events', ownLine0), await on('events', ownClosed)]).toEqual([keep, keep, keep])
  expect(await on('events', loose)).toBe(keep)                                                       // tied to no follow-up: it stays where it was logged
})

test('a follow-up the member moved off the kept contact before the undo keeps its history with it', async () => {
  const keep = await person('Kept Tunde'), gone = await person('Other Tunde'), third = await person('Third Tunde')
  const theirs = await task(gone, 'post the form')
  const m = await merge(keep, gone)
  const closed = await line(keep, 'completed', theirs)
  await own('update cue.tasks set person_id = $2 where id = $1', [theirs, third]); await own('update cue.events set person_id = $2 where id = $1', [closed, third])
  await undo(m.merge)
  expect([await on('tasks', theirs), await on('events', closed)]).toEqual([third, third])            // not on the kept contact any more: left alone
})

test('the ledger row for a merge records which contact it went into, and no other kind of row can', async () => {
  const keep = await person('Kept Ada'), gone = await person('Other Ada'), solo = await person('Solo Ada')
  const m = await merge(keep, gone)
  expect(await one('select kind, record_id, keep_id from cue.erasures where id = $1', [m.receipt])).toEqual({ kind: 'merge', record_id: gone, keep_id: keep })
  const receipt = (await as(A, 'select cue.erase_record($1, $2::uuid) as r', ['person', solo]))[0].r
  expect((await one('select keep_id from cue.erasures where id = $1', [receipt])).keep_id).toBeNull()
  await expect(own(`insert into cue.erasures(id, kind, record_id, expires_at, keep_id) values($1::uuid, 'person', $2::uuid, now() + interval '1 day', $3::uuid)`, [uuid(), uuid(), uuid()])).rejects.toThrow()
  // the service's own login still cannot read the ledger
  await expect(as(A, 'select keep_id from cue.erasures limit 1')).rejects.toThrow()
})
