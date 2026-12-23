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
  async function check() {
    if (!running || told || busy || !visible() || now() - last < 60_000) return
    last = now(); busy = true
    try {
      const r = await fetchFn('/', { cache: 'no-store', credentials: 'omit' })
      const published = r.ok ? scriptIn(await r.text()) : null
      if (published && published !== running) { told = true; show(published) }
    } catch { /* offline or blocked: try again later */ } finally { busy = false }
  }
  onVisible(check)
  every(check, 10 * 60_000)
  return { check }
}
