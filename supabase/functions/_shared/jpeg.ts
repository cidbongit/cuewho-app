// Every photo is rebuilt here before it is stored. The service does not trust the file's name, its label or the page
// that sent it: it reads the bytes. Only the parts of a JPEG that make the picture are copied into a new file:
// quantisation tables, one frame header, Huffman tables, the restart interval and the scans. Everything else is
// left behind: Exif (location, camera, time), XMP, colour profiles, thumbnails, comments, and anything after the
// end of the picture. A file that is not an ordinary 8-bit JPEG photo is refused.
// The picture data itself is copied, not redrawn (see the release 2B test record for what that leaves open).
import { ApiError } from './errors.ts'

const refuse = () => new ApiError(422, 'E00', 'That file is not a photo CueWho can keep. Use a JPEG photo.')
const SOI = Uint8Array.of(0xff, 0xd8), EOI = Uint8Array.of(0xff, 0xd9)
// A fresh JFIF header: version 1.1, no density, no thumbnail. Written here, never copied from the upload.
const JFIF = Uint8Array.of(0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00)
const MAX_SCANS = 64

export function cleanJpeg(b: Uint8Array): { jpeg: Uint8Array; width: number; height: number } {
  if (!(b instanceof Uint8Array) || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) throw refuse()
  const parts: Uint8Array[] = [SOI, JFIF]
  let i = 2, width = 0, height = 0, frame = false, scans = 0
  for (;;) {
    if (i + 1 >= b.length || b[i] !== 0xff) throw refuse()
    while (i < b.length && b[i] === 0xff) i++                       // fill bytes before a marker
    if (i >= b.length) throw refuse()
    const m = b[i++]
    if (m === 0xd9) { if (!frame || !scans) throw refuse(); parts.push(EOI); break }   // the end: nothing after it is read
    if (i + 2 > b.length) throw refuse()
    const len = (b[i] << 8) | b[i + 1]
    if (len < 2 || i + len > b.length) throw refuse()
    const body = b.subarray(i, i + len)
    const keep = () => parts.push(Uint8Array.of(0xff, m), body)
    if ((m >= 0xe0 && m <= 0xef) || m === 0xfe) { i += len; continue }                 // application segments and comments: dropped
    if (m === 0xdb || m === 0xc4 || m === 0xdd) { keep(); i += len; continue }         // tables and the restart interval
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) {                                      // the frame header: baseline, extended, progressive
      if (frame || len < 8) throw refuse()
      const precision = body[2], components = body[7]
      height = (body[3] << 8) | body[4]; width = (body[5] << 8) | body[6]
      if (precision !== 8 || (components !== 1 && components !== 3) || len !== 8 + 3 * components || !width || !height) throw refuse()
      frame = true; keep(); i += len; continue
    }
    if (m === 0xda) {                                                                  // a scan: its header, then the picture data
      if (!frame || ++scans > MAX_SCANS) throw refuse()
      keep(); i += len
      let j = i
      for (;;) {
        if (j + 1 >= b.length) throw refuse()                                          // the data ran out before the end marker
        if (b[j] !== 0xff) { j++; continue }
        const next = b[j + 1]
        if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) { j += 2; continue }       // a stuffed byte or a restart marker: still data
        if (next === 0xff) { j++; continue }
        break                                                                          // a real marker: the scan is over
      }
      parts.push(b.subarray(i, j)); i = j; continue
    }
    throw refuse()   // arithmetic coding, lossless and hierarchical frames, a late line count, anything unknown
  }
  const size = parts.reduce((n, p) => n + p.length, 0), jpeg = new Uint8Array(size)
  let at = 0
  for (const p of parts) { jpeg.set(p, at); at += p.length }
  return { jpeg, width, height }
}
