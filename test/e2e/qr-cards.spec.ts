// Release 2E.1: a QR code on a card is read on the device, into the draft the member reviews. Signed in as a founder.
// Every code and card here is drawn by the tests, with invented details.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import encodeQR from 'qr'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const panel = (page: Page) => page.locator('#panel')
const field = (page: Page, name: string) => panel(page).locator(`#cwDraft [name=${name}]`)
const people = async (request: APIRequestContext) => (await (await request.get('/api/v1/people?limit=500', { headers: H })).json()).data.items as any[]
const scan = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible(); await page.locator('#platCapture').click(); await expect(panel(page)).toContainText('Photograph the card or its QR code'); await panel(page).getByRole('button', { name: 'Choose photo' }).first().click() }
// A picture with a QR code on it, and printed lines if given: drawn in the page, as a PNG.
async function picture(page: Page, text: string, o: { lines?: string[]; size?: number } = {}): Promise<{ name: string; mimeType: string; buffer: Buffer }> {
  const matrix = encodeQR(text, 'raw')
  const b64 = await page.evaluate(({ matrix, lines, size }) => {
    const k = document.createElement('canvas'); k.width = 1400; k.height = lines.length ? 800 : 1400
    const t = k.getContext('2d')!; t.fillStyle = '#fff'; t.fillRect(0, 0, k.width, k.height); t.fillStyle = '#111'
    lines.forEach((l, i) => { t.font = `${i < 2 ? '700 ' : ''}${i < 2 ? 54 : 42}px Arial, Helvetica, sans-serif`; t.fillText(l, 80, 140 + i * 105) })
    const n = matrix.length, cell = Math.floor(size / (n + 8)), x0 = lines.length ? k.width - size - 40 + cell * 4 : Math.round((k.width - cell * n) / 2), y0 = lines.length ? k.height - size - 40 + cell * 4 : Math.round((k.height - cell * n) / 2)
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (matrix[y][x]) t.fillRect(x0 + x * cell, y0 + y * cell, cell, cell)
    return k.toDataURL('image/png').split(',')[1]
  }, { matrix, lines: o.lines ?? [], size: o.size ?? (o.lines ? 420 : 1100) })
  return { name: 'IMG_0001.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') }
}
const CARD = ['BEGIN:VCARD', 'VERSION:3.0', 'N:Bello;Musa;;;', 'FN:Musa Bello', 'ORG:Sterling Wave Logistics Ltd', 'TITLE:Managing Director', 'TEL;TYPE=CELL:+2348030000103', 'TEL;TYPE=WORK:+23490000104',
  'EMAIL:musa.bello@sterlingwave.example', 'URL:https://www.sterlingwave.example', 'BDAY:1975-03-04', 'NOTE:Prefers calls', 'END:VCARD'].join('\n')
const writes = (page: Page) => { const sent: string[] = []; page.on('request', r => { if (r.method() !== 'GET') sent.push(new URL(r.url()).pathname) }); return sent }

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request, page }) => { await request.get('/__reset'); page.on('filechooser', () => {}) })

test('a QR contact card is read into the draft on the device: every number and email, nothing else, and nothing sent until the member saves', async ({ page, request }) => {
  await scan(page); const sent = writes(page)
  await panel(page).locator('#cardFile').setInputFiles(await picture(page, CARD))
  await expect(field(page, 'name')).toHaveValue('Musa Bello', { timeout: 30_000 })
  await expect(panel(page).locator('#cwCode')).toContainText('QR code read')
  await expect(field(page, 'org')).toHaveValue('Sterling Wave Logistics Ltd'); await expect(field(page, 'role')).toHaveValue('Managing Director')
  await expect(field(page, 'phone')).toHaveValue('+2348030000103'); await expect(field(page, 'email')).toHaveValue('musa.bello@sterlingwave.example')
  await expect(field(page, 'website')).toHaveValue('https://www.sterlingwave.example')
  await expect(field(page, 'op_0')).toHaveValue('+23490000104'); await expect(field(page, 'ok_0')).toHaveValue('office')
  await expect(panel(page).locator('#cwDraft')).not.toContainText(/1975|Prefers calls/); await expect(panel(page)).not.toContainText('No readable text')
  await expect(panel(page).getByRole('button', { name: 'Confirm & save' })).toBeEnabled({ timeout: 60_000 })
  expect(sent).toEqual([]) // reading the code sent nothing anywhere
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect.poll(async () => (await people(request)).length).toBe(1)
  const saved = (await people(request))[0]
  expect(saved).toMatchObject({ displayName: 'Musa Bello', organisation: 'Sterling Wave Logistics Ltd', roleTitle: 'Managing Director', email: 'musa.bello@sterlingwave.example', source: 'card' })
  expect(saved.phones).toEqual([{ value: '+2348030000103', label: 'mobile', whatsapp: false, main: true }, { value: '+23490000104', label: 'office', whatsapp: false, main: false }])
})

test('on a printed card that also carries a code, the code\'s details are used and the print fills what the code lacks', async ({ page }) => {
  await scan(page)
  const code = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Ngozi Adeyemi', 'TEL;TYPE=CELL:+2348030000142', 'EMAIL:ngozi@harbourlights.example', 'END:VCARD'].join('\n')
  await panel(page).locator('#cardFile').setInputFiles(await picture(page, code, { lines: ['Harbour Lights Ltd', 'Ngozi Adeyemi', 'Head of Sales', '0803 000 0999', '14 Marina Road, Lagos'] }))
  await expect(field(page, 'name')).toHaveValue('Ngozi Adeyemi', { timeout: 30_000 })
  await expect(panel(page).getByRole('button', { name: 'Confirm & save' })).toBeEnabled({ timeout: 90_000 })
  await expect(field(page, 'phone')).toHaveValue('+2348030000142') // the code's number, not the printed one
  await expect(field(page, 'email')).toHaveValue('ngozi@harbourlights.example')
  await expect(field(page, 'org')).toHaveValue(/Harbour Lights/); await expect(field(page, 'address')).toHaveValue(/Marina Road/) // from the print
  await expect(field(page, 'name')).toHaveValue('Ngozi Adeyemi')
})

test('a code that is only a link is not opened: the link goes into Website and the member is told', async ({ page }) => {
  const asked: string[] = []; page.on('request', r => { if (r.url().includes('cards.example')) asked.push(r.url()) })
  await scan(page)
  await panel(page).locator('#cardFile').setInputFiles(await picture(page, 'https://cards.example/p/musa-bello'))
  await expect(panel(page).locator('#cwCode')).toContainText('This code is a link, not a card', { timeout: 30_000 })
  await expect(panel(page).locator('#cwCode')).toContainText('CueWho has not opened it')
  await expect(field(page, 'website')).toHaveValue('https://cards.example/p/musa-bello'); await expect(field(page, 'name')).toHaveValue('')
  const link = panel(page).locator('#cwCode a')
  await expect(link).toHaveText(/Open link/); await expect(link).toHaveAttribute('href', 'https://cards.example/p/musa-bello'); await expect(link).toHaveAttribute('target', '_blank'); await expect(link).toHaveAttribute('rel', /noopener/)
  await expect(panel(page).getByRole('button', { name: 'Confirm & save' })).toBeEnabled({ timeout: 60_000 })
  expect(asked).toEqual([])
})

test('a WhatsApp link with a number gives the number, marked On WhatsApp; a code that is not a contact gives nothing', async ({ page }) => {
  await scan(page)
  await panel(page).locator('#cardFile').setInputFiles(await picture(page, 'https://wa.me/2348030000301'))
  await expect(field(page, 'phone')).toHaveValue('+2348030000301', { timeout: 30_000 }); await expect(field(page, 'phoneWa')).toBeChecked()
  await expect(panel(page).locator('#cwCode')).toContainText('WhatsApp')
  await scan(page)
  await panel(page).locator('#cardFile').setInputFiles(await picture(page, 'WIFI:T:WPA;S:Office;P:secret-password;;'))
  await expect(panel(page).locator('#cwCode')).toContainText('not a contact card', { timeout: 30_000 })
  await expect(panel(page)).not.toContainText('secret-password')
})

test('where the phone has its own reader, that one is used', async ({ page }) => {
  await page.addInitScript(text => { (window as any).BarcodeDetector = class { async detect() { return [{ rawValue: text, boundingBox: { x: 10, y: 10, width: 50, height: 50 } }] } } }, CARD)
  await scan(page)
  await panel(page).locator('#cardFile').setInputFiles(await picture(page, 'unreadable-by-design', { size: 300 })) // the picture's own code says something else
  await expect(field(page, 'name')).toHaveValue('Musa Bello', { timeout: 30_000 })
})
