// Sign-in for the local build only: talks to the dev server's stand-in for the sign-in service.
// Same shape as auth.js. Never bundled into the live build (tools/build.mjs picks one or the other).
const KEY = 'sb-dev-auth-token'
export function createAuth() {
  let ended = () => {}
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') } catch { return null } }
  const post = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return {
    async requestCode(email) { await post('/__auth/code', { email }).catch(() => {}) },
    async verifyCode(email, code) {
      const res = await post('/__auth/verify', { email, code })
      if (!res.ok) throw new Error('That code did not work. Check it, or ask for a new one.')
      localStorage.setItem(KEY, JSON.stringify(await res.json()))
    },
    async signedIn() { return !!read() },
    async token() { return read()?.token ?? '' },
    async refresh() { const s = read(); if (!s) return false; const res = await post('/__auth/refresh', s); return res.ok },
    async signOut(everywhere) { const s = read(); if (s) { const res = await post('/__auth/signout', { ...s, everywhere }); if (!res.ok) throw new Error('Could not sign out.') } localStorage.removeItem(KEY) },
    forget() { localStorage.removeItem(KEY) },
    set ended(fn) { ended = fn }, get ended() { return ended },
  }
}
