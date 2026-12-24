// Runs the service through the production database driver (postgres.js) on a real PostgreSQL server,
// connected as the restricted login. The other suites use an in-process engine with a different driver;
// this one exists because drivers bind parameters differently.
import { test, expect, beforeAll, afterAll } from 'vitest'
import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'
import { handle } from '../../supabase/functions/_shared/http.ts'
import { routes } from '../../supabase/functions/_shared/routes/index.ts'
import { pgDb } from '../../supabase/functions/_shared/pg.ts'
import type { Deps } from '../../supabase/functions/_shared/types.ts'
import { seedPractice, bodyFor } from '../service/seed.ts'

const BIN = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin'].find(existsSync)
const PORT = 54329, A = '00000000-0000-4000-8000-0000000000a1'
let dir = '', server: ChildProcess | null = null, pg: ReturnType<typeof postgres>, deps: Deps, seed: Awaited<ReturnType<typeof seedPractice>>
const asPostgres = (cmd: string, args: string[]) => process.getuid?.() === 0
  ? execFileSync('su', ['postgres', '-c', [cmd, ...args].map(a => `'${a.replace(/'/g, `'\\''`)}'`).join(' ')], { stdio: 'pipe' })
  : execFileSync(cmd, args, { stdio: 'pipe' })

beforeAll(async () => {
  if (!BIN) return
  dir = mkdtempSync(join(tmpdir(), 'cue-pg-'))
  if (process.getuid?.() === 0) execFileSync('chown', ['postgres', dir])
  asPostgres(`${BIN}/initdb`, ['-D', dir, '-A', 'trust', '-U', 'postgres'])
  server = process.getuid?.() === 0
    ? spawn('su', ['postgres', '-c', `${BIN}/postgres -D ${dir} -p ${PORT} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${dir}`], { stdio: 'ignore' })
    : spawn(`${BIN}/postgres`, ['-D', dir, '-p', String(PORT), '-c', 'listen_addresses=127.0.0.1', '-c', `unix_socket_directories=${dir}`], { stdio: 'ignore' })
  const owner = postgres({ host: '127.0.0.1', port: PORT, user: 'postgres', database: 'postgres', max: 1, onnotice: () => {} })
  for (let i = 0; ; i++) { try { await owner`select 1`; break } catch (e) { if (i > 50) throw e; await new Promise(r => setTimeout(r, 200)) } }
  for (const f of readdirSync('supabase/migrations').sort()) await owner.file(join('supabase/migrations', f))
  await owner.unsafe(`alter role cue_service password 'local-test-only'`)
  await owner.unsafe(`insert into cue.accounts(id,subject_key,display_name,notice_version,accepted_at,status) values('${A}','${A}','Founder A','founder-test-2027-02',now(),'active')`)
  seed = await seedPractice({ query: (text, params) => owner.unsafe(text, params as never[]) as never }, A)
  await owner.end()
  pg = postgres({ host: '127.0.0.1', port: PORT, user: 'cue_service', password: 'local-test-only', database: 'postgres', prepare: false, max: 2, onnotice: () => {} })
  deps = { db: pgDb(pg as never), verify: async b => b === 'tok-A' ? { subject: A } : null, now: () => new Date('2026-12-23T10:00:00Z'), uuid: () => crypto.randomUUID(), log: () => {}, origins: [] }
}, 120_000)
afterAll(async () => { await pg?.end(); server?.kill('SIGINT'); if (dir) { await new Promise(r => setTimeout(r, 500)); try { rmSync(dir, { recursive: true, force: true }) } catch { /* owned by the postgres user */ } } })

const call = async (method: string, path: string, body?: unknown, key = crypto.randomUUID(), version?: number) => {
  const headers: Record<string, string> = { authorization: 'Bearer tok-A' }
  if (method !== 'GET') { headers['idempotency-key'] = key; headers['content-type'] = 'application/json' }
  if (version != null) headers['if-match'] = `"${version}"`
  const res = await handle(new Request('https://svc.test/api/v1' + path, { method, headers, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) }), deps, routes)
  return { status: res.status, json: await res.json() as any }
}

test.skipIf(!BIN)('the service saves and replays through the production driver as the restricted login', async () => {
  expect(await pg`select current_user as u`).toEqual([{ u: 'cue_service' }])
  const key = crypto.randomUUID()
  const body = { sourceKind: 'pasted', person: { displayName: 'Kemi Ade', noticeRef: 'Met in person', tie: 2 },
    task: { direction: 'mine', action: 'promise', summary: 'Send samples', tags: ['Beverage', 'zobo'], dueOn: '2026-12-25' },
    fact: { body: 'Buys for two supermarkets', tags: ['retail'] }, event: { kind: 'met', happenedAt: '2026-12-22T12:00:00+01:00', summary: 'Tasting' } }
  const made = await call('POST', '/capture', body, key)
  expect(made.status).toBe(201); expect(made.json.data.task).toMatchObject({ version: 1, status: 'open', dueOn: '2026-12-25' })
  const again = await call('POST', '/capture', body, key)
  expect(again.status).toBe(201); expect(again.json.data).toEqual(made.json.data) // the receipt came back as data, not as a string
  const pid = made.json.data.person.id
  const fact = await call('POST', '/facts', { personId: pid, kind: 'experience', body: 'Ran a tasting for 40 buyers', sourceKind: 'Conversation', tags: ['Events'] })
  expect(fact.status).toBe(201)
  const edited = await call('PATCH', '/facts/' + fact.json.data.id, { searchable: true, tags: ['events', 'tastings'], disputed: false }, undefined, 1)
  expect(edited.json.data).toMatchObject({ version: 2, searchable: true })
  const done = await call('POST', `/tasks/${made.json.data.task.id}/transition`, { action: 'snooze', until: '2026-12-30' }, undefined, 1)
  expect(done.json.data.task).toMatchObject({ version: 2, snoozedUntil: '2026-12-30' })
  const read = await call('GET', '/people/' + pid)
  expect(read.json.data.person).toMatchObject({ displayName: 'Kemi Ade', tie: 2, version: 1 })
  expect(read.json.data.tasks[0].tags).toEqual(['beverage', 'zobo'])
  expect(read.json.data.facts.find((f: any) => f.kind === 'experience')).toMatchObject({ tags: ['events', 'tastings'], searchable: true })
  expect((await call('PATCH', '/people/' + pid, { tie: 1, state: 'archived', city: null }, undefined, 1)).json.data).toEqual({ id: pid, version: 2 })
  expect((await call('PATCH', '/account', { reminders: false }, undefined, 1)).status).toBe(200)
})

test.skipIf(!BIN)('a question is matched, stored and read back through the production driver', async () => {
  const project = await call('POST', '/projects', { title: 'Driver check', purpose: 'Arrays and JSON through postgres.js' })
  expect(project.status).toBe(201)
  expect((await call('PATCH', '/projects/' + project.json.data.id, { archived: true }, undefined, 1)).json.data.version).toBe(2)
  const asked = await call('POST', '/requests', bodyFor(seed.core, 'I need a mentor for a first-time builder.', { unaided: [seed.uuid('p9')] }))
  expect(asked.status).toBe(201); expect(asked.json.data).toMatchObject({ version: 1, revision: 1, status: 'ready' })
  const read = await call('GET', '/requests/' + asked.json.data.id)
  expect(read.status).toBe(200)
  const top = read.json.data.cards.filter((c: any) => c.slot).sort((a: any, b: any) => a.slot - b.slot)
  expect(top.map((c: any) => seed.nameOf(c.personId))).toEqual(['Tunde Afolayan', 'Ifeoma Eze'])
  expect(top[0].basis.refs).toEqual([[seed.uuid('f1'), 1]]) // jsonb came back as data, not as a string
  expect(read.json.data.needs).toEqual([{ label: 'Mentoring', required: ['mentoring'], optional: [] }])
  expect(read.json.data.filters).toMatchObject({ unaided: [seed.uuid('p9')], omit: [], location: 'Any' })
  expect((await call('GET', '/requests')).json.data.items.length).toBe(1)
  const [first, second] = top.map((c: any) => c.personId)
  const changed = await call('PATCH', '/requests/' + asked.json.data.id, { order: [second, first], custom: true, saved: { [first]: true }, ratings: { [second]: 'relevant' },
    drafts: { [first]: { whatsapp: { body: 'Hi Tunde' }, email: { subject: 'A question', body: 'Hi Tunde' } } }, review: { useful: true, newValue: false } }, undefined, 1)
  expect(changed.status).toBe(200); expect(changed.json.data).toMatchObject({ version: 2, status: 'ready' })
  const again = (await call('GET', '/requests/' + asked.json.data.id)).json.data
  expect(again.cards.filter((c: any) => c.slot).sort((a: any, b: any) => a.slot - b.slot).map((c: any) => c.personId)).toEqual([second, first])
  expect(again.cards.find((c: any) => c.personId === first)).toMatchObject({ saved: true, drafts: { whatsapp: { subject: '', body: 'Hi Tunde' }, email: { subject: 'A question', body: 'Hi Tunde' } } })
  expect(again).toMatchObject({ review: { useful: true, newValue: false }, filters: { custom: true } })
  expect((await call('PATCH', '/requests/' + asked.json.data.id, { drafts: { [first]: { email: null } } }, undefined, 2)).status).toBe(200)
})
