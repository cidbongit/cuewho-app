// The database adapter used when the service runs for real: postgres.js through a transaction pooler.
// Kept apart from the entry file so the driver test exercises exactly this wiring.
import type { Db, Sql } from './types.ts'

type Tx = { unsafe(text: string, params?: unknown[]): Promise<unknown[]> }
type Pg = { begin<T>(fn: (tx: Tx) => Promise<T>): Promise<unknown> }

export function pgDb(pg: Pg): Db {
  return {
    tx: (accountId, fn) => pg.begin(async tx => {
      await tx.unsafe('set local search_path = cue, pg_catalog')
      // The account is set for this transaction only, as a bound parameter, and only after the token was verified.
      await tx.unsafe(`select set_config('cue.account_id', $1, true)`, [accountId ?? ''])
      const sql: Sql = { query: (text, params = []) => tx.unsafe(text, params) as Promise<never[]> }
      return fn(sql)
    }) as Promise<never>,
  }
}
