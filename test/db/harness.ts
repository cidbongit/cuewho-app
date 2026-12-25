// Test harness: an in-process PostgreSQL 17 with every migration applied.
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Db, Sql } from '../../supabase/functions/_shared/types.ts'

export type TestDb = { owner: Sql; db: Db; close(): Promise<void>; /** A copy of the whole database as it is now. */ dump(): Promise<Blob | File> }
const DIR = 'supabase/migrations'

/** A new database with every migration applied; or, given a copy made by dump(), that copy brought back as a database. */
export async function freshDb(from?: Blob | File): Promise<TestDb> {
  const pg = from ? new PGlite({ loadDataDir: from }) : new PGlite()
  if (!from) {
    for (const f of readdirSync(DIR).filter(f => f.endsWith('.sql')).sort()) await pg.exec(readFileSync(join(DIR, f), 'utf8'))
    // A stand-in for Supabase's sign-in table, with the two test members in it. Deleting an account removes its row here.
    await pg.exec(`create schema auth; create table auth.users(id uuid primary key, email text);
      insert into auth.users values ('00000000-0000-4000-8000-0000000000a1', 'a@example.test'), ('00000000-0000-4000-8000-0000000000b1', 'b@example.test')`)
  }
  const owner: Sql = { query: async (text, params) => (await pg.query(text, params as any[])).rows as any[] }
  const hasRole = (await owner.query(`select 1 from pg_roles where rolname='cue_service'`)).length > 0
  const db: Db = {
    tx: (accountId, fn) => pg.transaction(async tx => {
      if (hasRole) await tx.exec('SET LOCAL ROLE cue_service; SET LOCAL search_path = cue, pg_catalog')
      await tx.query(`select set_config('cue.account_id', $1, true)`, [accountId ?? ''])
      return fn({ query: async (text, params) => (await tx.query(text, params as any[])).rows as any[] })
    }) as Promise<any>,
  }
  return { owner, db, close: () => pg.close(), dump: () => pg.dumpDataDir('none') }
}
