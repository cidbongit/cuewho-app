// Release 2B: every photo is rebuilt from its picture parts before it is stored. Nothing else in the file survives.
import { test, expect } from 'vitest'
import { cleanJpeg } from '../../supabase/functions/_shared/jpeg.ts'
import * as pic from '../fixtures/pictures.ts'

/** The segments of a JPEG, as marker bytes, up to the first scan. */
function markers(b: Uint8Array): number[] {
  const out: number[] = []; let i = 2
  while (i + 3 < b.length && b[i] === 0xff) { const m = b[i + 1]; out.push(m); if (m === 0xda) break; i += 2 + ((b[i + 2] << 8) | b[i + 3]) }
  return out
}
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1')
const refuses = (b: Uint8Array) => { try { cleanJpeg(b); return 'accepted' } catch (e: any) { return `${e.status} ${e.code}` } }

test('a plain photo comes back with its size, starting and ending as a JPEG, with only picture parts', () => {
  for (const [name, w, h] of [['baseline', 320, 240], ['progressive', 320, 240], ['grey', 320, 240], ['selfieBig', 1280, 960], ['card', 800, 480]] as const) {
    const r = cleanJpeg(pic[name])
    expect([name, r.width, r.height]).toEqual([name, w, h])
    expect([...r.jpeg.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe0]); expect([...r.jpeg.subarray(-2)]).toEqual([0xff, 0xd9])
    // one fresh JFIF header, then only tables, one frame header and the scans
    const ms = markers(r.jpeg)
    expect(ms[0]).toBe(0xe0); expect(ms.slice(1).every(m => [0xdb, 0xc4, 0xdd, 0xc0, 0xc1, 0xc2, 0xda].includes(m))).toBe(true)
    expect(ms.filter(m => m >= 0xc0 && m <= 0xc2).length).toBe(1)
    expect(r.jpeg.length).toBeLessThanOrEqual(pic[name].length + 18)
  }
})
test('a location, camera details, a colour profile, XMP and a comment are all gone', () => {
  const before = text(pic.dressed)
  for (const m of ['EXIFMARKER', 'CameraMaker', 'ICCMARKER', 'XMPMARKER', 'COMMENTMARKER']) expect(before).toContain(m)
  const after = text(cleanJpeg(pic.dressed).jpeg)
  for (const m of ['EXIFMARKER', 'CameraMaker', 'ICCMARKER', 'XMPMARKER', 'COMMENTMARKER', 'Exif', 'GPS', 'http://ns.adobe.com']) expect(after).not.toContain(m)
  // what is left is the same picture data the plain file has
  expect(cleanJpeg(pic.dressed).jpeg.length).toBeLessThan(pic.dressed.length - 400)
})
test('anything after the end of the picture is dropped', () => {
  const r = cleanJpeg(pic.trailing)
  expect(text(r.jpeg)).not.toMatch(/script|TRAILMARKER|PK\x03\x04/); expect([...r.jpeg.subarray(-2)]).toEqual([0xff, 0xd9])
  expect(Buffer.from(r.jpeg).equals(Buffer.from(cleanJpeg(pic.baseline).jpeg))).toBe(true)
})
test('cleaning twice changes nothing more', () => {
  const once = cleanJpeg(pic.dressed).jpeg
  expect(Buffer.from(cleanJpeg(once).jpeg).equals(Buffer.from(once))).toBe(true)
})
test('files that are not a JPEG photo are refused, whatever they are called', () => {
  for (const name of ['png', 'gif', 'svg', 'html', 'jpegStartThenHtml'] as const) expect([name, refuses(pic[name])]).toEqual([name, '422 E00'])
  expect(refuses(new Uint8Array(0))).toBe('422 E00'); expect(refuses(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe('422 E00')
})
test('broken and unusual JPEGs are refused: cut short, no end, CMYK, 12-bit, two frames, arithmetic coding, a late change of height', () => {
  for (const name of ['cutShort', 'noEnd', 'cmyk', 'twelveBit', 'twoFrames', 'arithmetic', 'lineCount'] as const) expect([name, refuses(pic[name])]).toEqual([name, '422 E00'])
})
