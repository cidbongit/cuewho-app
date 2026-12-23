// From the 1C review: "a sign-in from the last ten minutes" must mean the member entered a code in this session,
// not that the browser quietly renewed its token. The time is read from the access token Supabase has just verified.
import { test, expect } from 'vitest'
import { signedInAt } from '../../supabase/functions/_shared/signin.ts'

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const token = (payload: unknown) => `${b64({ alg: 'ES256', typ: 'JWT' })}.${b64(payload)}.signature`
const T = 1_798_000_000 // seconds

test('the time of the emailed code is the sign-in time', () => {
  expect(signedInAt(token({ sub: 'x', amr: [{ method: 'otp', timestamp: T }] }))?.toISOString()).toBe(new Date(T * 1000).toISOString())
})
test('a token renewed later still carries the time of the code, not the time of the renewal', () => {
  expect(signedInAt(token({ amr: [{ method: 'otp', timestamp: T }, { method: 'token_refresh', timestamp: T + 3600 }] }))?.getTime()).toBe(T * 1000)
  expect(signedInAt(token({ amr: [{ method: 'token_refresh', timestamp: T + 3600 }, { method: 'otp', timestamp: T }] }))?.getTime()).toBe(T * 1000)
})
test('with two real steps in one session, the later one counts', () => {
  expect(signedInAt(token({ amr: [{ method: 'otp', timestamp: T }, { method: 'totp', timestamp: T + 60 }] }))?.getTime()).toBe((T + 60) * 1000)
})
test('a token that only ever renewed, or says nothing usable, has no sign-in time', () => {
  for (const amr of [undefined, null, [], 'otp', [{ method: 'token_refresh', timestamp: T }], [{ method: 'otp' }], [{ method: 'otp', timestamp: 'soon' }], [{ timestamp: T }], [{ method: 'otp', timestamp: -5 }], [null]])
    expect([JSON.stringify(amr), signedInAt(token({ amr }))]).toEqual([JSON.stringify(amr), null])
})
test('anything that is not a token has no sign-in time, and nothing is thrown', () => {
  for (const t of ['', 'tok-A', 'a.b', 'a.b.c', 'a.!!!.c', `x.${Buffer.from('not json').toString('base64')}.y`, `x.${b64([1, 2])}.y`, `x.${b64(null)}.y`])
    expect([t, signedInAt(t)]).toEqual([t, null])
})
test('letters outside ASCII in the token do not break reading it', () => {
  expect(signedInAt(token({ user_metadata: { name: 'Ọláyínká Ñ 名前' }, amr: [{ method: 'otp', timestamp: T }] }))?.getTime()).toBe(T * 1000)
})
