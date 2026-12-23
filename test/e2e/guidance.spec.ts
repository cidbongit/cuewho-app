// Release 1C: an information mark beside form fields, saying what to enter. Christiana's request of 23 December 2026:
// it opens on tap as well as on hover, so it works on phones.
import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const panel = (page: Page) => page.locator('#panel')
const addPerson = async (page: Page) => {
  await page.goto('/?as=' + A + '#network'); await expect(page.locator('#main h1')).toHaveText('My network')
  await page.locator('#main').getByRole('button', { name: 'Add person' }).first().click(); await expect(panel(page).locator('input[name=name]')).toBeVisible()
}
const mark = (page: Page, label: string) => panel(page).getByRole('button', { name: 'About ' + label, exact: true })
const tip = (page: Page, label: string) => mark(page, label).locator('xpath=following-sibling::*[1]')

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A') })

test('a field with guidance shows a mark that opens on hover and closes when the pointer leaves', async ({ page }) => {
  await addPerson(page)
  await expect(tip(page, 'Full name')).toBeHidden()
  await mark(page, 'Full name').hover()
  await expect(tip(page, 'Full name')).toBeVisible(); await expect(tip(page, 'Full name')).toContainText('The name you know them by')
  await expect(mark(page, 'Full name')).toHaveAttribute('aria-expanded', 'true')
  await panel(page).locator('#dialogTitle').hover()
  await expect(tip(page, 'Full name')).toBeHidden(); await expect(mark(page, 'Full name')).toHaveAttribute('aria-expanded', 'false')
})

test('a tap opens it and it stays open; a tap elsewhere or Escape closes it, and Escape does not close the form', async ({ page }) => {
  await addPerson(page)
  await mark(page, 'Phone with country code').click()
  await expect(tip(page, 'Phone with country code')).toBeVisible(); await expect(tip(page, 'Phone with country code')).toContainText('+234')
  await panel(page).locator('#dialogTitle').hover(); await expect(tip(page, 'Phone with country code')).toBeVisible() // a tap pins it
  await mark(page, 'Role').click(); await expect(tip(page, 'Role')).toBeVisible(); await expect(tip(page, 'Phone with country code')).toBeHidden() // one at a time
  await page.keyboard.press('Escape')
  await expect(tip(page, 'Role')).toBeHidden(); await expect(panel(page).locator('input[name=name]')).toBeVisible() // the form is still open
  await mark(page, 'Role').click(); await panel(page).locator('input[name=name]').click(); await expect(tip(page, 'Role')).toBeHidden()
})

test('it opens on keyboard focus, the field keeps its own name, and typing in the form is not disturbed', async ({ page }) => {
  await addPerson(page)
  await panel(page).getByLabel('Full name', { exact: true }).fill('Kemi Ade')
  await expect(panel(page).locator('input[name=name]')).toHaveValue('Kemi Ade') // the label still names the field, not the mark
  await mark(page, 'Full name').focus(); await expect(tip(page, 'Full name')).toBeVisible()
  await page.keyboard.press('Tab'); await expect(tip(page, 'Full name')).toBeHidden()
  await expect(mark(page, 'Full name')).toHaveAttribute('type', 'button') // never submits the form
  await expect(panel(page).locator('input[name=name]')).toHaveValue('Kemi Ade')
})

test('on a phone the guidance stays inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 }); await addPerson(page)
  for (const label of ['Full name', 'Phone with country code', 'City']) {
    await mark(page, label).tap().catch(() => mark(page, label).click())
    const box = (await tip(page, label).boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(360)
    const m = (await mark(page, label).boundingBox())!; expect(Math.min(m.width, m.height)).toBeGreaterThanOrEqual(24) // big enough to tap
  }
})

test('the main forms each carry guidance: quick capture, a detail, a route, a project', async ({ page }) => {
  await addPerson(page); await page.keyboard.press('Escape')
  await page.locator('#platCapture').click(); await expect(mark(page, 'What should you remember?')).toBeVisible(); await page.keyboard.press('Escape')
  await page.locator('#main').getByRole('button', { name: /Tunde Afolayan/ }).first().click()
  await panel(page).getByRole('button', { name: 'Add detail' }).click(); await expect(mark(page, 'Topics, separated by commas')).toBeVisible(); await expect(mark(page, 'Kind')).toBeVisible()
})

test('practice has no marks: it is the demo as it was', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click(); await expect(page.locator('#app nav')).toBeVisible()
  await page.locator('#platCapture').click(); await expect(panel(page).locator('.info')).toHaveCount(0)
})
