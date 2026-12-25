// The page shell: mounts the Personal workspace and wires the top bar. Adapted from demo 1.1's platform shell.
import { personal } from './personal.js'
import { BUILD, SIGNED_IN } from './stage.js'
import { createApi } from './api.js'
import { createServiceStore } from './store.js'
import { createAuth } from '#auth'
import { watchVersion } from './version.js'

const mount = document.getElementById('platform'), userButton = document.getElementById('platUser')
const cardsButton = document.getElementById('platCards')
const platformAccount = (html, action, description, cards = false) => {
  cardsButton.hidden = !(html && cards) // My cards: only for a signed-in member whose service keeps them
  userButton.hidden = !html
  userButton.innerHTML = html || ''
  userButton.onclick = action || null
  userButton.setAttribute('aria-label', description || 'Profile')
}
const body = document.createElement('div')
body.id = 'personalLayer'
body.innerHTML = '<a class="skip" href="#main">Skip to content</a><div id="app"></div><dialog id="panel" aria-labelledby="dialogTitle"></dialog><div id="toast" role="status" aria-live="polite"></div><div class="sr" aria-live="polite" id="say"></div>'
mount.replaceChildren(body)
// The workspace was written against `document`; give it one scoped to its own layer, as the demo does.
const scoped = new Proxy(document, {
  get(target, prop) {
    if (prop === 'body' || prop === 'documentElement') return body
    if (prop === 'querySelector') return s => body.querySelector(s)
    if (prop === 'querySelectorAll') return s => body.querySelectorAll(s)
    if (prop === 'getElementById') return s => body.querySelector('#' + CSS.escape(s))
    if (prop === 'addEventListener' || prop === 'removeEventListener') return (type, ...args) => (type === 'visibilitychange' ? target : body)[prop](type, ...args)
    const v = Reflect.get(target, prop, target)
    return typeof v === 'function' ? v.bind(target) : v
  },
  set(target, prop, val) { Reflect.set(target, prop, val); return true },
})
// Sign-in. The local build can also start already signed in as a test identity (?as=<uuid>); that path is not in the live build.
let auth = createAuth()
if (__DEV__) {
  const as = new URLSearchParams(location.search).get('as'), session = new URLSearchParams(location.search).get('session') ?? 's1'
  if (as) { let ended = () => {}; auth = { token: async () => `test:${as}:${session}`, refresh: async () => false, signedIn: async () => true, signOut: async () => {}, forget() {}, set ended(fn) { ended = fn }, get ended() { return ended } } }
}
const store = createServiceStore(createApi(__API_BASE__, auth))
let watcher = null // set below; the screens ask it whether this page is out of date
const api = personal(scoped, platformAccount, { stage: { BUILD, SIGNED_IN }, store, auth, reader: __READER__, outOfDate: () => watcher ? watcher.stale() : false })
// A reload: show a neutral page while the kept sign-in is checked, then the member's own page or the sign-in page.
api.opening()
auth.signedIn().then(yes => yes ? api.enter() : api.gate(), () => api.gate())
// A tab left open is told when a newer build is published. It is never reloaded for the member.
const newer = document.createElement('div')
newer.id = 'newVersion'; newer.hidden = true; newer.setAttribute('role', 'status')
// Reload is the member's choice, and it asks first when it would cost them something: typing not yet saved, or a
// connections file they would have to choose again.
const offer = (ask = '') => {
  newer.innerHTML = ask ? `<span>${ask}</span><button type="button" data-v="no">Not now</button><button type="button" data-v="go">Reload anyway</button>`
    : '<span>A new version of CueWho is available.</span><button type="button" data-v="ask">Reload</button>'
  newer.classList.toggle('asking', !!ask)
}
offer()
newer.onclick = e => {
  const v = e.target.closest('button')?.dataset.v; if (!v) return
  if (v === 'no') { offer(); return newer.querySelector('button').focus() }
  const lose = v === 'ask' ? api.unsaved() : ''
  if (!lose) return location.reload()
  offer(lose === 'file' ? 'Reload now? The file you chose will have to be chosen again.' : 'Reload now? What you have typed will be lost.')
  newer.querySelector('[data-v=no]').focus()
}
document.body.append(newer)
// An open form covers the page and everything on it, so while a form is open the bar sits on the form, where it can
// be seen and pressed; when the forms close it goes back to the page. (A form redraws by replacing its contents,
// which takes the bar out: it is put back each time.)
const form = document.getElementById('panel')
const place = () => { if (newer.hidden) return; const home = form?.open ? form : document.body; if (newer.parentNode !== home) home.append(newer) }
if (__DEV__) window.__cwLock = () => api.lock() // for the tests: what signing out and the idle lock do to open screens
if (form) new MutationObserver(place).observe(form, { childList: true, attributes: true, attributeFilter: ['open'] })
watcher = watchVersion({
  running: document.querySelector('script[src^="app."]')?.getAttribute('src') ?? null,
  fetchFn: (url, init) => fetch(url, init),
  show: () => { newer.hidden = false; place() },
  visible: () => document.visibilityState === 'visible',
  onVisible: fn => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fn() }),
  every: (fn, ms) => setInterval(fn, ms),
})
document.getElementById('platBrand').onclick = () => api.home()
document.getElementById('platCapture').onclick = () => api.take('capture')
cardsButton.onclick = () => api.cards()
document.getElementById('platGuide').onclick = () => api.guide()
