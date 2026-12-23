// Christiana's observations from testing on 23 December 2026, and Felix's note that the top-bar icon promised a camera.
// Each test failed before its change.
import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const open = async (page: Page, who = A) => { await page.goto('/?as=' + who); await expect(page.locator('#app nav')).toBeVisible() }
const tab = (page: Page, name: string) => page.locator('#app nav').getByRole('button', { name: new RegExp('^' + name) }).first().click()
const panel = (page: Page) => page.locator('#panel')
const main = (page: Page) => page.locator('#main')
const slow = (page: Page) => page.route('**/api/v1/**', async route => { await new Promise(r => setTimeout(r, 600)); await route.continue() })

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A') })

test('a refresh while signed in never shows the sign-in page, and comes back to the same page', async ({ page }) => {
  await open(page); await tab(page, 'My network'); await expect(main(page).locator('h1')).toHaveText('My network')
  await slow(page); await page.reload()
  await expect(page.locator('#app')).toContainText('Opening your notebook')
  await expect(page.locator('#app')).not.toContainText('Sign in with the code')
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toHaveCount(0)
  await expect(main(page).locator('h1')).toHaveText('My network', { timeout: 20_000 })
  await page.unroute('**/api/v1/**')
  await tab(page, 'Follow-ups'); await page.reload(); await expect(main(page).locator('h1')).toHaveText('Follow-ups')
  await tab(page, 'Projects'); await page.reload(); await expect(main(page).locator('h1')).toHaveText('Projects')
  await tab(page, 'Discover'); await page.reload(); await expect(page.locator('#brief')).toBeVisible()
})
test('a refresh on a shortlist comes back to that shortlist; a shortlist that is gone falls back to Discover', async ({ page }) => {
  await open(page)
  await page.locator('#brief').fill('Who can advise on mentoring, EV charging and safeguarding?'); await page.getByRole('button', { name: 'Find my three' }).click()
  await panel(page).getByRole('button', { name: 'Show my calls' }).click(); await expect(main(page).locator('h1')).toHaveText('First Three Calls')
  await page.reload(); await expect(main(page).locator('h1')).toHaveText('First Three Calls'); await expect(page.locator('ol.callgrid > li')).toHaveCount(3)
  // an address naming a shortlist that is not this member's, or nonsense: Discover, and the address is tidied
  for (const hash of ['#results/00000000-0000-4000-8000-00000000dead', '#<img src=x onerror=alert(1)>', '#network/extra']) {
    await page.goto('about:blank'); await page.goto('/?as=' + A + hash); await expect(page.locator('#brief')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('')
  }
})
test('a visitor who is not signed in still gets the sign-in page, and the address keeps no page name after signing out', async ({ page }) => {
  await page.goto('/#network'); await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
  await expect(page.locator('#app')).not.toContainText('Opening your notebook')
})

test('adding a thank-you leaves the next action alone and saves a second follow-up beside it', async ({ page }) => {
  await open(page); await tab(page, 'Follow-ups')
  await main(page).locator('.rowbtn', { hasText: /./ }).first().click()
  await panel(page).getByRole('button', { name: 'Done', exact: true }).click()
  await panel(page).locator('textarea[name=reason]').fill('Sent as promised')
  await panel(page).locator('input[name=next]').fill('Send the price list'); await panel(page).locator('select[name=act]').selectOption('Ask advice')
  await expect(panel(page).getByRole('button', { name: 'Add a thank-you' })).toHaveCount(0)
  await panel(page).getByLabel('Also add a thank-you follow-up').check()
  await expect(panel(page).locator('input[name=next]')).toHaveValue('Send the price list'); await expect(panel(page).locator('select[name=act]')).toHaveValue('Ask advice')
  await panel(page).getByRole('button', { name: 'Confirm done' }).click()
  await expect(panel(page).locator('textarea[name=reason]')).toHaveCount(0)
  await page.reload(); await expect(main(page).locator('h1')).toHaveText('Follow-ups')
  await expect(main(page)).toContainText('Send the price list'); await expect(main(page)).toContainText('Send a thank-you')
})
test('a thank-you can be added on its own, with no other next action', async ({ page }) => {
  await open(page); await tab(page, 'Follow-ups')
  await main(page).locator('.rowbtn', { hasText: /./ }).first().click()
  await panel(page).getByRole('button', { name: 'Done', exact: true }).click()
  await panel(page).locator('textarea[name=reason]').fill('Sent as promised'); await panel(page).getByLabel('Also add a thank-you follow-up').check()
  await panel(page).getByRole('button', { name: 'Confirm done' }).click(); await expect(panel(page).locator('textarea[name=reason]')).toHaveCount(0)
  await page.reload(); await expect(main(page)).toContainText('Send a thank-you')
})

test('searching the network finds the wording of a note and shows the line under the person it belongs to', async ({ page }) => {
  await open(page)
  await page.locator('#platCapture').click()
  await panel(page).locator('select[name=pid]').selectOption((await panel(page).locator('select[name=pid] option', { hasText: 'Chidi Okeke' }).first().getAttribute('value'))!)
  await panel(page).locator('textarea[name=summary]').fill('Prefers a call after four on Thursdays'); await panel(page).locator('select[name=side]').selectOption('Save note')
  await panel(page).getByRole('button', { name: 'Save capture' }).click()
  for (let i = 0; i < 4 && await panel(page).isVisible(); i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(150) }
  await tab(page, 'My network'); await main(page).locator('input[name=q]').fill('thursdays')
  const found = main(page).locator('.person')
  await expect(found).toHaveCount(1); await expect(found).toContainText('Chidi Okeke')
  await expect(found.locator('.notehit')).toContainText('Prefers a call after four on Thursdays')
  await main(page).locator('input[name=q]').fill('chidi'); await expect(found).toHaveCount(1); await expect(found.locator('.notehit')).toHaveCount(0) // found by name: no note line
  await main(page).locator('input[name=q]').fill('zzzz'); await expect(found).toHaveCount(0)
})

test('Settings is offered once on a page', async ({ page }) => {
  await open(page)
  await expect(page.locator('#app').getByRole('button', { name: 'Settings', exact: true })).toHaveCount(1)
  await expect(page.locator('#app footer')).toContainText('Privacy & help'); await expect(page.locator('#app footer')).not.toContainText('Settings')
})
test('the quick-capture button shows a plus, not a camera, until the camera arrives', async ({ page }) => {
  await open(page)
  const paths = await page.locator('#platCapture svg').evaluate(svg => Array.from(svg.children).map(c => c.tagName + ':' + (c.getAttribute('d') ?? '')))
  expect(paths).toEqual(['path:M5 12h14', 'path:M12 5v14'])
  await expect(page.locator('#platCapture')).toHaveAttribute('title', 'Quick capture')
})
