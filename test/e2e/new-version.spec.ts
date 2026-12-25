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

// 25 December 2026: the bar could not be seen or pressed while a form was open, because an open form covers the page.
test('with a form open, the bar is shown on the form and Reload can be pressed; it stays as forms open and close', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible()
  await page.locator('#platCapture').click(); await expect(page.locator('#panel')).toContainText('Type a note')
  await publish(page, 'app.0123456789abcdef.js'); await back(page)
  await expect(bar(page)).toBeVisible(); await expect(page.locator('#panel #newVersion')).toHaveCount(1)
  const box = (await bar(page).boundingBox())!; expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(844); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390)
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/shot-bar.png' })
  await page.locator('#panel').getByText('Type a note').first().click(); await expect(page.locator('#panel #dialogTitle')).toHaveText('Type a note')   // another form on top
  await expect(page.locator('#panel #newVersion')).toHaveCount(1); await expect(bar(page)).toBeVisible()
  await bar(page).getByRole('button', { name: 'Reload' }).click({ trial: true })                                                                    // it can be pressed where it is
  await page.locator('#panel').getByRole('button', { name: 'Close' }).click(); await expect(page.locator('#panel')).toBeHidden()
  await expect(bar(page)).toBeVisible(); await expect(page.locator('body > #newVersion')).toHaveCount(1)                                             // back on the page when the forms close
  await page.unrouteAll()
  await page.locator('#platCapture').click(); await expect(page.locator('#panel #newVersion')).toHaveCount(1)
  await Promise.all([page.waitForEvent('load'), bar(page).getByRole('button', { name: 'Reload' }).click()])
  await expect(page.locator('#app nav')).toBeVisible(); await expect(bar(page)).toBeHidden()
})

test('a page that is itself out of date does not offer its older notice: it says CueWho has been updated and offers Reload', async ({ page, request }) => {
  await request.get('/__old-notice?who=A&v=04')
  const sent: string[] = []; page.on('request', r => { if (r.url().includes('/account/notice')) sent.push(r.method()) })
  await publish(page, 'app.0123456789abcdef.js')
  await page.goto('/?as=' + A)
  await expect(page.locator('#panel #dialogTitle')).toHaveText('CueWho has been updated')
  await expect(page.locator('#panel')).toContainText('This page was opened before the update'); await expect(page.locator('#panel')).not.toContainText('I have read and accept')
  expect(sent).toEqual([])
  await page.unrouteAll()
  if (process.env.SHOTS) await page.screenshot({ path: '/tmp/shot-updated.png' })
  await Promise.all([page.waitForEvent('load'), page.locator('#panel .actions').getByRole('button', { name: 'Reload' }).click()])
  await expect(page.locator('#panel #dialogTitle')).toHaveText('The privacy notice has changed')                                                     // the current page offers the current notice
  await page.locator('#panel input[name=accept]').check(); await page.locator('#panel').getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#app nav')).toBeVisible()
})

test('if accepting is refused: an out-of-date page says so and offers Reload; a current page says an update may be under way', async ({ page, request }) => {
  await request.get('/__old-notice?who=A&v=04')
  await page.goto('/?as=' + A); await expect(page.locator('#panel #dialogTitle')).toHaveText('The privacy notice has changed')
  const refuse = (route: any) => route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'E00', message: 'Read and accept the current notice.', retryable: false }, traceId: 't' }) })
  await page.route(u => u.pathname.endsWith('/account/notice'), refuse)
  await page.locator('#panel input[name=accept]').check(); await page.locator('#panel').getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#panel #error')).toContainText('Read and accept the current notice. CueWho may be part-way through an update. Try again in a few minutes.')
  // the build changes while the notice is open: the next refusal is explained by that
  await publish(page, 'app.0123456789abcdef.js')
  await page.locator('#panel').getByRole('button', { name: 'Accept and continue' }).click()
  await expect(page.locator('#panel #dialogTitle')).toHaveText('CueWho has been updated'); await expect(page.locator('#panel .actions').getByRole('button', { name: 'Reload' })).toBeVisible()
})
