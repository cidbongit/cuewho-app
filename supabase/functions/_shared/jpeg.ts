// Every photo is read as a picture and written out again here before it is stored. The service does not trust the
// file's name, its label or the page that sent it: it reads the bytes.
//
// Until repair 2 (after the Stage 2 review) the picture parts of the file were copied. A file built like a JPEG, with
// words in a table and no picture at all, passed. Now nothing of the upload is copied:
//   - the file must be one ordinary photo: baseline JPEG, 8 bits, grey or colour, one frame, one scan;
//   - its picture data is decoded, block by block, to the numbers that make the picture, and must fill the whole
//     picture and be followed at once by the end marker;
//   - those numbers are written out afresh with CueWho's own tables: the standard quantisation tables at the
//     quality nearest the upload's, and the standard coding tables. The header is written here too.
// So Exif (location, camera, time), XMP, colour profiles, thumbnails, comments, the upload's own tables, restart
// markers, spare tables and anything after the end are all left behind. A picture a phone or a browser made with the
// standard tables comes back the same picture bit for bit; any other is re-quantised once, to the nearest standard
// table. What is still open is said in the repair 2 test record.
import { ApiError } from './errors.ts'

const refuse = () => new ApiError(422, 'E00', 'That file is not a photo CueWho can keep. Use a JPEG photo.')
const hex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], h => parseInt(h, 16))

// The order a JPEG stores the 64 numbers of a block in, and the two example tables of the JPEG standard (Annex K).
const ZIGZAG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63]
const LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99]
const CHROMA = [17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99, ...Array(32).fill(99)]
const Q_MIN = 10, Q_MAX = 95
/** A standard table at a quality from 1 to 100, in file order, exactly as the common JPEG library scales it. */
function standardTable(base: number[], q: number): Uint8Array {
  const scale = q < 50 ? Math.floor(5000 / q) : 200 - 2 * q
  return Uint8Array.from(ZIGZAG, z => Math.min(255, Math.max(1, Math.floor((base[z] * scale + 50) / 100))))
}
const equal = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])

// The standard coding tables (Annex K): for each, how many codes there are of each length 1 to 16, then the symbols.
const STANDARD = {
  dc0: hex('00010501010101010100000000000000' + '000102030405060708090a0b'),
  ac0: hex('0002010303020403050504040000017d' + '01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa'),
  dc1: hex('00030101010101010101010000000000' + '000102030405060708090a0b'),
  ac1: hex('00020102040403040705040400010277' + '000102031104052131061241510761711322328108144291a1b1c109233352f0156272d10a162434e125f11718191a262728292a35363738393a434445464748494a535455565758595a636465666768696a737475767778797a82838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae2e3e4e5e6e7e8e9eaf2f3f4f5f6f7f8f9fa'),
}
/** For writing: the code and its length for each symbol of a standard table. */
function writer(spec: Uint8Array): { code: Uint16Array; size: Uint8Array } {
  const code = new Uint16Array(256), size = new Uint8Array(256)
  let next = 0, at = 16
  for (let len = 1; len <= 16; len++) { for (let n = spec[len - 1]; n > 0; n--) { code[spec[at]] = next++; size[spec[at++]] = len } next <<= 1 }
  return { code, size }
}
const WRITE = { dc: [writer(STANDARD.dc0), writer(STANDARD.dc1)], ac: [writer(STANDARD.ac0), writer(STANDARD.ac1)] }

/** For reading: a coding table from the upload, checked before it is used. */
type Reader = { min: Int32Array; max: Int32Array; first: Int32Array; symbols: Uint8Array }
function reader(counts: Uint8Array, symbols: Uint8Array, dc: boolean): Reader {
  const min = new Int32Array(17), max = new Int32Array(17).fill(-1), first = new Int32Array(17)
  let code = 0, at = 0
  for (let len = 1; len <= 16; len++) {
    const n = counts[len - 1]
    if (n) { min[len] = code; first[len] = at; code += n; at += n; max[len] = code - 1 }
    if (code > 1 << len) throw refuse()                                               // more codes than that length can hold
    code <<= 1
  }
  if (at === 0 || at !== symbols.length) throw refuse()
  const seen = new Uint8Array(256)
  for (const s of symbols) {
    if (seen[s]++) throw refuse()
    // A baseline photo's numbers fit 11 bits (the first of a block) and 10 bits (the rest); a run with no number is only "end" or "16 zeros".
    if (dc ? s > 11 : ((s & 15) > 10 || ((s & 15) === 0 && s !== 0x00 && s !== 0xf0))) throw refuse()
  }
  return { min, max, first, symbols }
}

type Frame = { width: number; height: number; colour: boolean; h: number; v: number; tq: number[] }
type Scan = { start: number; td: number[]; ta: number[] }
type Tables = { q: (Uint8Array | null)[]; dc: (Reader | null)[]; ac: (Reader | null)[]; restart: number }

/** Reads the picture data from `scan.start` and writes the whole new file at quality `q`. Returns it and where the data ended. */
function rewrite(b: Uint8Array, frame: Frame, scan: Scan, t: Tables, q: number): { jpeg: Uint8Array; end: number } {
  const parts = frame.colour ? 3 : 1
  const qIn = frame.tq.map(i => t.q[i]!), qOut = [standardTable(LUMA, q), standardTable(CHROMA, q)]
  const dcIn = scan.td.map(i => t.dc[i]!), acIn = scan.ta.map(i => t.ac[i]!)

  // ---- writing
  let out = new Uint8Array(Math.max(4096, b.length + 1024)), n = 0
  const byte = (v: number) => { if (n === out.length) { if (n > 8_388_608) throw refuse(); const bigger = new Uint8Array(n * 2); bigger.set(out); out = bigger } out[n++] = v }
  const bytes = (...list: (number | Uint8Array)[]) => { for (const x of list) if (typeof x === 'number') byte(x); else for (const v of x) byte(v) }
  let hold = 0, held = 0
  const put = (value: number, size: number) => {
    hold = (hold << size) | value; held += size
    while (held >= 8) { const v = (hold >>> (held - 8)) & 0xff; byte(v); if (v === 0xff) byte(0); held -= 8 }
    hold &= (1 << held) - 1
  }
  const number = (v: number, table: { code: Uint16Array; size: Uint8Array }, run: number) => {
    let size = 0; for (let a = Math.abs(v); a; a >>= 1) size++
    const s = (run << 4) | size
    put(table.code[s], table.size[s]); if (size) put(v < 0 ? v + (1 << size) - 1 : v, size)
  }
  bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00)   // a fresh JFIF header: no density, no thumbnail
  bytes(0xff, 0xdb, 0x00, 0x43, 0x00, qOut[0]); if (frame.colour) bytes(0xff, 0xdb, 0x00, 0x43, 0x01, qOut[1])
  bytes(0xff, 0xc0, 0x00, 8 + 3 * parts, 0x08, frame.height >> 8, frame.height & 255, frame.width >> 8, frame.width & 255, parts)
  if (frame.colour) bytes(1, (frame.h << 4) | frame.v, 0, 2, 0x11, 1, 3, 0x11, 1); else bytes(1, 0x11, 0)
  bytes(0xff, 0xc4, 0x00, 0x1f, 0x00, STANDARD.dc0, 0xff, 0xc4, 0x00, 0xb5, 0x10, STANDARD.ac0)
  if (frame.colour) bytes(0xff, 0xc4, 0x00, 0x1f, 0x01, STANDARD.dc1, 0xff, 0xc4, 0x00, 0xb5, 0x11, STANDARD.ac1)
  bytes(0xff, 0xda, 0x00, 6 + 2 * parts, parts); if (frame.colour) bytes(1, 0x00, 2, 0x11, 3, 0x11); else bytes(1, 0x00)
  bytes(0x00, 0x3f, 0x00)

  // ---- reading
  let at = scan.start, bits = 0, left = 0
  const bit = () => {
    if (left === 0) {
      if (at >= b.length) throw refuse()
      bits = b[at++]
      if (bits === 0xff) { if (b[at] !== 0x00) throw refuse(); at++ }                  // a marker where picture data should be
      left = 8
    }
    return (bits >> --left) & 1
  }
  const symbol = (r: Reader) => {
    for (let len = 1, code = 0; len <= 16; len++) { code = (code << 1) | bit(); if (code <= r.max[len]) return r.symbols[r.first[len] + code - r.min[len]] }
    throw refuse()
  }
  const value = (size: number) => { let v = 0; for (let i = 0; i < size; i++) v = (v << 1) | bit(); return v < 1 << (size - 1) ? v - (1 << size) + 1 : v }

  const block = new Int32Array(64), before = [0, 0, 0], after = [0, 0, 0]
  const one = (c: number) => {
    // read one block of component c
    block.fill(0)
    const size = symbol(dcIn[c]); before[c] += size ? value(size) : 0; block[0] = before[c]
    let k = 1
    while (k < 64) {
      const s = symbol(acIn[c]), run = s >> 4, bitsOf = s & 15
      if (!bitsOf) { if (run === 15) { k += 16; continue } break }
      k += run; if (k > 63) throw refuse()
      block[k++] = value(bitsOf)
    }
    if (k > 64) throw refuse()
    // re-quantise to CueWho's table (nothing changes when the upload already used it), keeping each number in range
    const from = qIn[c], to = qOut[c ? 1 : 0]
    let last = 0
    for (let i = 0; i < 64; i++) {
      let v = block[i]; if (!v) continue
      if (from[i] !== to[i]) { const a = Math.floor((2 * Math.abs(v) * from[i] + to[i]) / (2 * to[i])); v = v < 0 ? -a : a }
      v = i ? Math.max(-1023, Math.min(1023, v)) : Math.max(-1024, Math.min(1023, v))
      block[i] = v; if (v && i) last = i
    }
    // write it
    const w = c ? 1 : 0
    number(block[0] - after[c], WRITE.dc[w], 0); after[c] = block[0]
    for (let i = 1, run = 0; i <= last; i++) {
      if (!block[i]) { run++; continue }
      while (run > 15) { put(WRITE.ac[w].code[0xf0], WRITE.ac[w].size[0xf0]); run -= 16 }
      number(block[i], WRITE.ac[w], run); run = 0
    }
    if (last < 63) put(WRITE.ac[w].code[0x00], WRITE.ac[w].size[0x00])
  }
  const across = frame.colour ? 8 * frame.h : 8, down = frame.colour ? 8 * frame.v : 8
  const units = Math.ceil(frame.width / across) * Math.ceil(frame.height / down), lumas = frame.colour ? frame.h * frame.v : 1
  for (let u = 0, restarts = 0; u < units; u++) {
    if (t.restart && u && u % t.restart === 0) {                                       // a restart marker is due: it must be there, in order
      left = 0
      if (b[at] !== 0xff) throw refuse()
      while (b[at] === 0xff) at++
      if (b[at++] !== 0xd0 + (restarts++ & 7)) throw refuse()
      before.fill(0)
    }
    for (let i = 0; i < lumas; i++) one(0)
    if (frame.colour) { one(1); one(2) }
  }
  if (held) put((1 << (8 - held)) - 1, 8 - held)
  bytes(0xff, 0xd9)
  return { jpeg: out.slice(0, n), end: at }
}

/**
 * Reads an upload as a photo and returns the same picture written afresh, with its size.
 * `maxBytes`: a picture that was within this limit as it arrived is never pushed over it by the rewriting.
 */
export function cleanJpeg(b: Uint8Array, maxBytes?: number): { jpeg: Uint8Array; width: number; height: number } {
  if (!(b instanceof Uint8Array) || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw refuse()
  const t: Tables = { q: [null, null, null, null], dc: [null, null], ac: [null, null], restart: 0 }
  let i = 2, frame: Frame | null = null, scan: Scan | null = null, arrived = 2 + 18 + 2
  while (!scan) {
    if (i + 1 >= b.length || b[i] !== 0xff) throw refuse()
    while (i < b.length && b[i] === 0xff) i++                                          // fill bytes before a marker
    if (i + 2 >= b.length) throw refuse()
    const m = b[i++], len = (b[i] << 8) | b[i + 1]
    if (m === 0xd9 || len < 2 || i + len > b.length) throw refuse()                    // the end with no picture, or a segment running off the file
    const body = b.subarray(i + 2, i + len)
    i += len
    if ((m >= 0xe0 && m <= 0xef) || m === 0xfe) continue                               // application segments and comments: not read
    arrived += 2 + len
    if (m === 0xdb) {                                                                  // quantisation tables: read, never copied
      for (let p = 0; p < body.length; p += 65) {
        const id = body[p]
        if (id > 3 || p + 65 > body.length) throw refuse()                             // 8-bit tables only, numbered 0 to 3
        const table = body.subarray(p + 1, p + 65)
        if (table.includes(0)) throw refuse()
        t.q[id] = table
      }
    } else if (m === 0xc4) {                                                           // coding tables: read, never copied
      for (let p = 0; p < body.length;) {
        const kind = body[p] >> 4, id = body[p] & 15
        if (kind > 1 || id > 1 || p + 17 > body.length) throw refuse()
        const counts = body.subarray(p + 1, p + 17), total = counts.reduce((a, c) => a + c, 0)
        if (p + 17 + total > body.length) throw refuse()
        ;(kind ? t.ac : t.dc)[id] = reader(counts, body.subarray(p + 17, p + 17 + total), kind === 0)
        p += 17 + total
      }
    } else if (m === 0xdd) {                                                           // the restart interval
      if (body.length !== 2) throw refuse()
      t.restart = (body[0] << 8) | body[1]
    } else if (m === 0xc0) {                                                           // the frame header: baseline only
      if (frame || body.length < 6) throw refuse()
      const parts = body[5], height = (body[1] << 8) | body[2], width = (body[3] << 8) | body[4]
      if (body[0] !== 8 || (parts !== 1 && parts !== 3) || body.length !== 6 + 3 * parts || !width || !height) throw refuse()
      const each = Array.from({ length: parts }, (_, c) => ({ id: body[6 + 3 * c], h: body[7 + 3 * c] >> 4, v: body[7 + 3 * c] & 15, tq: body[8 + 3 * c] }))
      if (each.some(c => c.tq > 3 || c.h < 1 || c.v < 1) || new Set(each.map(c => c.id)).size !== parts) throw refuse()
      // colour: the brightness part at full or double size, the two colour parts at single size; nothing else is a phone's photo
      if (parts === 3 && (each[0].h > 2 || each[0].v > 2 || each[1].h !== 1 || each[1].v !== 1 || each[2].h !== 1 || each[2].v !== 1)) throw refuse()
      frame = { width, height, colour: parts === 3, h: each[0].h, v: each[0].v, tq: each.map(c => c.tq) }
      ;(frame as Frame & { ids: number[] }).ids = each.map(c => c.id)
    } else if (m === 0xda) {                                                           // the scan: one, holding every part of the picture
      const parts = frame ? (frame.colour ? 3 : 1) : 0
      if (!frame || body.length !== 4 + 2 * parts || body[0] !== parts) throw refuse()
      const ids = (frame as Frame & { ids: number[] }).ids, td: number[] = [], ta: number[] = []
      for (let c = 0; c < parts; c++) {
        if (body[1 + 2 * c] !== ids[c]) throw refuse()
        td.push(body[2 + 2 * c] >> 4); ta.push(body[2 + 2 * c] & 15)
      }
      if (body[1 + 2 * parts] !== 0 || body[2 + 2 * parts] !== 63 || body[3 + 2 * parts] !== 0) throw refuse()
      if (td.some(x => x > 1 || !t.dc[x]) || ta.some(x => x > 1 || !t.ac[x]) || frame.tq.some(x => !t.q[x])) throw refuse()   // a table the picture needs is missing
      scan = { start: i, td, ta }
    } else throw refuse()                                                              // progressive, arithmetic, lossless and hierarchical frames, a late line count, anything unknown
  }
  const f = frame!
  // The quality whose standard table is nearest the upload's. A common library's file matches one exactly.
  const mine = t.q[f.tq[0]]!
  let q = Q_MIN, miss = Infinity
  for (let c = Q_MIN; c <= Q_MAX; c++) { const s = standardTable(LUMA, c); let d = 0; for (let k = 0; k < 64; k++) d += Math.abs(s[k] - mine[k]); if (d < miss) { miss = d; q = c } }
  let made = rewrite(b, f, scan, t, q)
  // After the last of the picture comes the end marker, and nothing else.
  let end = made.end
  if (b[end] !== 0xff) throw refuse()
  while (end < b.length && b[end] === 0xff) end++
  if (b[end] !== 0xd9) throw refuse()
  arrived += made.end - scan.start
  // Writing with the standard tables can make a file larger than it arrived (its own coding tables were tighter).
  // If that alone would put it over the limit, the quality comes down a little until it fits.
  if (maxBytes && arrived <= maxBytes) while (made.jpeg.length > maxBytes && q > Q_MIN) { q = Math.max(Q_MIN, q - 3); made = rewrite(b, f, scan, t, q) }
  return { jpeg: made.jpeg, width: f.width, height: f.height }
}
