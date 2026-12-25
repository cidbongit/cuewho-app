// "A new version is available." A tab left open keeps running the script it loaded; on 23 December 2026 that made a
// founder see the previous release's message after the new one was published. The page now notices and says so.
import { test, expect, vi } from 'vitest'
import { scriptIn, watchVersion } from '../../web/src/version.js'

const page = (name: string) => `<!doctype html><html><head><link rel="stylesheet" href="styles.814085d39970317f.css"></head><body><script type="module" src="${name}"></script></body></html>`
const env = (answers: Array<string | Error | number>, running: string | null = 'app.aaaaaaaaaaaaaaaa.js') => {
  let visible = true, onVisible = () => {}, now = 1_000_000; const calls: any[] = [], shown: string[] = []
  const fetchFn = vi.fn(async (url: string, init: any) => { calls.push([url, init]); const a = answers.shift() ?? page(running ?? 'app.aaaaaaaaaaaaaaaa.js')
    if (a instanceof Error) throw a; if (typeof a === 'number') return { ok: false, status: a, text: async () => '' }; return { ok: true, status: 200, text: async () => a } })
  const w = watchVersion({ running, fetchFn, show: (name: string) => shown.push(name), now: () => now, visible: () => visible, onVisible: (fn: () => void) => { onVisible = fn }, every: () => {} })
  return { w, calls, shown, back: () => { visible = true; onVisible() }, hide: () => { visible = false }, later: (ms: number) => { now += ms } }
}

test('the script name is read from a page, whatever the order of its attributes', () => {
  expect(scriptIn(page('app.25013b55e5f8f351.js'))).toBe('app.25013b55e5f8f351.js')
  expect(scriptIn('<script src="app.0123456789abcdef.js" type="module"></script>')).toBe('app.0123456789abcdef.js')
  for (const html of ['', '<p>Maintenance</p>', '<script src="https://elsewhere.example/app.0123456789abcdef.js"></script>', '<script src="app.js"></script>', '<script src="other.0123456789abcdef.js"></script>']) expect([html, scriptIn(html)]).toEqual([html, null])
})
test('when the published page names a different script, the member is told once, and it is not asked again', async () => {
  const e = env([page('app.bbbbbbbbbbbbbbbb.js')])
  await e.w.check()
  expect(e.shown).toEqual(['app.bbbbbbbbbbbbbbbb.js'])
  e.later(3_600_000); await e.w.check(); e.back(); await new Promise(r => setTimeout(r, 0))
  expect(e.shown.length).toBe(1); expect(e.calls.length).toBe(1)
})
test('the same script, a page that cannot be read, an error page or no network: nothing is shown', async () => {
  const e = env([page('app.aaaaaaaaaaaaaaaa.js'), '<p>Maintenance</p>', 503, new Error('offline')])
  for (let i = 0; i < 4; i++) { await e.w.check(); e.later(120_000) }
  expect(e.shown).toEqual([]); expect(e.calls.length).toBe(4)
})
test('the check carries nothing about the member, is never answered from a cache, and is at most once a minute', async () => {
  const e = env([])
  await e.w.check(); await e.w.check(); e.later(30_000); await e.w.check()
  expect(e.calls).toEqual([['/', { cache: 'no-store', credentials: 'omit' }]])
  e.later(31_000); await e.w.check(); expect(e.calls.length).toBe(2)
})
test('it does not check while the tab is hidden, and checks when the member comes back to it', async () => {
  const e = env([page('app.aaaaaaaaaaaaaaaa.js'), page('app.cccccccccccccccc.js')])
  await e.w.check(); e.later(120_000); e.hide(); await e.w.check()
  expect(e.calls.length).toBe(1) // hidden: nothing asked
  e.back(); await new Promise(r => setTimeout(r, 0))
  expect(e.calls.length).toBe(2); expect(e.shown).toEqual(['app.cccccccccccccccc.js'])
})
test('a page that does not know its own script name (a local build) never checks', async () => {
  const e = env([page('app.bbbbbbbbbbbbbbbb.js')], null)
  await e.w.check(); expect(e.calls.length).toBe(0); expect(e.shown).toEqual([])
})

// 25 December 2026: a founder's phone kept an old page across a release that changed the privacy notice. The old page
// offered the old notice, which the service refused, and the bar could not be seen under the notice screen. The
// screens can now ask outright whether this page is out of date.
test('asked outright, the page says whether a different build is published, without waiting its minute, and shows the bar', async () => {
  const e = env([page('app.aaaaaaaaaaaaaaaa.js'), page('app.bbbbbbbbbbbbbbbb.js'), page('app.bbbbbbbbbbbbbbbb.js')])
  expect(await e.w.stale()).toBe(false); expect(e.shown).toEqual([])
  expect(await e.w.stale()).toBe(true); expect(e.shown).toEqual(['app.bbbbbbbbbbbbbbbb.js'])       // straight away, not a minute later
  expect(await e.w.stale()).toBe(true); expect(e.shown).toEqual(['app.bbbbbbbbbbbbbbbb.js'])       // the bar is shown once
  expect(e.calls.every(c => c[0] === '/' && c[1].cache === 'no-store' && c[1].credentials === 'omit')).toBe(true)
})
test('asked outright with no network, an error page or an unreadable page, the answer is no; a local build is never out of date', async () => {
  const e = env([new Error('offline'), 503, '<html>no script here</html>'])
  expect([await e.w.stale(), await e.w.stale(), await e.w.stale()]).toEqual([false, false, false]); expect(e.shown).toEqual([])
  const local = env([page('app.bbbbbbbbbbbbbbbb.js')], null)
  expect(await local.w.stale()).toBe(false); expect(local.calls).toEqual([])
})
