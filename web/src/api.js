// The only way the screens reach private records: signed requests to the CueWho service.
import { StoreError } from './plan.js'

// Characters the service refuses to keep: NUL and the other control characters (a tab and line ends are fine), and
// either half of a broken character pair. Pasted text can carry them unseen, so they are taken out before sending;
// the member could not find one to remove. The three that separate words or lines (vertical tab, form feed, NEL)
// become a space, so the words either side stay apart. The screen's own copy is left as it is.
const SEPARATES = /[\u000B\u000C\u0085]/g
const UNKEEPABLE = /[\u0000-\u0008\u000E-\u001F\u007F-\u009F]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g
/** A request body (or any part of one) with every text in it cleaned. */
export function tidy(v) {
  if (typeof v === 'string') return v.replace(SEPARATES, ' ').replace(UNKEEPABLE, '')
  if (Array.isArray(v)) return v.map(tidy)
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidy(x)]))
  return v
}

export function createApi(base, auth) {
  async function send(method, path, { body, key, version }) {
    const headers = { authorization: 'Bearer ' + await auth.token() }
    if (body !== undefined) headers['content-type'] = 'application/json'
    if (key) headers['idempotency-key'] = key
    if (version != null) headers['if-match'] = `"${version}"`
    try { return await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(tidy(body)), cache: 'no-store' }) }
    catch { throw new StoreError('E12', 'Could not reach CueWho. Your text is still here. Try again.', true) }
  }
  /** Resolves with the response data, or throws a StoreError carrying the service's code and message. */
  async function request(method, path, opts = {}) {
    let res = await send(method, path, opts)
    if (res.status === 401) {
      // A valid sign-in that is too old for this step (export, deleting the account). Nothing is retried and the
      // member stays signed in; the screen asks them to sign in again.
      let first = null
      try { first = await res.clone().json() } catch { /* handled as an ordinary 401 below */ }
      if (first?.error?.recent) throw new StoreError('E13', first.error.message ?? 'Sign in again to confirm it is you.', false, { recent: true })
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
