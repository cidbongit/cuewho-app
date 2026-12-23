// CueWho service: the Supabase Edge Function entry. All behaviour lives in ../_shared; this file only wires
// the three things that differ from the test setup: the database login, the sign-in check and the allowed origin.
// Secrets it reads: CUE_DB_URL (the pooled connection string for the restricted login cue_service). Never logged.
import postgres from 'npm:postgres@3.4.5'
import { handle } from '../_shared/http.ts'
import { routes } from '../_shared/routes/index.ts'
import type { Db, Deps, Sql } from '../_shared/types.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? ''
const API_KEY = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? Deno.env.get('SUPABASE_ANON_KEY') ?? ''
// Transaction-mode pooling needs prepared statements off.
const pg = postgres(Deno.env.get('CUE_DB_URL') ?? '', { prepare: false, max: 4, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} })

const db: Db = {
  tx: (accountId, fn) => pg.begin(async tx => {
    await tx.unsafe('set local search_path = cue, pg_catalog')
    // The account is set for this transaction only, as a bound parameter, and only after the token was verified.
    await tx.unsafe(`select set_config('cue.account_id', $1, true)`, [accountId ?? ''])
    const sql: Sql = { query: (text, params = []) => tx.unsafe(text, params as never[]) as unknown as Promise<never[]> }
    return fn(sql)
  }) as Promise<never>,
}

/** Refuse to serve unless the database login is the restricted one: not an owner, no superuser, no row-rule bypass. */
let safe: Promise<boolean> | null = null
const loginIsRestricted = () => safe ??= pg`select current_user as u, rolsuper as s, rolbypassrls as b from pg_roles where rolname = current_user`
  .then(r => r[0]?.u === 'cue_service' && r[0].s === false && r[0].b === false)
  .catch(() => { safe = null; return false })

const deps: Deps = {
  db,
  // Supabase Auth checks the signature and that the session still exists, so a session ended elsewhere is refused here.
  verify: async bearer => {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { authorization: `Bearer ${bearer}`, apikey: API_KEY } })
      if (!res.ok) return null
      const user = await res.json()
      return typeof user?.id === 'string' ? { subject: user.id } : null
    } catch { return null }
  },
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
  log: line => console.log(JSON.stringify(line)), // trace, route, status, milliseconds: nothing else
  origins: ['https://test.cuewho.com'],
}

Deno.serve(async req => {
  if (!(await loginIsRestricted())) return new Response(JSON.stringify({ error: { code: 'E99', message: 'CueWho is not available right now.', retryable: true } }), { status: 500, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
  return handle(req, deps, routes)
})
