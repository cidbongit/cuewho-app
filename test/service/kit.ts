// Test kit: the real request pipeline on an in-process PostgreSQL 17, with two fixed test identities.
// Lives under test/ and is never deployed.
import { freshDb } from '../db/harness.ts'
import { handle } from '../../supabase/functions/_shared/http.ts'
import { routes as allRoutes } from '../../supabase/functions/_shared/routes/index.ts'
import type { Deps, LogLine, Route, Sql } from '../../supabase/functions/_shared/types.ts'

export const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
export const ORIGIN = 'https://test.cuewho.com'
export type Call = (as: 'A' | 'B' | null | string, method: string, path: string,
  opts?: { body?: unknown; key?: string | null; version?: number | null; raw?: string; origin?: string }) => Promise<{ status: number; json: any; headers: Headers }>

export async function kit(opts: { accounts?: boolean; routes?: Route[] } = {}) {
  const t = await freshDb()
  const START = new Date('2026-12-23T10:00:00Z'); let now = START
  const logs: LogLine[] = []
  const deps: Deps = {
    db: t.db, now: () => now, uuid: () => crypto.randomUUID(), log: l => logs.push(l), origins: [ORIGIN],
    // tok-A and tok-B signed in this instant; tok-A-at-start when the kit was made; tok-A-old an hour ago; tok-A-unknown has no sign-in time.
    verify: async bearer => bearer === 'tok-A' ? { subject: A, signedInAt: now.toISOString() } : bearer === 'tok-B' ? { subject: B, signedInAt: now.toISOString() }
      : bearer === 'tok-A-at-start' ? { subject: A, signedInAt: START.toISOString() } : bearer === 'tok-A-old' ? { subject: A, signedInAt: new Date(now.getTime() - 3_600_000).toISOString() }
      : bearer === 'tok-A-unknown' ? { subject: A } : null,
  }
  const routes = opts.routes ?? allRoutes
  if (opts.accounts !== false) for (const [id, name] of [[A, 'Founder A'], [B, 'Founder B']])
    await t.owner.query(`insert into cue.accounts(id,subject_key,display_name,notice_version,accepted_at,status,photos)
      values($1::uuid,$1::text,$2,'founder-test-2027-04',now(),'active',true)`, [id, name])
  const call: Call = async (as, method, path, o = {}) => {
    const headers: Record<string, string> = {}
    if (as) headers.authorization = 'Bearer ' + (as === 'A' ? 'tok-A' : as === 'B' ? 'tok-B' : as)
    if (o.origin) headers.origin = o.origin
    const write = method === 'POST' || method === 'PATCH'
    if (write && o.key !== null) headers['idempotency-key'] = o.key ?? crypto.randomUUID()
    if (o.version != null) headers['if-match'] = `"${o.version}"`
    let body: string | undefined
    if (write) { body = o.raw ?? JSON.stringify(o.body ?? {}); headers['content-type'] = 'application/json' }
    const res = await handle(new Request('https://svc.test/api/v1' + path, { method, headers, body }), deps, routes)
    const text = await res.text()
    return { status: res.status, json: text ? JSON.parse(text) : null, headers: res.headers }
  }
  return { call, logs, db: t.db, owner: t.owner as Sql, setNow: (d: Date) => { now = d }, now: () => now, close: t.close }
}
