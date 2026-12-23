// Shared types for the CueWho service. No runtime dependencies: runs in Deno and Node.
export type Sql = { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> }
export type Db = { tx<T>(accountId: string | null, fn: (sql: Sql) => Promise<T>): Promise<T> }

export type Verifier = (bearer: string) => Promise<{ subject: string } | null>
export type LogLine = { traceId: string; route: string; status: number; ms: number }
export type Deps = { db: Db; verify: Verifier; now: () => Date; uuid: () => string; log: (l: LogLine) => void; origins: string[] }
/** What a route sees. accountId comes only from the verified sign-in token. today is the Africa/Lagos day. */
export type Ctx = { sql: Sql; accountId: string; now: Date; today: string; uuid: () => string }
export type Route = {
  method: 'GET' | 'POST' | 'PATCH'
  path: string            // '/people/:id'
  name: string            // used in logs and receipts; never contains user text
  edit?: boolean          // needs If-Match
  open?: boolean          // account row not required
  run(ctx: Ctx, params: Record<string, string>, body: unknown, version: number | null): Promise<{ status: number; data: unknown }>
}
