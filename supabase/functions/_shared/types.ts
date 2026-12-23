// Shared types for the CueWho service. No runtime dependencies: runs in Deno and Node.
export type Sql = { query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]> }
export type Db = { tx<T>(accountId: string | null, fn: (sql: Sql) => Promise<T>): Promise<T> }
