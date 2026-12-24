// Every photo is read as a picture and written out again before it is stored (repair 2, after the Stage 2 review).
// Until then the picture parts were copied; a file built like a JPEG with a web page inside passed. Drawn pictures only.
import { test, expect } from 'vitest'
import { cleanJpeg } from '../../supabase/functions/_shared/jpeg.ts'
import * as pic from '../fixtures/pictures.ts'

/** The segments of a JPEG up to the first scan, and where the picture data starts. */
function parts(b: Uint8Array) {
  const list: { m: number; body: Uint8Array }[] = []; let i = 2
  while (i + 3 < b.length && b[i] === 0xff) { const m = b[i + 1], n = (b[i + 2] << 8) | b[i + 3]; list.push({ m, body: b.subarray(i + 4, i + 2 + n) }); i += 2 + n; if (m === 0xda) break }
  return { list, data: i }
}
const markers = (b: Uint8Array) => parts(b).list.map(p => p.m)
const tables = (b: Uint8Array, m: number) => parts(b).list.filter(p => p.m === m).map(p => Buffer.from(p.body).toString('hex'))
/** Everything from the first table to the end: the tables, the frame, the coding tables and the picture data. */
const picture = (b: Uint8Array) => { let i = 2; while (b[i + 1] !== 0xdb) i += 2 + ((b[i + 2] << 8) | b[i + 3]); return Buffer.from(b.subarray(i)).toString('hex') }
const text = (b: Uint8Array) => Buffer.from(b).toString('latin1')
const refuses = (b: Uint8Array) => { try { cleanJpeg(b); return 'accepted' } catch (e: any) { return `${e.status} ${e.code}` } }
const same = (a: Uint8Array, b: Uint8Array) => Buffer.from(a).equals(Buffer.from(b))

test('a plain photo comes back with its size, as one fresh header, CueWho’s tables, one frame and one run of picture data', () => {
  for (const [name, w, h, colour] of [['baseline', 320, 240, true], ['grey', 320, 240, false], ['selfieBig', 1280, 960, true], ['card', 800, 480, true], ['full', 320, 240, true], ['half', 320, 240, true], ['odd', 333, 251, true], ['face', 320, 320, true]] as const) {
    const r = cleanJpeg(pic[name])
    expect([name, r.width, r.height]).toEqual([name, w, h])
    expect([...r.jpeg.subarray(0, 4)]).toEqual([0xff, 0xd8, 0xff, 0xe0]); expect([...r.jpeg.subarray(-2)]).toEqual([0xff, 0xd9])
    expect([name, markers(r.jpeg)]).toEqual([name, colour ? [0xe0, 0xdb, 0xdb, 0xc0, 0xc4, 0xc4, 0xc4, 0xc4, 0xda] : [0xe0, 0xdb, 0xc0, 0xc4, 0xc4, 0xda]])
  }
})
test('a picture written by the usual library comes back with the same picture, bit for bit: reading and writing lose nothing', () => {
  // These files already use the standard tables, so what CueWho writes must equal what it read from the first table on.
  for (const name of ['baseline', 'grey', 'selfieBig', 'card', 'full', 'half', 'odd', 'face', 'noisy', 'tooWide'] as const) expect([name, picture(cleanJpeg(pic[name]).jpeg) === picture(pic[name])]).toEqual([name, true])
})
test('restart markers and a file’s own coding tables are not kept: the same picture comes out the same whichever way it was coded', () => {
  const plain = cleanJpeg(pic.baseline).jpeg
  expect(markers(pic.restarts)).toContain(0xdd); expect(tables(pic.optimised, 0xc4)).not.toEqual(tables(pic.baseline, 0xc4))
  expect(same(cleanJpeg(pic.restarts).jpeg, plain)).toBe(true)
  expect(same(cleanJpeg(pic.optimised).jpeg, plain)).toBe(true)
})
test('a picture with tables of its own is rewritten with CueWho’s tables', () => {
  const r = cleanJpeg(pic.ownTables)
  expect([r.width, r.height]).toEqual([320, 240])
  expect(tables(r.jpeg, 0xc4)).toEqual(tables(pic.baseline, 0xc4))                       // the standard coding tables, as the library writes them
  for (const t of tables(r.jpeg, 0xdb)) expect(tables(pic.ownTables, 0xdb)).not.toContain(t)
  expect(tables(r.jpeg, 0xdb)).toEqual(tables(cleanJpeg(r.jpeg).jpeg, 0xdb))
})
test('rewriting never pushes a picture over its limit: one that arrived within it is brought down to fit; one that arrived over it is left to be refused', () => {
  // Standard coding tables can take more room than a file's own. With no limit given, nothing is traded away.
  const plain = cleanJpeg(pic.optimised).jpeg.length, own = cleanJpeg(pic.ownTables).jpeg.length
  expect(plain).toBeGreaterThan(pic.optimised.length); expect(own).toBeGreaterThan(pic.ownTables.length)
  for (const name of ['optimised', 'ownTables'] as const) {
    const limit = pic[name].length, r = cleanJpeg(pic[name], limit)
    expect([name, r.jpeg.length <= limit, r.width, r.height]).toEqual([name, true, 320, 240])
    expect([name, same(cleanJpeg(r.jpeg, limit).jpeg, r.jpeg)]).toEqual([name, true])     // and it is settled: a second pass changes nothing
  }
  expect(same(cleanJpeg(pic.baseline, pic.baseline.length).jpeg, cleanJpeg(pic.baseline).jpeg)).toBe(true)   // a file that fits is not touched
  expect(same(cleanJpeg(pic.noisy, 20_000).jpeg, cleanJpeg(pic.noisy).jpeg)).toBe(true)                      // 51 KB arriving against a 20 KB limit: not squeezed
})
test('a location, camera details, a colour profile, XMP and a comment are all gone', () => {
  const before = text(pic.dressed)
  for (const m of ['EXIFMARKER', 'CameraMaker', 'ICCMARKER', 'XMPMARKER', 'COMMENTMARKER']) expect(before).toContain(m)
  const after = text(cleanJpeg(pic.dressed).jpeg)
  for (const m of ['EXIFMARKER', 'CameraMaker', 'ICCMARKER', 'XMPMARKER', 'COMMENTMARKER', 'Exif', 'GPS', 'http://ns.adobe.com']) expect(after).not.toContain(m)
  expect(same(cleanJpeg(pic.dressed).jpeg, cleanJpeg(pic.baseline).jpeg)).toBe(true)     // what is left is the plain picture
})
test('anything after the end of the picture is dropped', () => {
  const r = cleanJpeg(pic.trailing)
  expect(text(r.jpeg)).not.toMatch(/script|TRAILMARKER|PK\x03\x04/); expect([...r.jpeg.subarray(-2)]).toEqual([0xff, 0xd9])
  expect(same(r.jpeg, cleanJpeg(pic.baseline).jpeg)).toBe(true)
})
test('cleaning twice changes nothing more', () => {
  for (const name of ['dressed', 'ownTables', 'noisy', 'textInTable', 'grey'] as const) { const once = cleanJpeg(pic[name]).jpeg; expect([name, same(cleanJpeg(once).jpeg, once)]).toEqual([name, true]) }
})
test('files that are not a JPEG photo are refused, whatever they are called', () => {
  for (const name of ['png', 'gif', 'svg', 'html', 'jpegStartThenHtml'] as const) expect([name, refuses(pic[name])]).toEqual([name, '422 E00'])
  expect(refuses(new Uint8Array(0))).toBe('422 E00'); expect(refuses(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))).toBe('422 E00')
})
test('broken and unusual JPEGs are refused: cut short, no end, CMYK, 12-bit, two frames, arithmetic coding, a late change of height, progressive', () => {
  for (const name of ['cutShort', 'noEnd', 'cmyk', 'twelveBit', 'twoFrames', 'arithmetic', 'lineCount', 'progressive'] as const) expect([name, refuses(pic[name])]).toEqual([name, '422 E00'])
})
test('a file built like a JPEG with a web page inside and no picture is refused (the review’s file)', () => {
  expect(text(pic.pageInTable)).toContain('<script>alert(1)</script>'); expect(markers(pic.pageInTable)).toEqual(markers(pic.baseline))
  expect(refuses(pic.pageInTable)).toBe('422 E00')
})
test('a file is refused when the picture stops half way, or when anything follows the picture before the end marker', () => {
  expect(refuses(pic.halfPicture)).toBe('422 E00')
  expect(refuses(pic.junkBeforeEnd)).toBe('422 E00')
})
test('words hidden in a table do not survive: in a table the picture uses, or in a spare one', () => {
  for (const name of ['textInTable', 'spareTable'] as const) {
    expect(text(pic[name])).toContain('<script src=//x.example/a.js></script>')
    const r = cleanJpeg(pic[name])
    expect([name, /script|x\.example/.test(text(r.jpeg))]).toEqual([name, false])
  }
  expect(same(cleanJpeg(pic.spareTable).jpeg, cleanJpeg(pic.baseline).jpeg)).toBe(true)  // the spare table changes nothing
  expect(tables(cleanJpeg(pic.textInTable).jpeg, 0xc4)).toEqual(tables(pic.baseline, 0xc4))
})
test('a small file that claims to be enormous is refused at once, and the largest selfie is rewritten quickly', () => {
  let t = performance.now(); expect(refuses(pic.hugeClaim)).toBe('422 E00'); expect(performance.now() - t).toBeLessThan(500)
  t = performance.now(); cleanJpeg(pic.selfieBig); expect(performance.now() - t).toBeLessThan(3000)
})
test('thousands of damaged copies of real pictures are each either refused cleanly or rewritten into a settled file; none breaks the reader', () => {
  let seed = 20261225; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n }
  const sources = [pic.baseline, pic.grey, pic.full, pic.restarts, pic.optimised, pic.odd]
  let kept = 0, refused = 0
  for (let i = 0; i < 4000; i++) {
    const copy = Uint8Array.from(sources[i % sources.length])
    for (let n = 1 + rnd(4); n > 0; n--) {
      const at = rnd(copy.length)
      if (rnd(3) === 0) copy[at] = rnd(256); else if (rnd(2)) copy[at] ^= 1 << rnd(8); else copy.copyWithin(at, rnd(copy.length), copy.length)
    }
    const cut = rnd(10) === 0 ? copy.subarray(0, rnd(copy.length)) : copy
    let r
    try { r = cleanJpeg(cut) } catch (e: any) { expect([i, e.status, e.code]).toEqual([i, 422, 'E00']); refused++; continue }
    kept++
    expect([i, r.jpeg.length < 2_000_000, same(cleanJpeg(r.jpeg).jpeg, r.jpeg)]).toEqual([i, true, true])
    expect([...r.jpeg.subarray(0, 4), ...r.jpeg.subarray(-2)]).toEqual([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9])
  }
  expect(kept).toBeGreaterThan(100); expect(refused).toBeGreaterThan(1000)
})
