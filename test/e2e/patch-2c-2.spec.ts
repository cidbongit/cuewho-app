// Release 2C, patch 2. Two faults found while checking the picker hint, when one browser test failed once in 25 runs:
// 1. after a save, the form was redrawn when the read-back finished even if the member had just put the cursor in a
//    field, so the keyboard went nowhere and what they typed next was lost;
// 2. after a save, the keyboard was put on the form's title or the page, never back on the control that was pressed.
// Signed in as a founder. Every person and file is invented.
import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const panel = (page: Page) => page.locator('#panel'), main = (page: Page) => page.locator('#main')
const open = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible() }
const focus = (page: Page) => page.evaluate(() => { const a = document.activeElement as HTMLElement | null; return !a || a === document.body ? 'nowhere' : (a.getAttribute('name') || a.getAttribute('aria-label') || a.innerText || a.id || a.tagName).trim() })
/** Make every read from the service slow, so the read-back after a save is still going while the test acts. */
const slowReads = (page: Page, ms: number) => page.route(u => u.pathname.startsWith('/api/v1/'), async route => { if (route.request().method() === 'GET') await new Promise(r => setTimeout(r, ms)); await route.continue() })
const FILE = ['First Name,Last Name,URL,Email Address,Company,Position,Connected On', 'Bisi,Lani,,bisi@example.org,Example Arts,Creative producer,', 'Aisha,Bello,,,Practice Ventures,Partner,', 'Emeka,Obi,,,Imaginary Studio,Studio manager,'].join('\n')

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('the cursor put in a field while a save is being read back stays there, and what is typed next is taken', async ({ page }) => {
  await open(page); await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: /Search your connections file/ }).click()
  await panel(page).locator('input[name=cwConnFile]').setInputFiles({ name: 'Connections.csv', mimeType: 'text/csv', buffer: Buffer.from(FILE) })
  await panel(page).locator('input[name=cq]').fill('aisha'); await panel(page).locator('#cwConnList button').first().click()
  await panel(page).locator('input[name=basis]').check()
  await slowReads(page, 700)
  await panel(page).getByRole('button', { name: 'Save person' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Your connections file'); await expect(panel(page).locator('#cwConnList button').first()).toContainText('Saved')
  await panel(page).locator('input[name=cq]').click()                                  // the member taps the search box at once
  await page.waitForTimeout(1600)                                                       // the read-back ends meanwhile
  expect(await focus(page)).toBe('cq')
  await page.keyboard.press('Control+A'); await page.keyboard.type('bisi')
  await expect(panel(page).locator('input[name=cq]')).toHaveValue('bisi')
  await expect(panel(page).locator('#cwConnList button')).toHaveCount(1); await expect(panel(page).locator('#cwConnList button').first()).toContainText('Bisi Lani')
})

test('after a save that redraws the page, the keyboard is back on the control that was pressed', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click()
  const green = main(page).getByRole('button', { name: 'Green', exact: true })
  await green.focus(); await page.keyboard.press('Enter')
  await expect(main(page).getByRole('button', { name: 'Green', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('#toast')).toContainText(/saved|colour/i)
  await page.waitForTimeout(300)                                                        // the read-back and its redraw
  expect(await focus(page)).toBe('Green')
})
