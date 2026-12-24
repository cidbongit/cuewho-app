// Shared types for the CueWho service. No runtime dependencies: runs in Deno and Node.
export type Sql = { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> }
export type Db = { tx<T>(accountId: string | null, fn: (sql: Sql) => Promise<T>): Promise<T> }

/** signedInAt is when this session last signed in with a fresh code (ISO time), if the sign-in service says. */
export type Verifier = (bearer: string) => Promise<{ subject: string; signedInAt?: string | null } | null>
export type LogLine = { traceId: string; route: string; status: number; ms: number }
export type Deps = { db: Db; verify: Verifier; now: () => Date; uuid: () => string; log: (l: LogLine) => void; origins: string[] }
/** What a route sees. accountId comes only from the verified sign-in token. today is the Africa/Lagos day. */
export type Ctx = { sql: Sql; accountId: string; now: Date; today: string; uuid: () => string; signedInAt: Date | null }
export type Route = {
  method: 'GET' | 'POST' | 'PATCH'
  path: string            // '/people/:id'
  name: string            // used in logs and receipts; never contains user text
  edit?: boolean          // needs If-Match
  open?: boolean          // account row not required
  maxBody?: number        // bytes; only the photo routes raise it above the pipeline's 16 KB
  bare?: boolean          // the pipeline keeps no receipt (the account row it would hang on is being removed)
  run(ctx: Ctx, params: Record<string, string>, body: unknown, version: number | null): Promise<{ status: number; data: unknown }>
}
