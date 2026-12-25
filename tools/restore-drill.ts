// The restore drill (docs/ops/restore.md), on a real PostgreSQL with a real backup file.
// It never touches the live project: it builds a database here from the migration files, plays the story in
// test/db/restore-scenario.ts, takes a backup with pg_dump part-way through, restores it with pg_restore into a fresh
// database, and follows steps 2, 4 and 5 of the procedure with the three SQL files the procedure names.
// Run: npm run restore-drill   (needs PostgreSQL 16 or 17 on this machine, and to be run as root so it can start one)
// Prints each step with its time; exits 1 if anything is not as it should be.
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'
import { story, type Run } from '../test/db/restore-scenario.ts'

const BIN = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin'].find(existsSync)!, PORT = 54341
const dir = mkdtempSync(join(tmpdir(), 'cue-drill-')); execFileSync('chown', ['postgres', dir])
const pg = (cmd: string) => execFileSync('su', ['postgres', '-c', cmd], { stdio: 'pipe' }).toString()
const ops = (name: string) => readFileSync(join('docs/ops', name), 'utf8')
const steps: [string, number, string][] = []
async function step<T>(name: string, fn: () => Promise<T> | T, note: (v: T) => string = () => ''): Promise<T> {
  const t = performance.now(), v = await fn(); steps.push([name, Math.round(performance.now() - t), note(v)]); return v
}
const connect = (database: string) => postgres({ host: '127.0.0.1', port: PORT, user: 'postgres', database, max: 1, onnotice: () => {} })
const runOf = (sql: postgres.Sql): Run => ({
  owner: (text, params = []) => sql.unsafe(text, params as any[]) as any,
  as: (acc, text, params = []) => sql.begin(async tx => { await tx.unsafe('SET LOCAL ROLE cue_service; SET LOCAL search_path = cue, pg_catalog'); await tx.unsafe(`select set_config('cue.account_id', $1, true)`, [acc]); return tx.unsafe(text, params as any[]) }) as any,
})
const build = async (database: string) => {
  pg(`${BIN}/createdb -h 127.0.0.1 -p ${PORT} ${database}`); const sql = connect(database)
  for (const f of readdirSync('supabase/migrations').sort()) await sql.file(join('supabase/migrations', f))
  await sql.unsafe(`create schema auth; create table auth.users(id uuid primary key, email text); insert into auth.users values ('00000000-0000-4000-8000-0000000000a1', 'a@example.test'), ('00000000-0000-4000-8000-0000000000b1', 'b@example.test')`)
  return sql
}

pg(`${BIN}/initdb -D ${dir} -A trust -U postgres`)
const server = spawn('su', ['postgres', '-c', `${BIN}/postgres -D ${dir} -p ${PORT} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${dir}`], { stdio: 'ignore' })
const first = connect('postgres'); for (let i = 0; ; i++) { try { await first`select 1`; break } catch (e) { if (i > 50) throw e; await new Promise(r => setTimeout(r, 200)) } } await first.end()
let ok = true
try {
  const live = await step('Build the "live" database from the migration files', () => build('cue_live'))
  // The fingerprint is read on a connection of its own each time, so both readings are made the same way.
  const print = async (database: string) => { const sql = connect(database); try { return JSON.stringify((await sql.unsafe(ops('schema-fingerprint.sql')))[0]) } finally { await sql.end() } }
  const built = await print('cue_live')                                                    // the schema as the migration files build it
  const s = story(runOf(live))
  const ids = await step('The members use it', () => s.before())
  const backup = join(dir, 'backup.dump')
  await step('The nightly backup is taken (pg_dump)', () => pg(`${BIN}/pg_dump -h 127.0.0.1 -p ${PORT} -Fc -f ${backup} cue_live`), () => `${statSync(backup).size} bytes`)
  await step('The members carry on: deletions, merges, an undo, an account deleted', () => s.after(ids))
  const wanted = await s.facts(ids)
  const saved = await step('Step 2. Copy the ledger and the live merges out (restore-save.sql)', async () => (await live.unsafe(ops('restore-save.sql')))[0].saved as string, v => `${v.split('\n').length} lines, ${v.length} characters`)
  const savedFile = join(dir, 'saved.sql'); writeFileSync(savedFile, saved)                // kept outside the database
  if (/[A-Za-z]{3,} [A-Za-z]{3,} [A-Za-z]{3,}/.test(saved.replace(/^(create|drop|select).*$/gm, '').replace(/insert into cue_restore\.\w+ values/g, ''))) throw new Error('the saved text holds words, not only ids and times')
  await live.end()
  await step('Step 3. Restore the backup (pg_restore into an empty database)', () => { pg(`${BIN}/createdb -h 127.0.0.1 -p ${PORT} cue_restored`); pg(`${BIN}/pg_restore -h 127.0.0.1 -p ${PORT} -d cue_restored --no-owner ${backup}`) })
  const back = connect('cue_restored'), r = story(runOf(back))
  const raw = await r.facts(ids), cameBack = Object.entries(raw).filter(([k, v]) => !v && wanted[k]).map(([k]) => k)
  steps.push(['   The backup alone: what the members deleted that is back', 0, `${cameBack.length} of ${Object.keys(raw).length} lines wrong`])
  await step('Step 4a. Run the saved text beside the restored data', () => back.unsafe(saved))
  await step('Step 4b. Replay the deletions (restore-replay.sql)', () => back.unsafe(ops('restore-replay.sql')))
  const report = await back.unsafe('select kind, did, count(*)::int as n from cue_restore.report group by kind, did order by min(n)')
  const wrong = await step('Step 5. Check: nothing the ledger says was deleted still exists (restore-check.sql)', () => back.unsafe(ops('restore-check.sql')), v => `${v.length} rows (must be 0)`)
  let worded = 0
  const same = await step('Step 5. Check: the restored schema is the one the migration files build (schema-fingerprint.sql)', async () => {
    const x = JSON.parse(await print('cue_restored')), y = JSON.parse(built), differ = Object.keys(y).filter(k => x[k] !== y[k])
    worded = differ.includes('cons') ? 1 : 0
    return differ.every(k => k === 'cons') && x.cons_flat === y.cons_flat
  }, v => v ? (worded ? 'identical in meaning; some constraints are worded with fewer brackets after the restore' : 'identical') : 'DIFFERENT')
  const after = await r.facts(ids), failed = Object.entries(after).filter(([, v]) => !v).map(([k]) => k)
  const again = await step('Run the replay a second time: nothing more changes', async () => { const n = async () => JSON.stringify((await back.unsafe('select (select count(*) from cue.people) p, (select count(*) from cue.facts) f, (select count(*) from cue.erasures) e'))[0]); const a = await n(); await back.unsafe(ops('restore-replay.sql')); return a === await n() }, v => v ? 'unchanged' : 'CHANGED')
  await back.end()
  console.log('\nRESTORE DRILL\n'); for (const [name, ms, note] of steps) console.log(`${String(ms).padStart(6)} ms  ${name}${note ? '  [' + note + ']' : ''}`)
  console.log('\nWhat the replay did:'); for (const x of report) console.log(`  ${String(x.n).padStart(2)} x ${x.kind}: ${x.did}`)
  console.log('\nAfter the restore and the replay:'); for (const [k, v] of Object.entries(after)) console.log(`  ${v ? 'yes' : 'NO '}  ${k}`)
  ok = !failed.length && !wrong.length && same && again && cameBack.length > 0
  console.log(`\n${ok ? 'DRILL PASSED' : 'DRILL FAILED'}: ${Object.keys(after).length - failed.length} of ${Object.keys(after).length} lines as they should be; total ${steps.reduce((n, x) => n + x[1], 0)} ms`)
} finally { try { pg(`${BIN}/pg_ctl -D ${dir} stop -m fast`) } catch { server.kill() } }
process.exit(ok ? 0 : 1)
