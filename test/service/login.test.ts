// The service entry file builds its database address and its API key from what Supabase hands every edge function.
import { test, expect } from 'vitest'
import { serviceLogin, publishableKey } from '../../supabase/functions/_shared/login.ts'

test('the restricted login reuses the project database address and nothing of the owner login', () => {
  const made = serviceLogin('postgresql://postgres:owner-secret@db.abc.supabase.co:5432/postgres', 'f00d')
  expect(made).toBe('postgresql://cue_service:f00d@db.abc.supabase.co:5432/postgres')
  expect(made).not.toContain('owner-secret')
})
test('a pooled address keeps its project suffix and its options', () => {
  expect(serviceLogin('postgresql://postgres.abc:owner-secret@aws-0-eu-west-2.pooler.supabase.com:6543/postgres?sslmode=require', 'f00d'))
    .toBe('postgresql://cue_service.abc:f00d@aws-0-eu-west-2.pooler.supabase.com:6543/postgres?sslmode=require')
})
test('no address or no password is an error, so the service stays closed', () => {
  expect(() => serviceLogin('', 'f00d')).toThrow()
  expect(() => serviceLogin('not a url', 'f00d')).toThrow()
  expect(() => serviceLogin('postgresql://postgres:x@db.abc.supabase.co:5432/postgres', '')).toThrow()
})
test('the API key comes from the publishable-keys dictionary, then the older single key', () => {
  expect(publishableKey({ SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_one"}', SUPABASE_ANON_KEY: 'old' })).toBe('sb_publishable_one')
  expect(publishableKey({ SUPABASE_PUBLISHABLE_KEYS: 'not json', SUPABASE_ANON_KEY: 'old' })).toBe('old')
  expect(publishableKey({ SUPABASE_PUBLISHABLE_KEYS: '{}', SUPABASE_ANON_KEY: 'old' })).toBe('old')
  expect(publishableKey({ SUPABASE_PUBLISHABLE_KEY: 'single' })).toBe('single')
  expect(publishableKey({})).toBe('')
})
