// Release 1C: taking your records away. Both files are built for the moment and downloaded straight to the device.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import { readFileSync } from 'node:fs'
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
const open = async (page: Page, who = A) => { await page.goto('/?as=' + who); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel')
const main = (page: Page) => page.locator('#main')
const settings = async (page: Page) => { await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click(); await expect(main(page).locator('h1')).toHaveText('Settings') }
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const take = async (page: Page, button: string) => { const [d] = await Promise.all([page.waitForEvent('download'), main(page).getByRole('button', { name: button }).click()]); return { name: d.suggestedFilename(), text: readFileSync(await d.path(), 'utf8') } }

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A'); await request.get('/__seed?who=B') })

test('"Everything" downloads one file with every kind of record this member has, and nothing of the other founder’s', async ({ page, request }) => {
  const mine = (await (await request.get('/api/v1/people?limit=500', { headers: { authorization: `Bearer test:${A}:s1` } })).json()).data.items
  const theirs = (await (await request.get('/api/v1/people?limit=500', { headers: { authorization: `Bearer test:${B}:s1` } })).json()).data.items
  await open(page); await settings(page)
  const file = await take(page, 'Export everything')
  expect(file.name).toBe(`cuewho-everything-${today()}.json`)
  const data = JSON.parse(file.text)
  expect(data.format).toBe('cuewho-export-1'); expect(data.readme).toContain('CueWho keeps no copy')
  expect(data.people.map((p: any) => p.id).sort()).toEqual(mine.map((p: any) => p.id).sort())
  for (const key of ['details', 'routes', 'followUps', 'history', 'projects']) expect(data[key].length, key).toBeGreaterThan(0)
  for (const p of theirs) expect(file.text.includes(p.id)).toBe(false)
  await expect(page.locator('#toast')).toContainText('Downloaded')
})

test('"People and notes" downloads a spreadsheet file: a header and a row for every person and note', async ({ page }) => {
  await open(page); await settings(page)
  const file = await take(page, 'Export people and notes')
  expect(file.name).toBe(`cuewho-people-and-notes-${today()}.csv`)
  const lines = file.text.replace(/^\ufeff/, '').trim().split('\r\n')
  expect(lines[0]).toBe('"Name","Organisation","Role","City","Where you met","Email","Phone","Status","Note type","Note","Note date","Tags","Used for matching"')
  expect(lines.filter(l => l.startsWith('"Tunde Afolayan",')).length).toBe(2) // his two notes
  expect(lines.length).toBeGreaterThanOrEqual(1 + 16)
})

test('the page keeps no copy of an export: nothing in browser storage, and the download address stops working', async ({ page }) => {
  await open(page); await settings(page)
  const urls: string[] = []; page.on('request', r => { if (r.url().includes('/export/')) urls.push(r.url()) })
  await take(page, 'Export everything')
  const kept = await page.evaluate(() => JSON.stringify([Object.keys(localStorage).filter(k => !/^sb-|supabase/.test(k)), Object.keys(sessionStorage)]))
  expect(kept).toBe('[[],[]]')
  expect(urls.length).toBe(1)
  const again = await page.request.get(urls[0], { headers: { authorization: `Bearer test:${A}:s1` } })
  expect(again.status()).toBe(404) // the ticket was used once
})

test('an export with a sign-in older than ten minutes asks the member to sign in again and downloads nothing', async ({ page, request }) => {
  await open(page); await settings(page); await request.get('/__stale?who=A')
  let downloads = 0; page.on('download', () => downloads++)
  await main(page).getByRole('button', { name: 'Export everything' }).click()
  await expect(panel(page)).toContainText('Sign in again'); await expect(panel(page)).toContainText('last ten minutes'); await expect(panel(page)).toContainText('export your records')
  expect(downloads).toBe(0)
  await panel(page).getByRole('button', { name: 'Sign in again' }).click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
})

test('a fourth export within the hour is refused with the reason', async ({ page }) => {
  await open(page); await settings(page)
  for (let i = 0; i < 3; i++) await take(page, 'Export everything')
  await main(page).getByRole('button', { name: 'Export people and notes' }).click()
  await expect(page.locator('#toast')).toContainText('three times an hour')
})
