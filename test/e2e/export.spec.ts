// Taking your records away. One press of "Export your records" asks the service once; the dialog then offers the same
// copy three ways (a readable Excel workbook of everything, people and notes as Excel, and the data file). The copy is
// held only while the dialog is open. Until 23 December 2026 each file was its own request, and Felix met the
// three-an-hour limit after three files.
import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
const open = async (page: Page, who = A) => { await page.goto('/?as=' + who); await expect(page.locator('#app nav')).toBeVisible() }
const panel = (page: Page) => page.locator('#panel')
const main = (page: Page) => page.locator('#main')
const settings = async (page: Page) => { await page.getByRole('button', { name: 'Profile and settings' }).click(); await panel(page).getByRole('button', { name: /Profile and preferences/ }).click(); await expect(main(page).locator('h1')).toHaveText('Settings') }
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const WORKBOOK = /Everything, to read/, PEOPLE = /People and notes/, DATA = /Everything, as a data file/
const ready = async (page: Page) => { await main(page).getByRole('button', { name: 'Export your records' }).click(); await expect(page.locator('#dialogTitle')).toHaveText('Export your records'); await expect(panel(page)).toContainText('Your records are ready') }
const save = async (page: Page, button: RegExp) => { const [d] = await Promise.all([page.waitForEvent('download'), panel(page).getByRole('button', { name: button }).click()]); return { name: d.suggestedFilename(), bytes: readFileSync(await d.path()) } }
const asks = (page: Page) => { const seen: string[] = []; page.on('request', r => { const u = new URL(r.url()); if (u.pathname.includes('/api/v1/export') && r.method() !== 'OPTIONS') seen.push(r.method() + ' ' + u.pathname.replace(/[0-9a-f-]{36}$/, ':ticket')) }); return seen }

test.beforeEach(async ({ request }) => { await request.get('/__reset'); await request.get('/__seed?who=A'); await request.get('/__seed?who=B') })

test('one export gives all three files from a single request, and nothing downloads until the member chooses', async ({ page, request }) => {
  const mine = (await (await request.get('/api/v1/people?limit=500', { headers: { authorization: `Bearer test:${A}:s1` } })).json()).data.items
  const theirs = (await (await request.get('/api/v1/people?limit=500', { headers: { authorization: `Bearer test:${B}:s1` } })).json()).data.items
  await open(page); await settings(page)
  const seen = asks(page); let downloads = 0; page.on('download', () => downloads++)
  await ready(page); expect(downloads).toBe(0)
  await expect(panel(page)).toContainText('dropped when you close')

  const data = await save(page, DATA)
  expect(data.name).toBe(`cuewho-everything-${today()}.json`)
  const json = JSON.parse(data.bytes.toString('utf8'))
  expect(json.format).toBe('cuewho-export-1'); expect(json.readme).toContain('CueWho keeps no copy')
  expect(json.people.map((p: any) => p.id).sort()).toEqual(mine.map((p: any) => p.id).sort())
  for (const key of ['details', 'routes', 'followUps', 'history', 'projects']) expect(json[key].length, key).toBeGreaterThan(0)
  for (const p of theirs) expect(data.bytes.includes(p.id)).toBe(false)

  const book = await save(page, WORKBOOK), text = book.bytes.toString('utf8') // the parts are stored uncompressed, so they can be read here
  expect(book.name).toBe(`cuewho-everything-${today()}.xlsx`); expect([...book.bytes.subarray(0, 4)]).toEqual([0x50, 0x4b, 3, 4])
  expect([...text.matchAll(/<sheet name="([^"]+)"/g)].map(m => m[1])).toEqual(['About', 'People', 'Notes', 'Meetings', 'Follow-ups', 'History', 'Routes', 'Projects', 'Questions', 'Drafts', 'My cards', 'Other cards', 'Merges'])
  expect(text).toContain('<t xml:space="preserve">Tunde Afolayan</t>'); expect(text).toContain('<t xml:space="preserve">Can introduce</t>')
  for (const p of theirs) expect(text.includes(p.id)).toBe(false)

  const people = await save(page, PEOPLE), sheet = people.bytes.toString('utf8')
  expect(people.name).toBe(`cuewho-people-and-notes-${today()}.xlsx`)
  expect(sheet).toContain('<sheet name="People and notes" sheetId="1" r:id="rId1"/>')
  expect(sheet).toContain('<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Name</t></is></c>') // the first header cell is the word Name
  expect(sheet.split('<t xml:space="preserve">Tunde Afolayan</t>').length - 1).toBe(2) // his two notes
  await expect(page.locator('#toast')).toContainText('.xlsx')

  expect(seen).toEqual(['POST /api/v1/export', 'GET /api/v1/export/:ticket']) // asked once, for all three
  expect(downloads).toBe(3)
})

test('the copy is held only while the dialog is open: nothing in browser storage, the address is dead, and opening again asks again', async ({ page }) => {
  await open(page); await settings(page)
  const urls: string[] = []; page.on('request', r => { if (/\/export\/[0-9a-f-]{36}$/.test(new URL(r.url()).pathname) && r.method() === 'GET') urls.push(r.url()) })
  await ready(page); await save(page, DATA)
  const kept = await page.evaluate(() => JSON.stringify([Object.keys(localStorage).filter(k => !/^sb-|supabase/.test(k)), Object.keys(sessionStorage)]))
  expect(kept).toBe('[[],[]]')
  expect((await page.request.get(urls[0], { headers: { authorization: `Bearer test:${A}:s1` } })).status()).toBe(404) // the ticket was used once
  await panel(page).getByRole('button', { name: 'Close', exact: true }).last().click(); await expect(panel(page)).toBeHidden()
  await ready(page); expect(urls.length).toBe(2) // a fresh copy, not a kept one
})

test('an export with a sign-in older than ten minutes asks the member to sign in again and offers no files', async ({ page, request }) => {
  await open(page); await settings(page); await request.get('/__stale?who=A')
  let downloads = 0; page.on('download', () => downloads++)
  await main(page).getByRole('button', { name: 'Export your records' }).click()
  await expect(panel(page)).toContainText('Sign in again'); await expect(panel(page)).toContainText('last ten minutes'); await expect(panel(page)).toContainText('export your records')
  await expect(panel(page).getByRole('button', { name: WORKBOOK })).toHaveCount(0); expect(downloads).toBe(0)
  await panel(page).getByRole('button', { name: 'Sign in again' }).click()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible()
})

test('three exports an hour, each good for all three files; the fourth is refused with the reason', async ({ page }) => {
  await open(page); await settings(page)
  for (let i = 0; i < 3; i++) { await ready(page); await save(page, WORKBOOK); await save(page, PEOPLE); await panel(page).getByRole('button', { name: 'Close', exact: true }).last().click(); await expect(panel(page)).toBeHidden() }
  await main(page).getByRole('button', { name: 'Export your records' }).click()
  await expect(page.locator('#toast')).toContainText('three times an hour'); await expect(panel(page)).toBeHidden()
})
