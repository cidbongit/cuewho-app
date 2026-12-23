// Access to the tables release 1B starts using: projects, requests, needs, recommendations, citations, drafts, feedback.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { freshDb, type TestDb } from './harness.ts'

const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
const id = (n: number) => `00000000-0000-4000-8000-0000000d${String(n).padStart(4, '0')}`
const [PERSON, FACT, PROJECT, REQUEST, NEED, REC, CITE, DRAFT, FEEDBACK] = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(id)
let t: TestDb
const mk = (acc: string) => t.db.tx(acc, s => s.query(
  `insert into accounts(id,subject_key,display_name,notice_version,accepted_at,status) values($1::uuid,$1::text,'x','n1',now(),'active')`, [acc]))
const insertRequest = (s: any, rid: string, owner: string, help = 'advice') => s.query(
  `insert into requests(id,owner_id,family_id,revision,brief,help_type,rule_version,status,evaluated_at) values($1,$2,$1,1,'Who can advise?',$3,'Personal 1.1','ready',now())`, [rid, owner, help])

beforeAll(async () => {
  t = await freshDb(); await mk(A); await mk(B)
  await t.db.tx(A, async s => {
    await s.query(`insert into people(id,owner_id,display_name,notice_ref) values($1,$2,'Ada Test','n1')`, [PERSON, A])
    await s.query(`insert into facts(id,owner_id,person_id,kind,body,source_kind,provenance) values($1,$2,$3,'offer','Offers mentoring','Conversation','entered')`, [FACT, A, PERSON])
    await s.query(`insert into projects(id,owner_id,title) values($1,$2,'Pilot')`, [PROJECT, A])
    await insertRequest(s, REQUEST, A)
    await s.query(`insert into needs(id,owner_id,request_id,position,label,required_tags) values($1,$2,$3,1,'Mentoring','{mentoring}')`, [NEED, A, REQUEST])
    await s.query(`insert into recommendations(id,owner_id,request_id,person_id,slot,quality) values($1,$2,$3,$4,1,2)`, [REC, A, REQUEST, PERSON])
    await s.query(`insert into citations(id,owner_id,recommendation_id,need_id,fact_id,fact_version,scope) values($1,$2,$3,$4,$5,1,'direct')`, [CITE, A, REC, NEED, FACT])
    await s.query(`insert into drafts(id,owner_id,recommendation_id,channel,body,template_version) values($1,$2,$3,'whatsapp','Hello','1.1')`, [DRAFT, A, REC])
    await s.query(`insert into feedback(id,owner_id,request_id,useful,reviewed_at) values($1,$2,$3,true,now())`, [FEEDBACK, A, REQUEST])
  })
})
afterAll(() => t.close())

const TABLES = ['projects', 'requests', 'needs', 'recommendations', 'citations', 'drafts', 'feedback']
const READABLE = TABLES.filter(t => t !== 'citations')

// Since release 1C (migration 4) the service no longer reads the evidence table: nothing in it did.
test('the service login may insert in all seven, read six, update five, and delete in none', async () => {
  const rows = await t.owner.query<{ t: string; p: string }>(
    `select c.relname t, a.privilege_type p from pg_class c cross join lateral aclexplode(c.relacl) a join pg_roles r on r.oid=a.grantee
     where c.relnamespace='cue'::regnamespace and r.rolname='cue_service' and c.relname = any($1) order by 1,2`, [TABLES])
  const got = Object.fromEntries(TABLES.map(n => [n, rows.filter(r => r.t === n).map(r => r.p).join(',')]))
  expect(got).toEqual({ projects: 'INSERT,SELECT,UPDATE', requests: 'INSERT,SELECT,UPDATE', needs: 'INSERT,SELECT', recommendations: 'INSERT,SELECT,UPDATE',
    citations: 'INSERT', drafts: 'INSERT,SELECT,UPDATE', feedback: 'INSERT,SELECT,UPDATE' })
})
test('the owner of the rows sees them', async () => {
  for (const name of READABLE) expect((await t.db.tx(A, s => s.query(`select id from ${name}`))).length, name).toBe(1)
  await expect(t.db.tx(A, s => s.query('select id from citations'))).rejects.toThrow(/permission denied/)
})
test('another account sees none of them and can change none of them', async () => {
  for (const name of READABLE) {
    expect(await t.db.tx(B, s => s.query(`select id from ${name}`)), name).toEqual([])
    if (!['needs', 'citations'].includes(name)) expect(await t.db.tx(B, s => s.query(`update ${name} set updated_at = now() returning id`)), name).toEqual([])
  }
})
test('another account cannot plant a request under this one, or hang a shortlist on its request', async () => {
  await expect(t.db.tx(B, s => insertRequest(s, id(20), A))).rejects.toThrow(/row-level security/)
  await t.db.tx(B, async s => {
    await s.query(`insert into people(id,owner_id,display_name,notice_ref) values($1,$2,'Bola','n1')`, [id(21), B])
  })
  await expect(t.db.tx(B, s => s.query(`insert into recommendations(id,owner_id,request_id,person_id,quality) values($1,$2,$3,$4,1)`, [id(22), B, REQUEST, id(21)])))
    .rejects.toThrow(/foreign key/)
})
test('funding is a kind of help a request can record; an unknown kind is not', async () => {
  await t.db.tx(A, s => insertRequest(s, id(30), A, 'funding'))
  await expect(t.db.tx(A, s => insertRequest(s, id(31), A, 'charity'))).rejects.toThrow(/check constraint/)
})
test('nothing can be deleted by the service login', async () => {
  for (const name of TABLES) await expect(t.db.tx(A, s => s.query(`delete from ${name}`)), name).rejects.toThrow(/permission denied/)
})
