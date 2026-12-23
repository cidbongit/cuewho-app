// When the member last proved who they are in this session.
//
// Supabase's access token carries `amr`: the steps this session has been through, each with its time. Entering an
// emailed code is a step ("otp"); the browser quietly renewing its token is recorded as "token_refresh" and is not a
// step for this purpose. The user's `last_sign_in_at` is not used: it moves on every renewal, and it is one value
// for all of a member's devices.
//
// Call this only with a token Supabase Auth has just accepted. The token is read, not verified, here.

/** The time of the latest real sign-in step in the token, or null when it names none. */
export function signedInAt(token: string): Date | null {
  try {
    const part = token.split('.')
    if (part.length !== 3) return null
    const b64 = part[1].replace(/-/g, '+').replace(/_/g, '/')
    const bytes = Uint8Array.from(atob(b64 + '='.repeat((4 - b64.length % 4) % 4)), c => c.charCodeAt(0))
    const claims = JSON.parse(new TextDecoder().decode(bytes))
    const amr = claims && typeof claims === 'object' ? (claims as { amr?: unknown }).amr : null
    if (!Array.isArray(amr)) return null
    let latest = 0
    for (const step of amr) {
      if (!step || typeof step !== 'object') continue
      const { method, timestamp } = step as { method?: unknown; timestamp?: unknown }
      if (typeof method !== 'string' || method === 'token_refresh') continue
      if (typeof timestamp === 'number' && Number.isFinite(timestamp) && timestamp > latest) latest = timestamp
    }
    return latest > 0 ? new Date(latest * 1000) : null
  } catch { return null }
}
