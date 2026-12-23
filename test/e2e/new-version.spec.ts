// A tab left open is told when a newer build has been published, and is never reloaded for the member.
import { test, expect, type Page } from '@playwright/test'
const A = '00000000-0000-4000-8000-0000000000a1'
const bar = (page: Page) => page.locator('#newVersion')
const back = (page: Page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
/** Make the published page (as the check reads it) name another script. The page's own navigations are left alone. */
const publish = (page: Page, name: string) => page.route(u => u.pathname === '/' && !u.search, async route => {
  if (route.request().resourceType() !== 'fetch') return route.continue()
  const real = await (await route.fetch()).text()
  await route.fulfill({ status: 200, contentType: 'text/html', body: real.replace(/app\.[0-9a-f]{16}\.js/, name) })
})

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A') })

test('nothing is shown while the published build is the one running', async ({ page }) => {
  const asked: string[] = []; page.on('request', r => { if (r.resourceType() === 'fetch' && new URL(r.url()).pathname === '/') asked.push(r.url()) })
  await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible()
  await back(page); await expect.poll(() => asked.length).toBe(1)
  await expect(bar(page)).toBeHidden()
  expect(new URL(asked[0]).search).toBe('') // the check names no one
})

test('when a newer build is published, a bar offers Reload; what is being typed stays until the member chooses', async ({ page }) => {
  await page.goto('/?as=' + A + '#network'); await expect(page.locator('#main h1')).toHaveText('My network')
  await page.locator('#main input[type=search], #main input[name=q]').first().fill('Tunde')
  await publish(page, 'app.0123456789abcdef.js')
  await back(page)
  await expect(bar(page)).toBeVisible(); await expect(bar(page)).toContainText('A new version of CueWho is available.')
  await expect(page.locator('#main input[type=search], #main input[name=q]').first()).toHaveValue('Tunde') // nothing reloaded by itself
  await page.unroute(u => u.pathname === '/' && !u.search).catch(() => {}); await page.unrouteAll()
  await Promise.all([page.waitForEvent('load'), bar(page).getByRole('button', { name: 'Reload' }).click()])
  await expect(page.locator('#main h1')).toHaveText('My network') // same page after the reload
  await expect(bar(page)).toBeHidden()
})

test('the bar is on the sign-in page and in practice too, and a phone-width screen keeps it inside the screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/'); await expect(page.getByRole('button', { name: /practice/i })).toBeVisible()
  await publish(page, 'app.fedcba9876543210.js'); await back(page)
  await expect(bar(page)).toBeVisible()
  const box = (await bar(page).boundingBox())!; expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(360)
  const b = (await bar(page).getByRole('button', { name: 'Reload' }).boundingBox())!; expect(b.height).toBeGreaterThanOrEqual(36)
})
