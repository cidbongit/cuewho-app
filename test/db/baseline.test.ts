import { test, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { freshDb } from './harness.ts'

test('baseline applies unchanged on PostgreSQL 17', async () => {
  const t = await freshDb()
  expect((await t.owner.query<{ v: string }>('select version() v'))[0].v).toMatch(/^PostgreSQL 17\./)
  const n = async (q: string) => (await t.owner.query<{ n: number }>(q))[0].n
  expect(await n(`select count(*)::int n from information_schema.tables where table_schema='cue'`)).toBe(25) // the pack’s 18, the deletion ledger (1C), meetings (2A), photos (2B), contact points (2D.1), merges (2D.2) the member’s own cards (2E.2) and a contact’s other cards (2E.3)
  expect(await n(`select count(*)::int n from pg_policies where schemaname='cue'`)).toBe(24)
  expect(await n(`select count(*)::int n from pg_class c join pg_namespace s on s.oid=c.relnamespace
    where s.nspname='cue' and c.relkind='r' and c.relrowsecurity and c.relforcerowsecurity`)).toBe(25) // the ledger has row security and no policy: closed to everyone
  expect(await n(`select count(*)::int n from information_schema.tables where table_schema='public'`)).toBe(0)
  await t.close()
})

test('migration 1 is the pack file, byte for byte', () => {
  const sha = createHash('sha256').update(readFileSync('supabase/migrations/20261223000001_cue_personal_baseline.sql')).digest('hex')
  expect(sha).toBe('c2dfd2ca4045e61eb361fecffff7ce9589aa3a7e486e1c519a4232cf9df6bce8')
})
