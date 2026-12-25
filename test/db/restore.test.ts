// Repair 4 after the Stage 2 review: restoring from a backup. The procedure in docs/ops/restore.md is rehearsed here
// against a copy of the database taken part-way through a story, with the three SQL files the procedure uses.
import { test, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { freshDb, type TestDb } from './harness.ts'
import { story, type Run } from './restore-scenario.ts'

const sql = (name: string) => readFileSync('docs/ops/' + name, 'utf8')
const runOf = (t: TestDb): Run => ({ owner: (text, params = []) => t.owner.query(text, params), as: (acc, text, params = []) => t.db.tx(acc, s => s.query(text, params)) })
const TRUE = (f: Record<string, boolean>) => Object.fromEntries(Object.keys(f).map(k => [k, true]))
/** Runs a file holding several statements, one at a time. */
const each = async (t: TestDb, text: string) => { for (const part of text.split(/;\s*\n(?=\S)/)) if (part.replace(/--.*$/gm, '').trim()) await t.owner.query(part) }

async function rehearse() {
  const live = await freshDb(), s = story(runOf(live))
  const ids = await s.before()
  const backup = await live.dump()                                                       // the nightly backup
  await s.after(ids)
  const wanted = await s.facts(ids)                                                      // what the members have and do not have now
  const saved = (await live.owner.query(sql('restore-save.sql')))[0].saved as string     // step 2: the ledger and the live merges, copied out
  const ledger = await live.owner.query('select id, kind, record_id from cue.erasures order by erased_at, id')
  await live.close()
  const back = await freshDb(backup)                                                     // step 3: the backup restored
  return { back, s: story(runOf(back)), ids, wanted, saved, ledger }
}

test('the story before the fault: what the members have is as each line says', async () => {
  const r = await rehearse()
  // merged away: each one's note lives on the contact it was merged into, so before the fault these three lines are not yet true
  const merged = ['a contact that was only merged, never deleted, is there with its note', 'a contact merged into a second that was merged into a third, none deleted, is there with its note']
  for (const line of merged) expect([line, r.wanted[line]]).toEqual([line, false])
  const others = { ...r.wanted }; for (const line of merged) delete others[line]
  expect(others).toEqual(TRUE(others))
  await r.back.close()
}, 120_000)

test('a restored backup alone brings back what was deleted after it was taken', async () => {
  const r = await rehearse(), f = await r.s.facts(r.ids)
  expect(f['a contact deleted after the backup, and its note, are not there']).toBe(false)
  expect(f['a deleted account, its contacts and its sign-in are not there']).toBe(false)
  expect(f['a contact unmerged and then deleted after the backup is not there, nor its note; the one it was merged into is, with its own note']).toBe(false)
  await r.back.close()
}, 120_000)

test('after the saved ledger is replayed, every deletion made since the backup holds again and nothing the members never deleted is lost', async () => {
  const r = await rehearse()
  await each(r.back, r.saved)                                                            // step 4a: the saved rows go in beside the restored database
  await r.back.owner.query(sql('restore-replay.sql'))                                    // step 4b
  const f = await r.s.facts(r.ids)
  expect(f).toEqual(TRUE(f))
  expect(await r.back.owner.query(sql('restore-check.sql'))).toEqual([])                 // step 5: nothing the ledger says was deleted still exists
  // the ledger itself is whole again: every row there was before the restore
  const now = (await r.back.owner.query('select id from cue.erasures')).map((x: any) => x.id)
  for (const row of r.ledger) expect(now).toContain(row.id)
  // what was added after the backup is lost, as any restore loses it
  expect(await r.back.owner.query('select 1 from cue.people where id = $1', [r.ids.late])).toEqual([])
  // replaying twice changes nothing
  const count = async () => (await r.back.owner.query(`select (select count(*) from cue.people)::int as people, (select count(*) from cue.facts)::int as facts, (select count(*) from cue.erasures)::int as ledger`))[0]
  const once = await count(); await r.back.owner.query(sql('restore-replay.sql')); expect(await count()).toEqual(once)
  // the check the procedure used to give fails on this correct database: it counted a merged contact as a deletion
  expect(Number((await r.back.owner.query('select count(*) as n from cue.erasures e join cue.people p on p.id = e.record_id'))[0].n)).toBeGreaterThan(0)
  await r.back.close()
}, 120_000)

test('text saved before the ledger said where a merge went is still replayed, by the earlier rule', async () => {
  const r = await rehearse()
  await each(r.back, r.saved)
  await r.back.owner.query('alter table cue_restore.erasures drop column keep_id')        // as the step 2 file wrote it before migration 13
  const named = async () => (await r.back.owner.query('select count(*)::int as n from cue.erasures where keep_id is not null'))[0].n as number, was = await named()
  await r.back.owner.query(sql('restore-replay.sql'))
  const f = await r.s.facts(r.ids)
  // the earlier rule: a merge never undone and no longer on record means the contact goes. Right for a deleted keeper...
  expect(f['a contact merged into one that was then deleted is not there, nor its note']).toBe(true)
  expect(f['a contact merged onward into one that was then deleted is not there, nor its note, nor the two it passed through']).toBe(true)
  // ...and the known loss for a contact merged onward that the member still has, which keep_id is there to prevent
  expect(f['a contact merged into a second that was merged into a third, none deleted, is there with its note']).toBe(false)
  expect(await r.back.owner.query(sql('restore-check.sql'))).toEqual([])
  expect(await named()).toBe(was)                                                         // the rows put back name no contact; the backup's own rows are as they were
  await r.back.close()
}, 120_000)

test('the replay knows every kind of row the ledger can hold, so a new kind cannot be added without bringing the procedure up to date', async () => {
  const t = await freshDb()
  const def = (await t.owner.query(`select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'erasures_kind_check'`))[0].d as string
  const kinds = [...def.matchAll(/'([a-z]+)'/g)].map(m => m[1])
  expect(kinds.length).toBeGreaterThan(8)
  const replay = sql('restore-replay.sql')
  for (const kind of kinds) expect([kind, new RegExp(`'${kind}'`).test(replay)]).toEqual([kind, true])
  await t.close()
})
