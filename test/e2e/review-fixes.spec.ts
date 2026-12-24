// Cases the independent review of release 1A found. Each failed before its fix.
import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const FELIX = 'felix@example.test', FELIX_ID = '00000000-0000-4000-8000-0000000000f1', CHRISTIANA = 'christiana@example.test'
const panel = (page: Page) => page.locator('#panel')
const tab = (page: Page, name: string) => page.locator('#app nav').getByRole('button', { name: new RegExp('^' + name) }).first().click()
async function codeSignIn(page: Page, email: string, name: string) {
  await panel(page).locator('input[name=email]').fill(email); await panel(page).getByRole('button', { name: 'Email me a code' }).click()
  await panel(page).locator('input[name=code]').fill('000000'); await panel(page).getByRole('button', { name: 'Sign in' }).click()
  await expect(panel(page).locator('input[name=code]')).toHaveCount(0)
  const accept = panel(page).getByRole('button', { name: 'Accept and continue' })
  await expect(accept.or(page.locator('#app nav:not(dialog[open] ~ *)'))).toBeVisible(); await page.waitForTimeout(400)
  if (await accept.isVisible()) { await panel(page).locator('input[name=name]').fill(name); await panel(page).locator('input[name=adult]').check(); await accept.click() }
  await expect(page.locator('#app nav')).toBeVisible()
}
async function startCapture(page: Page, name: string, summary: string) {
  await page.locator('#platCapture').click()
  await panel(page).locator('select[name=pid]').selectOption('new'); await panel(page).locator('input[name=name]').fill(name); await panel(page).locator('input[name=basis]').check()
  await panel(page).locator('textarea[name=summary]').fill(summary); await panel(page).locator('select[name=side]').selectOption('I owe them')
}
test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__photos?who=A&off=1') }) // photos off, the default for an account

test('a different member signing in on the "sign in again" panel never sees or inherits the first member’s screen', async ({ page, request }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Sign in' }).click(); await codeSignIn(page, FELIX, 'Felix')
  await startCapture(page, 'Felix Only Contact', 'Felix private promise'); await panel(page).getByRole('button', { name: 'Save capture' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Commitment'); await page.keyboard.press('Escape')
  await startCapture(page, 'Second Felix Contact', 'Typed but not yet saved')
  await request.get('/__revoke?who=' + FELIX_ID + ':*')
  await panel(page).getByRole('button', { name: 'Save capture' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Sign in again')
  await codeSignIn(page, CHRISTIANA, 'Christiana')
  await expect(panel(page).locator('textarea[name=summary]')).toHaveCount(0) // Felix's open form is gone
  await tab(page, 'My network'); await expect(page.locator('#main')).not.toContainText('Felix Only Contact'); await expect(page.locator('#main')).not.toContainText('Second Felix Contact')
  await tab(page, 'Follow-ups'); await expect(page.locator('#main')).not.toContainText('Felix private promise'); await expect(page.locator('#main')).not.toContainText('Typed but not yet saved')
  const token = await page.evaluate(() => JSON.parse(localStorage.getItem('sb-dev-auth-token')!).token)
  const hers = await (await request.get('/api/v1/people', { headers: { authorization: 'Bearer ' + token } })).json()
  expect(hers.data.items).toEqual([])
})

test('signed-in screens carry no demo wording, simulated controls or held-back features', async ({ page }) => {
  await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible()
  const demo = /Fictional|Saved in this browser|Test account|invented|Try practice|simulat/i
  await expect(page.locator('#personalLayer').getByText(demo)).toHaveCount(0)
  await tab(page, 'My network'); await expect(page.locator('#personalLayer').getByText(demo)).toHaveCount(0)
  await page.locator('#main').getByRole('button', { name: 'Add person' }).first().click()
  // the website and work address were held back until release 2A; the service keeps them now
  await expect(panel(page).locator('input[name=website]')).toHaveCount(1); await expect(panel(page).locator('input[name=address]')).toHaveCount(1)
  await expect(panel(page).getByText(demo)).toHaveCount(0)
  await panel(page).locator('input[name=name]').fill('Tunde Bakare'); await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Save person' }).click()
  await expect(panel(page).getByRole('button', { name: 'Add detail' })).toBeVisible()
  await expect(panel(page).getByText(/selfie|photo/i)).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Add detail' }).click()
  await expect(panel(page).locator('select[name=proof]')).toHaveCount(0); await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await page.locator('#platUser').click(); await expect(panel(page).getByText(/Try practice|Privacy centre|Review guide/)).toHaveCount(0)
  await panel(page).getByText('Privacy notice').click()
  await expect(panel(page)).toContainText('London'); await expect(panel(page)).toContainText('Only you can see')
  await expect(panel(page)).not.toContainText('Felix') // the notice names no individual
  // release 2A: the notice says what card scanning does, and that a meeting can be edited and deleted
  await expect(panel(page)).toContainText('the picture is read on your own device. It is not sent to CueWho unless you tick'); await expect(panel(page)).toContainText('a follow-up, a meeting, a photo, a project or a question') // the notice of release 2B
  await expect(panel(page)).toContainText('How you met (the event, the place, the date and your note) can be edited')
  // release 1C, after its review: the notice says only what the build does
  await expect(panel(page)).toContainText('by your phone, keyboard or browser, not by CueWho'); await expect(panel(page)).toContainText('set on your device')
  await expect(panel(page)).not.toContainText('correct any record'); await expect(panel(page)).toContainText('cannot be edited once saved')
  await expect(panel(page)).toContainText('log of sign-in events'); await expect(panel(page)).toContainText('including drafts on questions that have gone out of date')
  await expect(panel(page).getByText(/in this browser|voice|prototype/i)).toHaveCount(0)
  await page.keyboard.press('Escape'); await panel(page).getByText('Profile and preferences').click()
  await expect(page.locator('#main').getByText(/Clear data|Privacy centre|Try practice|Reset practice/)).toHaveCount(0)
  await expect(page.locator('#main').getByRole('button', { name: 'Delete account' })).toBeVisible() // release 1C: the real one, done by the service
})

test('Escape while a save is in flight does nothing, and the save lands once', async ({ page }) => {
  await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible()
  const posts: string[] = []; page.on('request', r => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname) })
  await page.route('**/api/v1/capture', async route => { await new Promise(r => setTimeout(r, 900)); await route.continue() })
  await startCapture(page, 'Slow Save', 'Arrives after a pause'); await panel(page).getByRole('button', { name: 'Save capture' }).click()
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await expect(panel(page).getByText(/Discard/)).toHaveCount(0)
  await expect(page.locator('#dialogTitle')).toHaveText('Commitment'); await expect(panel(page)).toContainText('Arrives after a pause')
  expect(posts).toEqual(['/api/v1/capture'])
})

test('a sign-out that does not reach the service is not reported as done', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: 'Sign in' }).click(); await codeSignIn(page, FELIX, 'Felix')
  await page.route('**/__auth/signout', route => route.abort())
  await page.locator('#platUser').click(); await panel(page).getByText('Security', { exact: true }).click()
  await panel(page).getByRole('button', { name: 'Sign out everywhere' }).click(); await panel(page).getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.locator('#personalLayer')).toContainText('Could not sign out')
  await expect(page.getByRole('button', { name: 'Practice with invented people' })).toHaveCount(0) // still signed in
  expect(await page.evaluate(() => !!localStorage.getItem('sb-dev-auth-token'))).toBe(true)
})

test('a phone number with a country code, typed in the person form, is saved', async ({ page, request }) => {
  await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'My network')
  await page.locator('#main').getByRole('button', { name: 'Add person' }).first().click()
  await panel(page).locator('input[name=name]').fill('Phone Holder'); await panel(page).locator('input[name=phone]').fill('+234 803 000 0000')
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Save person' }).click()
  await expect(panel(page).getByRole('button', { name: 'Add detail' })).toBeVisible()
  const got = await (await request.get('/api/v1/people', { headers: { authorization: `Bearer test:${A}:s1` } })).json()
  expect(got.data.items.map((p: any) => p.phoneE164)).toEqual(['+2348030000000'])
})

test('thirty minutes without activity signs this device out; activity keeps it in', async ({ page }) => {
  await page.clock.install()
  await page.goto('/'); await page.getByRole('button', { name: 'Sign in' }).click(); await codeSignIn(page, FELIX, 'Felix')
  await page.clock.fastForward('20:00'); await tab(page, 'My network')      // activity at 20 minutes
  await page.clock.fastForward('20:00'); await expect(page.locator('#app nav')).toBeVisible() // 40 minutes in, 20 since activity
  await page.clock.fastForward('08:30'); await expect(page.locator('#toast')).toContainText('Two minutes')
  await page.clock.fastForward('02:00')
  await expect(page.getByRole('button', { name: 'Practice with invented people' })).toBeVisible()
  await expect(page.locator('#main')).toContainText('30 minutes without activity')
  expect(await page.evaluate(() => localStorage.getItem('sb-dev-auth-token'))).toBeNull()
  await page.reload(); await expect(page.getByRole('button', { name: 'Practice with invented people' })).toBeVisible() // stays signed out
})
