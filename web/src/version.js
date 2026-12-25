// "A new version of CueWho is available."
// A tab left open keeps running the script it loaded. The published page names its script by its content, so a new
// release has a new name: this reads the published page now and then and compares. The request carries no sign-in
// and nothing about the member. Nothing is reloaded for them: they choose when, so nothing being typed is lost.

/** The content-named script a page points at, or null. */
export function scriptIn(html) {
  const m = /<script\b[^>]*\bsrc="(app\.[0-9a-f]{16}\.js)"/.exec(String(html ?? ''))
  return m ? m[1] : null
}

/**
 * @param {{running: string|null, fetchFn: Function, show: (name: string) => void, now?: () => number,
 *          visible?: () => boolean, onVisible?: (fn: () => void) => void, every?: (fn: () => void, ms: number) => void}} o
 */
export function watchVersion({ running, fetchFn, show, now = () => Date.now(), visible = () => true, onVisible = () => {}, every = () => {} }) {
  let last = -Infinity, told = false, busy = false
  /** The script the published page names now, or null when it cannot be read. */
  async function published() {
    try {
      const r = await fetchFn('/', { cache: 'no-store', credentials: 'omit' })
      return r.ok ? scriptIn(await r.text()) : null
    } catch { return null } // offline or blocked
  }
  const differs = name => { const yes = !!name && name !== running; if (yes && !told) { told = true; show(name) } return yes }
  async function check() {
    if (!running || told || busy || !visible() || now() - last < 60_000) return
    last = now(); busy = true
    try { differs(await published()) } finally { busy = false }
  }
  /**
   * Asked outright, now: is this page out of date? For the moment the answer matters (a notice this page cannot
   * offer, a refusal it cannot explain), so it does not wait its minute. Shows the bar too. Unreadable means no.
   */
  async function stale() {
    if (!running) return false
    last = now()
    return differs(await published())
  }
  onVisible(check)
  every(check, 10 * 60_000)
  return { check, stale }
}
