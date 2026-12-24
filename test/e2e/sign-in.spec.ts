import { test, expect, type Page } from '@playwright/test'
// The local server's stand-in for the sign-in service: two invited addresses, code 000000.
const FELIX = 'felix@example.test', FELIX_ID = '00000000-0000-4000-8000-0000000000f1'
const panel = (page: Page) => page.locator('#panel')
const tab = (page: Page, name: string) => page.locator('#app nav').getByRole('button', { name: new RegExp('^' + name) }).first().click()
async function requestCode(page: Page, email: string) {
  await page.goto('/'); await page.getByRole('button', { name: 'Sign in' }).click()
  await panel(page).locator('input[name=email]').fill(email); await panel(page).getByRole('button', { name: 'Email me a code' }).click()
}
async function enterCode(page: Page, code = '000000') { await panel(page).locator('input[name=code]').fill(code); await panel(page).getByRole('button', { name: 'Sign in' }).click() }
async function signIn(page: Page, email = FELIX) {
  await requestCode(page, email); await enterCode(page)
  const accept = panel(page).getByRole('button', { name: 'Accept and continue' })
  await expect(page.locator('#app nav').or(accept)).toBeVisible()
  if (await accept.isVisible()) {
    await panel(page).locator('input[name=name]').fill('Felix'); await panel(page).locator('input[name=adult]').check(); await panel(page).getByRole('button', { name: 'Accept and continue' }).click()
  }
  await expect(page.locator('#app nav')).toBeVisible()
}
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('an invited and an unknown address get the same answer', async ({ page }) => {
  await requestCode(page, 'stranger@example.test'); const unknown = await panel(page).locator('.hint').first().innerText()
  await requestCode(page, FELIX); const invited = await panel(page).locator('.hint').first().innerText()
  expect(unknown).toBe('If this address is invited, a code is on its way.'); expect(invited).toBe(unknown)
  await enterCode(page, '123456'); await expect(panel(page).locator('#error')).toContainText('That code did not work')
})
test('first sign-in needs the name and the 18-or-over confirmation, then opens an empty network', async ({ page }) => {
  await requestCode(page, FELIX); await enterCode(page)
  await expect(panel(page)).toContainText('Before you start')
  // The notice a new member is asked to accept is the real one. Until 24 December 2026 this link opened the practice wording.
  await panel(page).getByRole('button', { name: 'Read the privacy notice' }).click()
  await expect(panel(page)).toContainText('founder-test-2027-01'); await expect(panel(page)).toContainText('Only you can see your records')
  await expect(panel(page).getByText(/prototype|invented details|fictional/i)).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Done' }).click(); await expect(panel(page)).toContainText('Before you start')
  await panel(page).locator('input[name=name]').fill('Felix'); await panel(page).getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#app nav')).toHaveCount(0) // still on the notice: the box is not ticked
  await panel(page).locator('input[name=adult]').check(); await panel(page).getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#app nav')).toBeVisible(); await expect(page.getByText('Practice mode')).toHaveCount(0)
  await tab(page, 'My network'); await expect(page.locator('#main')).not.toContainText('Amaka Nwosu')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible() // still signed in, no notice again
  await expect(panel(page)).not.toContainText('Before you start')
})
test('a session ended elsewhere: the sign-in panel opens over the form and the text survives', async ({ page, request }) => {
  await signIn(page)
  await page.locator('#platCapture').click()
  await panel(page).locator('select[name=pid]').selectOption('new'); await panel(page).locator('input[name=name]').fill('Ngozi Eze'); await panel(page).locator('input[name=basis]').check()
  await panel(page).locator('textarea[name=summary]').fill('Send the signed agreement'); await panel(page).locator('select[name=side]').selectOption('I owe them')
  await request.get('/__revoke?who=' + FELIX_ID + ':*')
  await panel(page).getByRole('button', { name: 'Save capture' }).click()
  await expect(panel(page)).toContainText('Sign in again')
  await request.get('/__reset-revoked')
  await panel(page).locator('input[name=email]').fill(FELIX); await panel(page).getByRole('button', { name: 'Email me a code' }).click(); await enterCode(page)
  await expect(panel(page).locator('textarea[name=summary]')).toHaveValue('Send the signed agreement')
  await expect(panel(page).locator('input[name=name]')).toHaveValue('Ngozi Eze')
  await panel(page).getByRole('button', { name: 'Save capture' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Commitment')
  await page.reload(); await expect(page.locator('#app nav')).toBeVisible(); await tab(page, 'My network')
  await expect(page.locator('#main').getByText('Ngozi Eze')).toHaveCount(1)
})
test('sign out everywhere ends this device and the other one, and leaves nothing behind', async ({ page, browser }) => {
  await signIn(page)
  await page.locator('#platCapture').click()
  await panel(page).locator('select[name=pid]').selectOption('new'); await panel(page).locator('input[name=name]').fill('Private Person'); await panel(page).locator('input[name=basis]').check()
  await panel(page).locator('textarea[name=summary]').fill('A private promise'); await panel(page).locator('select[name=side]').selectOption('I owe them')
  await panel(page).getByRole('button', { name: 'Save capture' }).click(); await expect(page.locator('#dialogTitle')).toHaveText('Commitment'); await page.keyboard.press('Escape')
  const other = await browser.newPage(); await signIn(other)
  await tab(other, 'My network'); await expect(other.locator('#main')).toContainText('Private Person')

  await page.locator('#platUser').click(); await panel(page).getByText('Security', { exact: true }).click()
  await panel(page).getByRole('button', { name: 'Sign out everywhere' }).click(); await panel(page).getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Practice with invented people' })).toBeVisible()
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([])
  await page.getByRole('button', { name: 'Practice with invented people' }).click(); await tab(page, 'My network')
  await expect(page.locator('#main')).toContainText('Amaka Nwosu'); await expect(page.locator('#main')).not.toContainText('Private Person')

  // the other device is refused on its next save and lands on sign-in
  await other.locator('#platCapture').click()
  await panel(other).locator('select[name=pid]').selectOption({ label: 'Private Person' }); await panel(other).locator('textarea[name=summary]').fill('Another note')
  await panel(other).getByRole('button', { name: 'Save capture' }).click()
  await expect(panel(other)).toContainText('Sign in again')
  await expect(panel(other).locator('input[name=email]')).toBeVisible()
  await other.close()
})

// 23 December 2026, reported by Felix: after the code was accepted, the sign-in page showed for a moment before the app.
// The code dialog closed while the member's records were still loading, leaving the sign-in page behind it in view.
test('after the code is accepted the member sees "Opening your notebook…" while their records load, never the sign-in page', async ({ page }) => {
  await signIn(page) // the account exists from here on
  await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click()
  await page.locator('#main').getByRole('button', { name: 'Sign out' }).click(); await panel(page).getByRole('button', { name: 'Sign out', exact: true }).last().click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  // the records take a moment to arrive
  await page.route('**/api/v1/people*', async route => { await new Promise(r => setTimeout(r, 1500)); await route.continue() })
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await panel(page).locator('input[name=email]').fill(FELIX); await panel(page).getByRole('button', { name: 'Email me a code' }).click()
  await enterCode(page)
  await expect(panel(page)).toBeHidden()
  await expect(page.locator('#main')).toContainText('Opening your notebook'); await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /practice/i })).toHaveCount(0)
  await expect(page.locator('#app nav')).toBeVisible(); await expect(page.locator('#main')).not.toContainText('Opening your notebook')
})
test('first sign-in: after "Accept and continue" the same holding page shows, not the sign-in page', async ({ page }) => {
  await requestCode(page, FELIX); await enterCode(page); await expect(panel(page)).toContainText('Before you start')
  await page.route('**/api/v1/people*', async route => { await new Promise(r => setTimeout(r, 1500)); await route.continue() })
  await panel(page).locator('input[name=name]').fill('Felix'); await panel(page).locator('input[name=adult]').check(); await panel(page).getByRole('button', { name: 'Accept and continue' }).click()
  await expect(panel(page)).toBeHidden()
  await expect(page.locator('#main')).toContainText('Opening your notebook'); await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0)
  await expect(page.locator('#app nav')).toBeVisible()
})
