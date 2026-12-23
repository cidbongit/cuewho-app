// The only way the screens reach private records: signed requests to the CueWho service.
import { StoreError } from './plan.js'

export function createApi(base, auth) {
  async function send(method, path, { body, key, version }) {
    const headers = { authorization: 'Bearer ' + await auth.token() }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (key) headers['idempotency-key'] = key
    if (version != null) headers['if-match'] = `"${version}"`
    try { return await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: 'no-store' }) }
    catch { throw new StoreError('E12', 'Could not reach CueWho, so nothing was saved. Your text is still here. Try again.', true) }
  }
  /** Resolves with the response data, or throws a StoreError carrying the service's code and message. */
  async function request(method, path, opts = {}) {
    let res = await send(method, path, opts)
    if (res.status === 401) {
      // The sign-in token has run out or the session was ended elsewhere: refresh once and replay with the same key.
      if (await auth.refresh()) res = await send(method, path, opts)
      if (res.status === 401) { auth.ended?.(); throw new StoreError('E13', 'Sign in again to continue. Your text is still here.') }
    }
    let json = null
    try { json = await res.json() } catch { /* an empty or broken body is handled below */ }
    if (!res.ok || !json) throw new StoreError(json?.error?.code ?? 'E99', json?.error?.message ?? 'Something went wrong. Nothing was saved.', !!json?.error?.retryable, { matches: json?.error?.matches, status: res.status })
    return json.data
  }
  return { request }
}
