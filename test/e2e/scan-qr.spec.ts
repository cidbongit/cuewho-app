// Release 2E.2, patch 1: "Scan a QR code". The camera opens inside CueWho; the moment it sees a contact code the
// review draft opens, with no photo taken. Signed in as a founder. Every code here is drawn by the tests.
import { test, expect, type Page, type APIRequestContext } from '@playwright/test'
import encodeQR from 'qr'
const A = '00000000-0000-4000-8000-0000000000a1'
const H = { authorization: `Bearer test:${A}:s1` }
const panel = (page: Page) => page.locator('#panel')
const field = (page: Page, name: string) => panel(page).locator(`#cwDraft [name=${name}]`)
const people = async (request: APIRequestContext) => (await (await request.get('/api/v1/people?limit=500', { headers: H })).json()).data.items as any[]
const CARD = ['BEGIN:VCARD', 'VERSION:3.0', 'N:;Musa Bello;;;', 'FN:Musa Bello', 'ORG:Sterling Wave Logistics Ltd', 'TITLE:Managing Director', 'TEL;TYPE=CELL:+2348030000103', 'TEL;TYPE=CELL:+2348030000104',
  'EMAIL;TYPE=WORK:musa.bello@sterlingwave.example', 'URL:sterlingwave.example', 'END:VCARD'].join('\r\n')
/** A camera for the page: what it "sees" is a picture of a QR code holding `text` (or nothing, for a blank wall). */
async function camera(page: Page, text: string | null, how: 'works' | 'refused' | 'none' = 'works') {
  await page.addInitScript(({ matrix, how }) => {
    const w = window as any; w.__asked = []; w.__streams = []
    if (how === 'none') { Object.defineProperty(Navigator.prototype, 'mediaDevices', { value: undefined, configurable: true }); return }
    delete w.BarcodeDetector                                         // the built-in reader, as on a phone without one of its own
    navigator.mediaDevices.getUserMedia = async (c: any) => {
      w.__asked.push(c)
      if (how === 'refused') throw new DOMException('Permission denied', 'NotAllowedError')
      const k = document.createElement('canvas'); k.width = 960; k.height = 720; const t = k.getContext('2d')!
      let tick = 0
      const draw = () => { t.fillStyle = tick++ % 2 ? '#f4f4f4' : '#f6f6f6'; t.fillRect(0, 0, k.width, k.height)
        if (matrix) { const n = matrix.length, cell = Math.floor(520 / n), x0 = Math.round((k.width - cell * n) / 2), y0 = Math.round((k.height - cell * n) / 2); t.fillStyle = '#fff'; t.fillRect(x0 - 24, y0 - 24, cell * n + 48, cell * n + 48); t.fillStyle = '#111'
          for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (matrix[y][x]) t.fillRect(x0 + x * cell, y0 + y * cell, cell, cell) } }
      draw(); setInterval(draw, 100)
      const s = (k as any).captureStream(10); w.__streams.push(s); return s
    }
  }, { matrix: text === null ? null : encodeQR(text, 'raw', { ecc: 'medium' }), how })
}
const cameraOff = (page: Page) => page.evaluate(() => (window as any).__streams.length > 0 && (window as any).__streams.every((s: MediaStream) => s.getTracks().every(t => t.readyState === 'ended')))
const start = async (page: Page) => { await page.goto('/?as=' + A); await expect(page.locator('#app nav')).toBeVisible(); await page.locator('#platCapture').click(); await panel(page).getByRole('button', { name: 'Scan a QR code' }).click() }

test.use({ viewport: { width: 390, height: 844 } })
test.beforeEach(async ({ request }) => { await request.get('/__reset') })

test('the draft opens the moment the camera sees a contact code: no photo taken, the camera switched off, nothing saved until confirmed', async ({ page, request }) => {
  const errors: string[] = []; page.on('pageerror', e => errors.push(e.message))
  const sent: string[] = []; page.on('request', r => { if (r.method() !== 'GET') sent.push(new URL(r.url()).pathname) })
  let choosers = 0; page.on('filechooser', () => { choosers++ })
  await camera(page, CARD); await start(page)
  await expect(field(page, 'name')).toHaveValue('Musa Bello')
  await expect(field(page, 'org')).toHaveValue('Sterling Wave Logistics Ltd'); await expect(field(page, 'role')).toHaveValue('Managing Director')
  await expect(field(page, 'phone')).toHaveValue('+2348030000103'); await expect(field(page, 'email')).toHaveValue('musa.bello@sterlingwave.example')
  await expect(panel(page).locator('#cwCode')).toContainText('QR code read.')
  // the draft is what the member sees: no "photograph the card" opening, the message first, a photo only as an option below it
  await expect(panel(page)).not.toContainText('Hold the phone level'); await expect(panel(page).locator('.cw-start')).toHaveCount(0)
  const y = async (sel: string) => (await panel(page).locator(sel).boundingBox())!.y
  expect(await y('#cwCode')).toBeLessThan(await y('#cwControls')); expect(await y('#cwControls')).toBeLessThan(await y('#cwDraft'))
  await expect(panel(page).getByRole('button', { name: 'Add a photo of the card' })).toBeVisible()
  expect(await cameraOff(page)).toBe(true); expect(choosers).toBe(0); expect(sent).toEqual([])
  expect(await page.evaluate(() => (window as any).__asked)).toEqual([{ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } }, audio: false }])   // the back camera, and no sound
  expect(await people(request)).toEqual([])
  await panel(page).locator('input[name=basis]').check(); await panel(page).getByRole('button', { name: 'Confirm & save' }).click()
  await expect.poll(async () => (await people(request)).map(p => [p.displayName, p.organisation, p.phoneE164])).toEqual([['Musa Bello', 'Sterling Wave Logistics Ltd', '+2348030000103']])
  expect(errors).toEqual([])
})

test('a code that is not a contact: the camera stays open and says so; Cancel switches the camera off', async ({ page, request }) => {
  await camera(page, 'Table 14, Hall B'); await start(page)
  await expect(panel(page).locator('#cwScanMsg')).toContainText('not a contact card')
  await expect(panel(page).locator('video#cwScan')).toBeVisible(); expect(await cameraOff(page)).toBe(false)
  await expect(panel(page)).toContainText('no photo is taken')
  await panel(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(panel(page).locator('video#cwScan')).toHaveCount(0)
  expect(await cameraOff(page)).toBe(true); expect(await people(request)).toEqual([])
})

test('a code that is only a link goes to Website and is never opened by CueWho', async ({ page }) => {
  const asked: string[] = []; page.on('request', r => { if (/card\.example/.test(r.url())) asked.push(r.url()) })
  await camera(page, 'https://card.example/musa-bello'); await start(page)
  await expect(field(page, 'website')).toHaveValue('https://card.example/musa-bello')
  await expect(panel(page).locator('#cwCode')).toContainText('This code is a link, not a card. CueWho has not opened it.')
  expect(await cameraOff(page)).toBe(true); expect(asked).toEqual([])
})

test('nothing in view: the camera waits, and "Take a photo instead" goes to the photo route with the camera off', async ({ page }) => {
  await camera(page, null); await start(page)
  await expect(panel(page).locator('video#cwScan')).toBeVisible()
  await page.waitForTimeout(1500); await expect(panel(page).locator('#cwDraft [name=name]')).toBeHidden()
  page.on('filechooser', () => {})
  await panel(page).getByRole('button', { name: 'Take a photo instead' }).click()
  await expect(panel(page).locator('#dialogTitle')).toHaveText('Photograph the card')       // the photo route (on a phone, the phone's own camera)
  expect(await page.evaluate(() => (window as any).__streams[0].getTracks().every((t: MediaStreamTrack) => t.readyState === 'ended'))).toBe(true)   // the scanner's camera is off
})

test('camera refused: it says so plainly and still offers the photo route', async ({ page }) => {
  await camera(page, CARD, 'refused'); await start(page)
  await expect(panel(page)).toContainText('Camera unavailable'); await expect(panel(page).getByRole('button', { name: 'Take a photo instead' })).toBeVisible()
  await expect(panel(page).locator('#cwDraft [name=name]')).toHaveCount(0)
})

test('a browser with no camera in the page goes straight to the photo route and says why', async ({ page }) => {
  page.on('filechooser', () => {})
  await camera(page, CARD, 'none'); await start(page)
  await expect(panel(page)).toContainText('Photograph the card or its QR code')
  await expect(page.locator('#toast')).toContainText('cannot show the camera here')
})

test('practice mode has no camera scan', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: /practice/i }).click(); await page.locator('#platCapture').click()
  await expect(panel(page).getByRole('button', { name: 'Scan business card' })).toBeVisible(); await expect(panel(page).getByRole('button', { name: 'Scan a QR code' })).toHaveCount(0)
})

// Tidy-up, 25 December 2026. A contact holds six numbers and four emails; a code with more says so on the draft.
test('a code with more numbers than a contact holds: the draft says how many were left out', async ({ page }) => {
  const many = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:Kemi Lawal', ...Array.from({ length: 8 }, (_, i) => 'TEL:+234803000070' + i), 'EMAIL:kemi@lawal.example', 'END:VCARD'].join('\r\n')
  await camera(page, many); await start(page)
  await expect(field(page, 'name')).toHaveValue('Kemi Lawal')
  await expect(panel(page).locator('#cwCode')).toContainText('2 more numbers in the code were left out: a contact holds six.')
  await expect(panel(page).locator('#cwCode')).toContainText('Check each one before you save.')
})
test('a code that fits says nothing about anything left out', async ({ page }) => {
  await camera(page, CARD); await start(page)
  await expect(panel(page).locator('#cwCode')).toContainText('QR code read.')
  await expect(panel(page).locator('#cwCode')).not.toContainText('left out')
})
