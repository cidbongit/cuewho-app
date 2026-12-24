// Patch 2A.1: real-card behaviour. Sideways cards are turned, coloured print is read, a card with no person on it
// gets no invented name, and a second side adds to the draft without overwriting it.
// Every card here is drawn by the test with invented details; the reader is the one shipped with the site.
import { test, expect, type Page } from '@playwright/test'
const panel = (page: Page) => page.locator('#panel')
const field = (page: Page, name: string) => panel(page).locator(`#cwDraft [name=${name}]`)
type Line = { t: string; x: number; y: number; size?: number; color?: string; bold?: boolean }
type Card = { w?: number; h?: number; bg?: string; bands?: { x: number; y: number; w: number; h: number; color: string }[]; lines: Line[]; turns?: number }
// Draws a card in the page and returns it as a PNG, optionally turned by quarter-turns.
async function drawn(page: Page, card: Card): Promise<Buffer> {
  const b64 = await page.evaluate((c) => {
    const W = c.w ?? 1400, H = c.h ?? 800, k = document.createElement('canvas'); k.width = W; k.height = H
    const t = k.getContext('2d')!; t.fillStyle = c.bg ?? '#fff'; t.fillRect(0, 0, W, H)
    for (const b of c.bands ?? []) { t.fillStyle = b.color; t.fillRect(b.x, b.y, b.w, b.h) }
    for (const l of c.lines) { t.fillStyle = l.color ?? '#111'; t.font = `${l.bold ? '700 ' : ''}${l.size ?? 44}px Arial, Helvetica, sans-serif`; t.fillText(l.t, l.x, l.y) }
    const n = (c.turns ?? 0) % 4; if (!n) return k.toDataURL('image/png').split(',')[1]
    const r = document.createElement('canvas'); r.width = n % 2 ? H : W; r.height = n % 2 ? W : H
    const u = r.getContext('2d')!; u.translate(r.width / 2, r.height / 2); u.rotate(n * Math.PI / 2); u.drawImage(k, -W / 2, -H / 2)
    return r.toDataURL('image/png').split(',')[1]
  }, card)
  return Buffer.from(b64, 'base64')
}
const FRONT: Card = { lines: [
  { t: 'Sterling Wave Logistics Ltd', x: 90, y: 150, size: 58, bold: true }, { t: 'Engr. Musa A. Bello', x: 90, y: 330, size: 54, bold: true }, { t: 'Managing Director', x: 90, y: 400 },
  { t: '0803 000 0103', x: 90, y: 560 }, { t: 'Plot 12, Aminu Kano Crescent, Abuja', x: 90, y: 640 }] }
async function scan(page: Page) {
  page.on('filechooser', () => {})
  await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click()
  await page.locator('#platCapture').click()
  await panel(page).getByRole('button', { name: 'Choose photo' }).first().click()
}
const give = async (page: Page, card: Card) => panel(page).locator('#cardFile').setInputFiles({ name: 'card.png', mimeType: 'image/png', buffer: await drawn(page, card) })

test('a card photographed sideways or upside down is turned the right way up and read', async ({ page }) => {
  test.setTimeout(150_000)
  for (const turns of [1, 3, 2]) {
    await scan(page); await give(page, { ...FRONT, turns })
    await expect(field(page, 'name'), 'turns ' + turns).toHaveValue('Engr. Musa A. Bello', { timeout: 70_000 })
    await expect(field(page, 'role')).toHaveValue('Managing Director'); await expect(field(page, 'phone')).toHaveValue('+2348030000103')
    await expect(panel(page).locator('#cwMessage')).toContainText('turned the right way up')
    // the picture the member checks against is upright too: wider than tall
    const [w, h] = await panel(page).locator('#cwSource img').evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])
    expect(w).toBeGreaterThan(h)
  }
})

test('an upright card is not turned, and nothing says it was', async ({ page }) => {
  await scan(page); await give(page, FRONT)
  await expect(field(page, 'name')).toHaveValue('Engr. Musa A. Bello', { timeout: 70_000 })
  await expect(panel(page).locator('#cwMessage')).not.toContainText('turned')
})

test('coloured print is read: yellow on white, and white on a green band', async ({ page }) => {
  await scan(page)
  await give(page, { bands: [{ x: 0, y: 520, w: 1400, h: 280, color: '#0a9a3c' }], lines: [
    { t: 'Fatima Abubakar', x: 90, y: 160, size: 60, bold: true, color: '#1b3fa0' }, { t: 'Sales Manager', x: 90, y: 240, color: '#d22' },
    { t: 'fatima@greenfield.example', x: 90, y: 400, size: 48, color: '#e8c800' },
    { t: 'OFFICE ADDRESS', x: 90, y: 600, color: '#fff' }, { t: '14 Marina Road, Lagos', x: 90, y: 670, size: 48, bold: true, color: '#fff' }, { t: '0803 000 0105', x: 800, y: 670, size: 48, bold: true, color: '#fff' }] })
  await expect(field(page, 'name')).toHaveValue('Fatima Abubakar', { timeout: 70_000 })
  await expect(field(page, 'email')).toHaveValue('fatima@greenfield.example')       // yellow on white
  await expect(field(page, 'phone')).toHaveValue('+2348030000105')                   // white on green
  await expect(field(page, 'address')).toHaveValue(/14 Marina Road/)
})

test('a card with no person on it gets no invented name, and can be saved under the organisation', async ({ page }) => {
  await scan(page)
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill(['KANO STAR', 'ZARAPARTNERS', 'Bureau De Change', 'Dollar * Pound * Euro', 'OFFICE ADDRESS', 'ADEOLA ODEKU STREET, 08030000101', 'Opp. Central Hotel', 'Wuse Zone 4, Abuja'].join('\n'))
  await panel(page).getByRole('button', { name: 'Fill draft' }).click()
  await expect(field(page, 'org')).toHaveValue('ZARAPARTNERS'); await expect(field(page, 'name')).toHaveValue('')
  await expect(panel(page)).toContainText('No person’s name was found on this card')
  await expect(panel(page).getByRole('button', { name: 'Bureau De Change' })).toHaveCount(0)
  await panel(page).getByRole('button', { name: 'Use the organisation’s name' }).click()
  await expect(field(page, 'name')).toHaveValue('ZARAPARTNERS')
  await expect(panel(page)).not.toContainText('No person’s name was found on this card')
})

test('with no evidence the likely line is offered, not guessed; choosing it fills the name', async ({ page }) => {
  await scan(page)
  await panel(page).getByRole('button', { name: 'Paste text' }).click()
  await panel(page).locator('textarea[name=printed]').fill('Zed Quo\nNorthgate Supplies\n08030000106')
  await panel(page).getByRole('button', { name: 'Fill draft' }).click()
  await expect(field(page, 'name')).toHaveValue('')
  await panel(page).getByRole('button', { name: 'Zed Quo' }).click()
  await expect(field(page, 'name')).toHaveValue('Zed Quo'); await expect(field(page, 'org')).toHaveValue('Northgate Supplies')
})

test('the other side adds what is missing and never overwrites what the first side gave', async ({ page }) => {
  test.setTimeout(150_000)
  await scan(page); await give(page, FRONT)
  await expect(field(page, 'name')).toHaveValue('Engr. Musa A. Bello', { timeout: 70_000 })
  await expect(field(page, 'email')).toHaveValue('')
  await panel(page).getByRole('button', { name: 'Add the other side' }).click()
  await expect(panel(page)).toContainText('What you already have is kept')
  // the back carries another name-like line, a second phone number, the email and the website
  await give(page, { lines: [{ t: 'Tunde Bakare', x: 90, y: 150, size: 54, bold: true }, { t: 'Personal Assistant', x: 90, y: 220 }, { t: '0809 000 0111', x: 90, y: 380 },
    { t: 'musa@sterlingwave.example', x: 90, y: 470 }, { t: 'www.sterlingwave.example', x: 90, y: 560 }] })
  await expect(field(page, 'email')).toHaveValue('musa@sterlingwave.example', { timeout: 70_000 })
  await expect(field(page, 'website')).toHaveValue('www.sterlingwave.example')
  await expect(field(page, 'name')).toHaveValue('Engr. Musa A. Bello'); await expect(field(page, 'role')).toHaveValue('Managing Director')
  await expect(field(page, 'phone')).toHaveValue('+2348030000103'); await expect(field(page, 'org')).toHaveValue('Sterling Wave Logistics Ltd')
  await expect(panel(page).locator('#cwMessage')).toContainText('Other side read')
  await expect(field(page, 'op_0')).toHaveValue('+2348090000111') // since release 2D.1 the second number is kept beside the main one, not offered as a choice
  // reading the back again (turned by hand) still leaves the front's fields alone
  await panel(page).getByRole('button', { name: 'Rotate' }).click()
  await expect(panel(page).locator('#cwMessage')).toContainText(/Other side read|Found/, { timeout: 70_000 })
  await expect(field(page, 'name')).toHaveValue('Engr. Musa A. Bello'); await expect(field(page, 'phone')).toHaveValue('+2348030000103')
})
