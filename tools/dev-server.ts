// Local server for development and browser tests. Serves web/dist and runs the real request pipeline
// on an in-process PostgreSQL 17, with test identities. It lives outside supabase/ and is never deployed.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { freshDb, type TestDb } from '../test/db/harness.ts'
import { handle } from '../supabase/functions/_shared/http.ts'
import { routes } from '../supabase/functions/_shared/routes/index.ts'
import type { Deps } from '../supabase/functions/_shared/types.ts'
import { seedPractice } from '../test/service/seed.ts'

const PORT = Number(process.env.PORT ?? 4173), ROOT = 'web/dist', ORIGIN = 'http://localhost:' + PORT
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
/** Two founders with accounts already set up, for tests that start signed in. */
export const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'

/** The stand-in sign-in service: invited addresses, the code that always works, and who each one is. */
const INVITED: Record<string, string> = { 'felix@example.test': '00000000-0000-4000-8000-0000000000f1', 'christiana@example.test': '00000000-0000-4000-8000-0000000000f2' }
const CODE = '000000'
let t: TestDb, deps: Deps, failNext = false
const revoked = new Set<string>()
const stale = new Set<string>() // accounts whose sign-in is treated as an hour old, to test the steps that need a fresh code
async function reset() {
  if (t) await t.close()
  t = await freshDb(); revoked.clear(); stale.clear(); failNext = false
  for (const [id, name] of [[A, 'Felix'], [B, 'Christiana']])
    await t.owner.query(`insert into cue.accounts(id,subject_key,display_name,notice_version,accepted_at,status,photos)
      values($1::uuid,$1::text,$2,'founder-test-2027-05',now(),'active',true)`, [id, name])
  deps = { db: t.db, now: () => new Date(), uuid: () => crypto.randomUUID(), log: () => {}, origins: [ORIGIN],
    // Test tokens look like "test:<uuid>:<session>". Only this server accepts them.
    verify: async bearer => { const [tag, id, session] = bearer.split(':'); return tag === 'test' && UUID.test(id) && !revoked.has(id + ':' + (session ?? '')) && !revoked.has(id + ':*') ? { subject: id, signedInAt: stale.has(id) ? new Date(Date.now() - 3_600_000).toISOString() : new Date().toISOString() } : null } }
}
await reset()

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', ORIGIN)
  try {
    if (url.pathname === '/__reset') { await reset(); return res.writeHead(204).end() }
    if (url.pathname === '/__fail-next') { failNext = true; return res.writeHead(204).end() }
    if (url.pathname === '/__stale') { const who = url.searchParams.get('who') === 'B' ? B : A; url.searchParams.get('off') ? stale.delete(who) : stale.add(who); return res.writeHead(204).end() }
    // Load demo 1.1's practice network into one founder's account, so the signed-in screens have people to find.
    if (url.pathname === '/__seed') {
      const who = url.searchParams.get('who') === 'B' ? B : A
      const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
      await seedPractice(t.owner, who, today); return res.writeHead(204).end()
    }
    // Release 2B: switch photos off or on for a founder, or put them back on the earlier notice.
    if (url.pathname === '/__photos') { await t.owner.query('update cue.accounts set photos = $2 where id = $1', [url.searchParams.get('who') === 'B' ? B : A, !url.searchParams.get('off')]); return res.writeHead(204).end() }
    if (url.pathname === '/__old-notice') { await t.owner.query(`update cue.accounts set notice_version = $2 where id = $1`, [url.searchParams.get('who') === 'B' ? B : A, url.searchParams.get('v') === '01' ? 'founder-test-2027-01' : url.searchParams.get('v') === '02' ? 'founder-test-2027-02' : url.searchParams.get('v') === '04' ? 'founder-test-2027-04' : 'founder-test-2027-03']); return res.writeHead(204).end() }
    if (url.pathname === '/__revoke') { revoked.add(url.searchParams.get('who') ?? ''); return res.writeHead(204).end() }
    if (url.pathname === '/__reset-revoked') { revoked.clear(); return res.writeHead(204).end() }
    if (url.pathname.startsWith('/__auth/')) {
      const chunks: Buffer[] = []; for await (const c of req) chunks.push(c as Buffer)
      const b = JSON.parse(Buffer.concat(chunks).toString() || '{}'), id = INVITED[String(b.email ?? '').toLowerCase()]
      const live = (token: string) => { const [, who, session] = String(token ?? '').split(':'); return !!who && !revoked.has(who + ':' + session) && !revoked.has(who + ':*') }
      if (url.pathname === '/__auth/code') return res.writeHead(204).end() // the same answer for every address
      if (url.pathname === '/__auth/verify') {
        if (!id || b.code !== CODE) return res.writeHead(401).end()
        stale.delete(id) // a fresh code is a fresh sign-in
        res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ token: `test:${id}:${crypto.randomUUID().slice(0, 8)}` }))
      }
      if (url.pathname === '/__auth/refresh') return res.writeHead(live(b.token) ? 204 : 401).end()
      if (url.pathname === '/__auth/signout') { const [, who, session] = String(b.token ?? '').split(':'); revoked.add(who + ':' + (b.everywhere ? '*' : session)); return res.writeHead(204).end() }
    }
    if (url.pathname.startsWith('/api/')) {
      if (failNext && req.method !== 'GET' && req.method !== 'OPTIONS') { failNext = false; return req.socket.destroy() } // a save that never gets an answer
      const chunks: Buffer[] = []
      for await (const c of req) chunks.push(c as Buffer)
      const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks)
      const out = await handle(new Request(url, { method: req.method, headers, body }), deps, routes)
      const h: Record<string, string> = {}; out.headers.forEach((v, k) => { h[k] = v })
      res.writeHead(out.status, h); return res.end(Buffer.from(await out.arrayBuffer()))
    }
    const path = normalize(url.pathname).replace(/^(\.\.[/\\])+/, '')
    const file = join(ROOT, path === '/' ? 'index.html' : path)
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    res.end(await readFile(file))
  } catch { if (!res.headersSent) res.writeHead(404); res.end('Not found') }
}).listen(PORT, () => console.log('dev server on ' + ORIGIN))
