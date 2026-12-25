// The service-backed store. It keeps the in-memory copy the screens read (`db`) in step with the service,
// and saves each change by sending the requests plan() works out. Nothing is written to browser storage.
import { plan } from './plan.js'
import { toMirror } from './map.js'

const KINDS = [['people', 'person', '/people'], ['facts', 'fact', '/facts'], ['links', 'link', '/links'], ['tasks', 'task', '/tasks'], ['events', 'event', '/events']]

/**
 * Make `target` equal to `source` without replacing the objects inside it, so a screen that is holding one of them
 * (a call card, the question's settings) keeps holding the live one. Arrays are replaced whole. `keep` names keys
 * of the top object that belong to this sitting only and are left alone.
 */
export function settle(target, source, keep = []) {
  const plain = v => v && typeof v === 'object' && !Array.isArray(v)
  for (const k of Object.keys(target)) if (!(k in source) && !keep.includes(k)) delete target[k]
  for (const [k, v] of Object.entries(source)) {
    if (keep.includes(k) && k in target) continue
    if (plain(v) && plain(target[k])) settle(target[k], v); else target[k] = v
  }
  return target
}
const newestFirst = (a, b) => String(b.at ?? '').localeCompare(String(a.at ?? ''))

export function createServiceStore(api) {
  // One-time keys. A step keeps its key until the whole save has gone through, so pressing Save again after a lost
  // answer replays what the service already holds and never writes it twice. Keys are per step: if the member edits
  // one part and retries, only that part is new. The screen's made-up ids differ on every attempt, so they are
  // replaced by their order before a step is compared with the last attempt.
  let keys = new Map(), keysAt = 0
  // A picture is long. It is compared by its length and a short fingerprint, so the one-time keys stay small.
  const brief = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193); return '~' + s.length + ':' + (h >>> 0).toString(16) }
  function keysFor(steps) {
    if (Date.now() - keysAt > 600_000) keys = new Map()
    keysAt = Date.now()
    const locals = steps.flatMap(s => Object.values(s.makes ?? {}))
    const neutral = v => typeof v === 'string' ? (locals.includes(v) ? '#' + locals.indexOf(v) : v.length > 512 ? brief(v) : v) : Array.isArray(v) ? v.map(neutral) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, neutral(x)])) : v
    const seen = new Map()
    return steps.map(s => {
      let sig = JSON.stringify(neutral({ m: s.method, p: s.path, b: s.body, v: s.version ?? null }))
      const n = (seen.get(sig) ?? 0) + 1; seen.set(sig, n); sig += '#' + n // two identical steps in one save are still two saves
      if (!keys.has(sig)) keys.set(sig, crypto.randomUUID())
      return keys.get(sig)
    })
  }

  async function all(path) {
    const items = []
    for (let cursor = ''; ;) {
      const page = await api.request('GET', `${path}?limit=500${cursor ? '&cursor=' + cursor : ''}`)
      items.push(...page.items)
      if (!page.next) return items
      cursor = page.next
    }
  }
  const userOf = (a, was = {}) => ({ areas: [], goal: '', metrics: false, ...was, id: a.id, name: a.displayName, zone: a.timezone, remind: a.reminders, v: a.version, photos: !!a.photos, noticeCurrent: !!a.noticeCurrent, cardColour: a.cardColour ?? 'violet',
    points: a.cardColour !== undefined, // the service of release 2D.1 or later: it keeps several numbers and the card colour
    merge: a.undoDays !== undefined, undoDays: a.undoDays ?? 0, // the service of release 2D.2 or later: contact photos, and merges that can be undone
    many: a.contactCards !== undefined, // the service of release 2E.3 or later: a contact can have more than one card
    own: Array.isArray(a.cards), maxCards: a.maxCards ?? 0, // the service of release 2E.2 or later: it keeps the member's own cards
    myCards: (a.cards ?? []).map(c => ({ ...c, phones: [...(c.phones ?? [])], hidden: [...(c.hidden ?? [])] })) })
  /** Put a service row into db[list], keeping the same object if the screens already hold it. */
  function merge(list, row) {
    const have = list.find(x => x.id === row.id)
    if (!have) { list.push(row); return }
    for (const k of Object.keys(have)) delete have[k]
    Object.assign(have, row)
  }

  /**
   * Fill db with everything the member has stored. Everything is read first and put in place together, and if a
   * later reading has started meanwhile this one is dropped: the later one saw what the service held more recently.
   */
  let readings = 0
  async function loadAll(db) {
    const mine = ++readings, got = {}
    const account = await api.request('GET', '/account')
    for (const [list, kind, path] of KINDS) {
      const rows = await all(path)
      got[list] = rows.filter(r => kind !== 'link' || r.active).map(r => toMirror(kind, r))
    }
    got.events.sort((a, b) => b.date.localeCompare(a.date))
    got.projects = (await all('/projects')).map(r => toMirror('project', r))
    const runs = (await all('/requests')).map(r => toMirror('run', r))
    if (mine !== readings) return
    db.user = userOf(account, db.user)
    Object.assign(db, got)
    // A shortlist the screen is already holding is updated in place, so an open card or draft sees it go out of date.
    const held = new Map((db.runs ?? []).map(r => [r.id, r]))
    db.runs = runs.map(r => { const have = held.get(r.id); if (!have) return r; if (r.stale) have.undo = null; return settle(have, r, ['undo']) }).sort(newestFirst)
  }

  const shots = new Map()
  return {
    /** The member's account, or null before the notice is accepted. */
    async account() { try { return await api.request('GET', '/account') } catch (e) { if (e.code === 'E01') return null; throw e } },
    createAccount(body, key) { return api.request('POST', '/account', { body, key }) },
    loadAll,
    /** Send one save. Returns the ids the service gave to things the screen created. */
    async save(before, after, opts) {
      const p = plan(before, after, opts), stepKeys = keysFor(p.steps)
      const ids = new Map(), versions = new Map(), receipts = []
      let made = null
      const swap = v => typeof v === 'string' ? ids.get(v) ?? v : Array.isArray(v) ? v.map(swap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v
      for (let i = 0; i < p.steps.length; i++) {
        const s = p.steps[i]
        const version = s.version && typeof s.version === 'object' ? versions.get(s.version.of) : s.version
        let data
        try { data = await api.request(s.method, s.path.map(swap).join(''), { body: swap(s.body), key: stepKeys[i], version }) }
        catch (e) {
          if (s.erase && e.code === 'E12') e.message = 'Could not reach CueWho. Try again to finish deleting.'
          // An earlier step of this save is already on the service. The screen must say so, not "not saved". Pressing
          // the button again replays those steps from their one-time keys and sends only what is left.
          if (i > 0 && e && typeof e === 'object') e.partial = true
          throw e
        }
        for (const [slot, local] of Object.entries(s.makes ?? {})) {
          const made = slot === 'self' ? data : data?.[slot]
          if (made?.id) { ids.set(local, made.id); versions.set(local, made.version) }
        }
        if (s.method === 'PATCH' && data?.id) versions.set(data.id, data.version)
        if ((s.erase || s.receipt) && data?.code) receipts.push(data.code)
        if (s.receipt) made = data
        if (s.erase || s.receipt) shots.clear() // a deleted photo is not kept in memory either, nor one a merge has set aside
      }
      keys = new Map()
      return { ids, touched: p.touched.map(id => ids.get(id) ?? id), account: p.account, runs: (p.runs ?? []).map(id => ids.get(id) ?? id), projects: !!p.projects, receipts, made, reload: !!p.reload }
    },
    /** Re-read the people a save touched, so the screens show what the service holds. */
    async refresh(db, result) {
      if (result.reload) return loadAll(db) // something was deleted: read everything again
      for (const pid of result.touched ?? []) {
        let b
        try { b = await api.request('GET', '/people/' + pid) } catch (e) { if (e.code === 'E14') continue; throw e }
        merge(db.people, toMirror('person', b.person))
        const keep = { facts: new Set(b.facts.map(r => r.id)), tasks: new Set(b.tasks.map(r => r.id)), events: new Set(b.events.map(r => r.id)), links: new Set(b.links.filter(l => l.active).map(r => r.id)) }
        db.facts = db.facts.filter(x => x.pid !== pid || keep.facts.has(x.id))
        db.tasks = db.tasks.filter(x => x.pid !== pid || keep.tasks.has(x.id))
        db.events = db.events.filter(x => x.pid !== pid || keep.events.has(x.id))
        db.links = db.links.filter(x => (x.via !== pid && x.target !== pid) || keep.links.has(x.id))
        for (const r of b.facts) merge(db.facts, toMirror('fact', r))
        for (const r of b.tasks) merge(db.tasks, toMirror('task', r))
        for (const r of b.events) merge(db.events, toMirror('event', r))
        for (const r of b.links) if (r.active) merge(db.links, toMirror('link', r))
      }
      db.events.sort((a, b) => b.date.localeCompare(a.date))
      if (result.account) db.user = userOf(await api.request('GET', '/account'), db.user)
      if (result.projects) {
        const rows = (await all('/projects')).map(r => toMirror('project', r))
        db.projects = rows.map(r => { const have = db.projects.find(x => x.id === r.id); return have ? settle(have, r) : r })
      }
      for (const id of result.runs ?? []) {
        let row
        try { row = toMirror('run', await api.request('GET', '/requests/' + id)) }
        catch (e) { if (e.code !== 'E14') throw e; db.runs = db.runs.filter(x => x.id !== id); continue } // deleted on another device
        const have = db.runs.find(x => x.id === id)
        if (have) settle(have, row, ['undo']); else db.runs.unshift(row)
      }
      if (result.runs?.length) db.runs.sort(newestFirst)
    },
    /** A selfie or a kept card picture, as a picture address the page can show. Held for this sitting only, never in browser storage. */
    async photo(id) {
      if (!shots.has(id)) shots.set(id, 'data:image/jpeg;base64,' + (await api.request('GET', '/photos/' + id)).jpeg)
      return shots.get(id)
    },
    forgetPhotos() { shots.clear() },
    /** Accept a newer privacy notice. */
    acceptNotice(noticeVersion) { return api.request('POST', '/account/notice', { body: { noticeVersion }, key: crypto.randomUUID() }) },
    /** Everything the member has saved, built by the service for this one call. Needs a sign-in from the last ten minutes. */
    async exportAll() {
      const { ticket } = await api.request('POST', '/export', { key: crypto.randomUUID() })
      return api.request('GET', '/export/' + ticket)
    },
    /** Delete the whole account and its sign-in. Resolves with the receipt code. Needs a sign-in from the last ten minutes. */
    async eraseAccount() { return (await api.request('POST', '/account/erase', { body: { confirm: 'DELETE' }, key: crypto.randomUUID() })).code },
  }
}
