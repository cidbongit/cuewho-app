// How the service entry file finds its database login and its API key. Pure functions, so they are tested off the platform.

/** The restricted login's address: the project's own database address with the user and password swapped. Throws rather than guess. */
export function serviceLogin(ownerUrl: string, password: string): string {
  if (!password) throw new Error('no service password')
  const u = new URL(ownerUrl)
  if (!u.hostname || !u.username) throw new Error('no database address')
  const suffix = u.username.includes('.') ? u.username.slice(u.username.indexOf('.')) : '' // a pooled address names the project after a dot
  u.username = 'cue_service' + suffix
  u.password = password
  return u.toString()
}

/** The project's publishable key: from the dictionary newer projects are given, else the older single key. Public by design. */
export function publishableKey(env: Record<string, string | undefined>): string {
  try {
    const first = Object.values(JSON.parse(env.SUPABASE_PUBLISHABLE_KEYS ?? '{}') as Record<string, unknown>).find(v => typeof v === 'string' && v)
    if (typeof first === 'string') return first
  } catch { /* fall through to the single keys */ }
  return env.SUPABASE_PUBLISHABLE_KEY ?? env.SUPABASE_ANON_KEY ?? ''
}
