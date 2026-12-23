import { test, expect } from '@playwright/test'
import { readdirSync, statSync } from 'node:fs'

for (const width of [360, 1180]) test(`practice mode works at ${width}px`, async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  await page.setViewportSize({ width, height: 800 }); await page.goto('/')
  await expect(page).toHaveTitle(/You already know who to call\./)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/You already know\s*who to call\./)
  await page.getByRole('button', { name: /practice/i }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Who should I call first?')
  const forbidden = /selfie|connections|Teams|my team|Enterprise|Kryterion|Start with who|voice capture|dictat|microphone/i
  for (const name of ['My network', 'Follow-ups', 'Discover']) {
    await page.locator('#app nav').getByRole('button', { name: new RegExp('^' + name) }).first().click()
    await expect(page.locator('#main')).toBeVisible()
    await expect(page.locator('#personalLayer').getByText(forbidden)).toHaveCount(0)
  }
  // Quick capture: a new person and a promise, saved in memory only
  await page.locator('#platCapture').click()
  await expect(page.locator('#panel').getByText(forbidden)).toHaveCount(0)
  await page.locator('#panel select[name=pid]').selectOption('new')
  await page.locator('#panel input[name=name]').fill('Test Person')
  await page.locator('#panel input[name=basis]').check()
  await page.locator('#panel textarea[name=summary]').fill('I promised to send samples on Friday')
  await page.locator('#panel select[name=side]').selectOption('I owe them')
  await page.locator('#panel').getByRole('button', { name: 'Save capture' }).click()
  await expect(page.locator('#panel')).toContainText('I promised to send samples on Friday')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  expect(await page.evaluate(() => Object.keys(localStorage).length + Object.keys(sessionStorage).length)).toBe(0)
  expect(errors).toEqual([])
})

// Until release 2A the site carried no card reader at all. It now ships one, as three files fetched only when a
// member opens Scan; what every visitor downloads (page, script, stylesheet) must stay small.
test('what every visitor downloads stays small; the card reader is three separate files', () => {
  const files = readdirSync('web/dist'), reader = files.filter(f => f.startsWith('reader'))
  expect(reader).toHaveLength(3)
  expect(files.filter(f => !f.startsWith('reader')).reduce((n, f) => n + statSync('web/dist/' + f).size, 0)).toBeLessThan(1_500_000)
  expect(reader.reduce((n, f) => n + statSync('web/dist/' + f).size, 0)).toBeLessThan(3_300_000)
})
