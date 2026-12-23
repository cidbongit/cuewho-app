// The matching core reads the member's rows in demo 1.1's shapes. This checks the mapping, one row of each kind.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { freshDb, type TestDb } from '../db/harness.ts'
import { loadShape } from '../../supabase/functions/_shared/rules/shape.ts'

const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
const id = (n: number) => `00000000-0000-4000-8000-0000000e${String(n).padStart(4, '0')}`
let t: TestDb
beforeAll(async () => {
  t = await freshDb()
  for (const acc of [A, B]) await t.db.tx(acc, s => s.query(`insert into accounts(id,subject_key,display_name,notice_version,accepted_at,status) values($1::uuid,$1::text,'x','n1',now(),'active')`, [acc]))
  await t.db.tx(A, async s => {
    await s.query(`insert into people(id,owner_id,display_name,organisation,role_title,city,met_at,tie,notice_ref,state) values
      ($1,$3,'Tunde Afolayan','Buildspace','Engineer','Lagos','Demo day',2,'n1','active'), ($2,$3,'Kemi Ade',null,null,'Abuja',null,0,'n1','blocked')`, [id(1), id(2), A])
    await s.query(`insert into facts(id,owner_id,person_id,kind,body,source_kind,source_ref,provenance,observed_on,confirmed_at,tags,searchable) values
      ($1,$2,$3,'offer','Offers office hours','Conversation','Demo day','confirmed','2026-12-01',now(),'{mentoring}',true)`, [id(3), A, id(1)])
    await s.query(`update facts set body='Offers Friday office hours' where id=$1`, [id(3)])
    await s.query(`insert into links(id,owner_id,via_id,target_id,relation,source_note,observed_on,active) values
      ($1,$3,$4,$5,'can_introduce','Said so at lunch','2026-11-20',true), ($2,$3,$5,$4,'worked_with','Old colleagues','2026-11-20',false)`, [id(4), id(5), A, id(1), id(2)])
    await s.query(`insert into projects(id,owner_id,title,purpose,archived_at) values ($1,$3,'SheCode.ai pilot','Twenty-five learners',null), ($2,$3,'Old idea',null,now())`, [id(6), id(7), A])
    await s.query(`insert into tasks(id,owner_id,person_id,project_id,direction,action,summary,tags,due_on,status) values
      ($1,$2,$3,$4,'mine','promise','Send the budget','{budget}','2026-12-20','open')`, [id(8), A, id(1), id(6)])
    await s.query(`insert into events(id,owner_id,person_id,task_id,kind,happened_at,summary) values ($1,$2,$3,$4,'spoke','2026-12-10T23:30:00Z','Call')`, [id(9), A, id(1), id(8)])
  })
})
afterAll(() => t.close())

test('one row of each kind arrives in the demo’s shape', async () => {
  const d = await t.db.tx(A, s => loadShape(s))
  expect(d.people).toEqual([
    { id: id(1), name: 'Tunde Afolayan', org: 'Buildspace', role: 'Engineer', city: 'Lagos', place: 'Demo day', tie: 2, state: 'Active' },
    { id: id(2), name: 'Kemi Ade', org: '', role: '', city: 'Abuja', place: '', tie: 0, state: 'Do not contact' }])
  expect(d.facts).toEqual([{ id: id(3), pid: id(1), body: 'Offers Friday office hours', date: '2026-12-01', kind: 'Offer', source: 'Conversation', ref: 'Demo day',
    tags: ['mentoring'], match: true, proof: 'Confirmed', version: 2, disputed: false }])
  expect(d.links).toEqual([{ id: id(4), via: id(1), target: id(2), type: 'Can introduce', source: 'Said so at lunch', date: '2026-11-20' }]) // inactive routes are left out
  expect(d.projects).toEqual([{ id: id(6), name: 'SheCode.ai pilot', desc: 'Twenty-five learners', archived: false }, { id: id(7), name: 'Old idea', desc: '', archived: true }])
  expect(d.tasks).toEqual([{ id: id(8), pid: id(1), summary: 'Send the budget', side: 'Mine', type: 'Promise', status: 'Open', due: '2026-12-20', snooze: '', project: id(6), tags: ['budget'] }])
  expect(d.events).toEqual([{ id: id(9), pid: id(1), kind: 'Spoke', date: '2026-12-11', summary: 'Call', task: id(8) }]) // 23:30 UTC is the next day in Lagos
  expect(d.runs).toEqual([]); expect(d.intros).toEqual([])
})
test('another member’s rows are never in the shape', async () => {
  const d = await t.db.tx(B, s => loadShape(s))
  expect([d.people, d.facts, d.links, d.projects, d.tasks, d.events]).toEqual([[], [], [], [], [], []])
})
