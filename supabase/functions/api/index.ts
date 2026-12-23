// CueWho service: the Supabase Edge Function entry. All behaviour lives in ../_shared; this file only wires
// the three things that differ from the test setup: the database login, the sign-in check and the allowed origin.
//
// The database login. The service talks to the database only as cue_service, a login that owns nothing and cannot
// bypass the row rules. Its password was generated inside the database and is kept in Supabase Vault: nobody typed
// it and nothing outside the project holds it. On a cold start this file reads it once over the project's own
// database address (SUPABASE_DB_URL, which every edge function is given), closes that connection, and connects
// again as cue_service. If a secret named CUE_DB_URL is set (for example a pooled address) it is used instead.
// Neither address is ever logged.
import postgres from 'npm:postgres@3.4.5'
import { handle } from '../_shared/http.ts'
import { signedInAt } from '../_shared/signin.ts'
import { routes } from '../_shared/routes/index.ts'
import { pgDb } from '../_shared/pg.ts'
import { publishableKey, serviceLogin } from '../_shared/login.ts'
import type { Db, Deps } from '../_shared/types.ts'

const env = (name: string) => Deno.env.get(name) ?? ''
const SUPABASE_URL = env('SUPABASE_URL')
const API_KEY = publishableKey({ SUPABASE_PUBLISHABLE_KEYS: env('SUPABASE_PUBLISHABLE_KEYS'), SUPABASE_PUBLISHABLE_KEY: env('SUPABASE_PUBLISHABLE_KEY') || undefined, SUPABASE_ANON_KEY: env('SUPABASE_ANON_KEY') || undefined })

async function address(): Promise<string> {
  if (env('CUE_DB_URL')) return env('CUE_DB_URL')
  const owner = env('SUPABASE_DB_URL')
  const boot = postgres(owner, { prepare: false, max: 1, idle_timeout: 5, connect_timeout: 10, onnotice: () => {} })
  try {
    const rows = await boot`select decrypted_secret as s from vault.decrypted_secrets where name = 'cue_service_login'`
    return serviceLogin(owner, rows[0]?.s ?? '')
  } finally { await boot.end({ timeout: 2 }).catch(() => {}) }
}

/** Connect once per instance, and refuse to serve unless the login is the restricted one: not an owner, no superuser, no row-rule bypass. */
let service: Promise<Db | null> | null = null
const connect = () => service ??= (async () => {
  // Statements are not prepared, so the same code works through a transaction-mode pooler.
  const pg = postgres(await address(), { prepare: false, max: 4, idle_timeout: 20, connect_timeout: 10, onnotice: () => {} })
  const who = await pg`select current_user as u, rolsuper as s, rolbypassrls as b from pg_roles where rolname = current_user`
  if (who[0]?.u === 'cue_service' && who[0].s === false && who[0].b === false) return pgDb(pg as never)
  await pg.end({ timeout: 2 }).catch(() => {})
  return null
})().catch(() => null)

const deps: Omit<Deps, 'db'> = {
  // Supabase Auth checks the signature and that the session still exists, so a session ended elsewhere is refused here.
  verify: async bearer => {
    try {
      const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { authorization: `Bearer ${bearer}`, apikey: API_KEY } })
      if (!res.ok) return null
      const user = await res.json()
      if (typeof user?.id !== 'string') return null
      // The token has just been accepted by Supabase, so its own record of when a code was entered can be read.
      // (The user's last_sign_in_at is not used: it moves on every token renewal.)
      return { subject: user.id, signedInAt: signedInAt(bearer)?.toISOString() ?? null }
    } catch { return null }
  },
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
  log: line => console.log(JSON.stringify(line)), // trace, route, status, milliseconds: nothing else
  origins: ['https://test.cuewho.com'],
}

Deno.serve(async req => {
  const db = await connect()
  if (!db) {
    service = null // try again on the next request instead of staying closed for the life of the instance
    return new Response(JSON.stringify({ error: { code: 'E99', message: 'CueWho is not available right now.', retryable: true } }), { status: 500, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
  }
  return handle(req, { ...deps, db }, routes)
})
