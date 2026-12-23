// Sign-in for the live build: Supabase Auth, emailed 6-digit code, invited addresses only.
// The browser keeps Supabase's session and nothing else. Private records never touch browser storage.
import { createClient } from '@supabase/supabase-js'

export function createAuth() {
  const client = createClient(__SUPABASE_URL__, __SUPABASE_KEY__, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } })
  let ended = () => {}
  return {
    /** Always resolves the same way, so the page cannot be used to learn which addresses are invited. */
    async requestCode(email) { try { await client.auth.signInWithOtp({ email, options: { shouldCreateUser: false } }) } catch { /* same answer either way */ } },
    async verifyCode(email, code) {
      const { error } = await client.auth.verifyOtp({ email, token: code, type: 'email' })
      if (error) throw new Error('That code did not work. Check it, or ask for a new one.')
    },
    async signedIn() { return !!(await client.auth.getSession()).data.session },
    async token() { return (await client.auth.getSession()).data.session?.access_token ?? '' },
    async refresh() { const { data, error } = await client.auth.refreshSession(); return !error && !!data.session },
    /** Throws if the service could not be told, so the screen never claims a sign-out that did not happen. */
    async signOut(everywhere) { const { error } = await client.auth.signOut({ scope: everywhere ? 'global' : 'local' }); if (error) throw new Error('Could not sign out.') },
    async forget() { await client.auth.signOut({ scope: 'local' }).catch(() => {}) },
    set ended(fn) { ended = fn }, get ended() { return ended },
  }
}
