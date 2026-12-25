// The request pipeline. Every private read and write passes through handle():
// sign-in check, account context, one transaction, receipts for writes, limits, one envelope, one log line.
import type { Ctx, Deps, Route } from './types.ts'
import { ApiError, noAccess, notFound, signIn, unexpected } from './errors.ts'
import { lagosDay } from './rules/day.ts'

const PREFIX = '/api/v1'
const MAX_BODY = 16 * 1024

/**
 * Reads a request body as text, stopping as soon as it passes the limit, so a body larger than the route allows is
 * never held whole. A body that declares a larger size is refused before any of it is read.
 */
export async function readCapped(req: Request, limit: number, message: string): Promise<string> {
  const tooLarge = () => new ApiError(413, 'E00', message)
  const declared = Number(req.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > limit) throw tooLarge()
  if (!req.body) return ''
  const reader = req.body.getReader(), parts: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) { await reader.cancel().catch(() => {}); throw tooLarge() }
    parts.push(value)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const part of parts) { all.set(part, at); at += part.length }
  return new TextDecoder().decode(all)
}
const WRITES_PER_MINUTE = 120
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v)

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
}
function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']'
  if (v && typeof v === 'object') return '{' + Object.keys(v as object).sort().map(k => JSON.stringify(k) + ':' + canonical((v as any)[k])).join(',') + '}'
  return JSON.stringify(v) ?? 'null'
}
/** A part of the path, decoded. One that is not properly written comes out empty, which no record's id is: "not found". */
const decoded = (part: string) => { try { return decodeURIComponent(part) } catch { return '' } }
// Text the database cannot hold or the screens cannot show: a NUL, half of a character pair, and control characters
// other than a tab and the two ordinary line ends. Looked for in every name and value of a request, at any depth.
const UNKEEPABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
function keepable(v: unknown): boolean {
  if (typeof v === 'string') return !UNKEEPABLE.test(v)
  if (Array.isArray(v)) return v.every(keepable)
  if (v && typeof v === 'object') return Object.entries(v).every(([key, x]) => !UNKEEPABLE.test(key) && keepable(x))
  return true
}
function match(routes: Route[], method: string, path: string): { route: Route; params: Record<string, string> } | null {
  const parts = path.split('/').filter(Boolean)
  for (const route of routes) {
    if (route.method !== method) continue
    const want = route.path.split('/').filter(Boolean)
    if (want.length !== parts.length) continue
    const params: Record<string, string> = {}
    if (want.every((w, i) => w.startsWith(':') ? (params[w.slice(1)] = decoded(parts[i]), true) : w === parts[i])) return { route, params }
  }
  return null
}
/** Database refusals that mean "that row is not yours or is not there". Never shown as database text. */
const hidden = (e: unknown) => /row-level security|foreign key constraint/i.test(String((e as any)?.message ?? ''))
const replayRace = (e: unknown) => /operations_owner_id_key_digest_key/.test(String((e as any)?.message ?? ''))

export async function handle(req: Request, deps: Deps, routes: Route[]): Promise<Response> {
  const started = Date.now(), traceId = deps.uuid()
  const url = new URL(req.url)
  const headers: Record<string, string> = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
  const origin = req.headers.get('origin')
  if (origin && deps.origins.includes(origin)) Object.assign(headers, {
    'access-control-allow-origin': origin, vary: 'Origin',
    'access-control-allow-headers': 'authorization, content-type, idempotency-key, if-match',
    'access-control-allow-methods': 'GET, POST, PATCH, OPTIONS', 'access-control-max-age': '600',
  })
  let name = 'unmatched'
  const done = (status: number, body: unknown, extra: Record<string, string> = {}) => {
    deps.log({ traceId, route: name, status, ms: Date.now() - started })
    return new Response(body === null ? null : JSON.stringify(body), { status, headers: { ...headers, ...extra } })
  }
  const fail = (e: ApiError, extra: Record<string, string> = {}) =>
    done(e.status, { error: { code: e.code, message: e.message, retryable: e.retryable, ...e.extra }, traceId }, extra)

  try {
    if (req.method === 'OPTIONS') { name = 'preflight'; return done(204, null) }
    if (!url.pathname.startsWith(PREFIX + '/') ) return fail(notFound())
    const path = url.pathname.slice(PREFIX.length)
    if (req.method === 'GET' && path === '/health') { name = 'health'; return done(200, { data: { ok: true }, traceId }) }

    const bearer = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1]
    const who = bearer ? await deps.verify(bearer) : null
    if (!who || !isUuid(who.subject)) return fail(signIn())

    const found = match(routes, req.method, path)
    if (!found) return fail(notFound())
    const { route } = found
    name = route.name
    const params = { ...Object.fromEntries(url.searchParams), ...found.params }
    const write = route.method !== 'GET'

    let body: unknown = null, key = '', version: number | null = null
    if (write) {
      key = req.headers.get('idempotency-key') ?? ''
      if (!isUuid(key)) return fail(new ApiError(400, 'E00', 'This request is missing its one-time key.'))
      if (route.edit) {
        const m = /^"?(\d{1,15})"?$/.exec(req.headers.get('if-match') ?? '')
        if (!m) return fail(new ApiError(428, 'E15', 'This change is missing the record version.'))
        version = Number(m[1])
      }
      let raw: string
      try { raw = await readCapped(req, route.maxBody ?? MAX_BODY, route.maxBody ? 'That photo is too large.' : 'That is too much text for one save.') }
      catch (e) { if (e instanceof ApiError) return fail(e); throw e }
      try { body = JSON.parse(raw || '{}') } catch { return fail(new ApiError(400, 'E00', 'The request could not be read.')) }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return fail(new ApiError(400, 'E00', 'The request could not be read.'))
      if (!keepable(body)) return fail(new ApiError(422, 'E00', 'That text holds a character CueWho cannot keep. Remove it and try again.'))
    }

    const now = deps.now()
    const out = await deps.db.tx(who.subject, async sql => {
      const acct = await sql.query<{ status: string; epoch: number }>(
        'select status, privacy_epoch::int as epoch from accounts where id = $1::uuid', [who.subject])
      if (!route.open && acct[0]?.status !== 'active') throw noAccess()
      const at = who.signedInAt ? new Date(who.signedInAt) : null
      const ctx: Ctx = { sql, accountId: who.subject, now, today: lagosDay(now), uuid: deps.uuid, signedInAt: at && !Number.isNaN(at.getTime()) ? at : null }
      if (!write) return await route.run(ctx, params, null, null)

      const keyDigest = await sha256(key), payloadDigest = await sha256(route.method + ' ' + path + ' ' + (version ?? '') + ' ' + canonical(body))
      const seen = await sql.query<{ payload_digest: string; result: { status: number; data: unknown } }>(
        'select payload_digest, result from operations where key_digest = $1', [keyDigest])
      if (seen.length) {
        if (seen[0].payload_digest !== payloadDigest) throw new ApiError(409, 'E16', 'This key is already associated with a different submission.')
        return seen[0].result
      }
      const recent = await sql.query<{ n: number }>(
        'select count(*)::int as n from operations where created_at > $1::timestamptz', [new Date(now.getTime() - 60_000).toISOString()])
      if (recent[0].n >= WRITES_PER_MINUTE) throw new ApiError(429, 'E17', 'Too many saves in a short time. Wait a minute and try again.', true)

      const result = await route.run(ctx, params, body, version)
      if (route.bare) return result
      const epoch = acct[0]?.epoch ?? 1
      await sql.query(
        `insert into operations(id, owner_id, command, key_digest, payload_digest, epoch, state, expires_at, result, created_at, updated_at)
         values($1::uuid, $2::uuid, $3, $4, $5, $6::bigint, 'done', $7::timestamptz, $8::text::jsonb, $9::timestamptz, $9::timestamptz)`,
        [deps.uuid(), who.subject, route.name, keyDigest, payloadDigest, epoch,
          new Date(now.getTime() + 86_400_000).toISOString(), JSON.stringify(result), now.toISOString()])
      return result
    })
    return done(out.status, { data: out.data, traceId })
  } catch (e) {
    if (e instanceof ApiError) return fail(e, e.status === 429 ? { 'retry-after': '60' } : {})
    if (replayRace(e)) return fail(new ApiError(409, 'E16', 'This save is already in progress. Try again.', true))
    if (hidden(e)) return fail(notFound())
    return fail(unexpected())
  }
}
