// Found in use on 23 Dec 2026: "Email me a code" gave no sign it was working and could be pressed again and again.
import { test, expect, type Page } from '@playwright/test'
const panel = (page: Page) => page.locator('#panel')
const toSignIn = async (page: Page) => { await page.goto('/'); await page.getByRole('button', { name: /^Sign in/ }).first().click(); await expect(page.locator('#dialogTitle')).toHaveText('Sign in') }

test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('asking for a code shows that it is sending and sends once however often the button is pressed', async ({ page }) => {
  let sent = 0, release!: () => void
  const held = new Promise<void>(r => { release = r })
  await page.route('**/__auth/code', async route => { sent++; await held; await route.continue() })
  await toSignIn(page)
  await panel(page).locator('input[name=email]').fill('felix@example.test')
  const send = panel(page).getByRole('button', { name: /Email me a code|Sending/ })
  await send.click()
  await expect(send).toHaveText(/Sending…/); await expect(send).toBeDisabled()
  await send.click({ force: true }).catch(() => {}); await send.dispatchEvent('click')
  release()
  await expect(page.locator('#dialogTitle')).toHaveText('Enter your code')
  expect(sent).toBe(1)
})

test('a new code can be asked for after a minute, not before', async ({ page }) => {
  await page.clock.install()
  let sent = 0; await page.route('**/__auth/code', async route => { sent++; await route.continue() })
  await toSignIn(page)
  await panel(page).locator('input[name=email]').fill('felix@example.test'); await panel(page).getByRole('button', { name: 'Email me a code' }).click()
  await expect(page.locator('#dialogTitle')).toHaveText('Enter your code')
  const again = panel(page).getByRole('button', { name: /Send a new code/ })
  await expect(again).toBeDisabled(); await expect(again).toContainText(/in \d+s/)
  await page.clock.fastForward(61_000)
  await expect(again).toBeEnabled(); await expect(again).toHaveText('Send a new code')
  await again.click()
  await expect(page.locator('#toast')).toContainText('If this address is invited, a new code is on its way.')
  expect(sent).toBe(2); await expect(again).toBeDisabled()
  // the code still works
  await panel(page).locator('input[name=code]').fill('000000'); await panel(page).getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(panel(page).locator('input[name=code]')).toHaveCount(0)
})

// From the independent review of release 1B: a request that never answers must not leave the button stuck on "Sending…".
test('if asking for a code gets no answer, the button comes back and says so', async ({ page }) => {
  await page.clock.install()
  await page.route('**/__auth/code', () => { /* never answered */ })
  await toSignIn(page)
  await panel(page).locator('input[name=email]').fill('felix@example.test')
  const send = panel(page).getByRole('button', { name: /Email me a code|Sending/ })
  await send.click(); await expect(send).toHaveText(/Sending…/)
  await page.clock.fastForward(21_000)
  await expect(send).toBeEnabled(); await expect(send).toHaveText('Email me a code')
  await expect(panel(page).locator('#error')).toContainText('No answer from CueWho. Check your connection and try again.')
  await expect(page.locator('#dialogTitle')).toHaveText('Sign in')
  await expect(panel(page).locator('input[name=email]')).toHaveValue('felix@example.test')
})
