// Takes the card reader out of demo 1.1 and writes it as three files for the site (web/reader).
// In the demo the reader sits inside the page: the engine's script, and the engine and its English data as base64
// text of gzip bytes. Here the two data files are the gzip bytes themselves, and the worker is given them as buffers.
// Run once; the three files are committed. `node tools/extract-reader.mjs`
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
const html = readFileSync('docs/demo-1.1/CueWho_Platform_Demo.html', 'utf8')
const part = id => { const m = html.match(new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)</script>`)); if (!m) throw new Error('missing ' + id); return m[1] }
const NOTICE = `/*
 CueWho card reader. Runs in a worker on the member's own device; the card picture is never sent anywhere.
 It contains the Tesseract OCR engine (tesseract-ocr/tesseract), built for the browser as tesseract.js-core, with
 English language data (tessdata_fast). Licensed under the Apache License, Version 2.0:
 http://www.apache.org/licenses/LICENSE-2.0 . The engine includes the Leptonica image library (BSD 2-Clause).
 These are distributed without changes to the engine; see NOTICE.txt beside this file in the source.
*/
`
let worker = part('cwReader').trim()
const was = /async function unpackCardModel\(b64\) \{[\s\S]*?\n\}/
if (!was.test(worker)) throw new Error('the demo reader no longer has unpackCardModel')
worker = worker.replace(was, `async function unpackCardModel(buf) {
 let data=new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))
 return new Uint8Array(await new Response(data).arrayBuffer())
}`)
mkdirSync('web/reader', { recursive: true })
writeFileSync('web/reader/reader.js', NOTICE + worker + '\n')
for (const [id, name] of [['cwWasm', 'reader-core.bin'], ['cwEng', 'reader-eng.bin']]) {
  const bytes = Buffer.from(part(id).replace(/\s+/g, ''), 'base64')
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) throw new Error(name + ' is not gzip')
  writeFileSync('web/reader/' + name, bytes)
}
writeFileSync('web/reader/NOTICE.txt', `The card reader in this folder is third-party open-source software, unmodified apart from how it is loaded.

- Tesseract OCR engine, https://github.com/tesseract-ocr/tesseract, Apache License 2.0
- tesseract.js-core (the engine built for browsers), https://github.com/naptha/tesseract.js-core, Apache License 2.0
- English language data (tessdata_fast), https://github.com/tesseract-ocr/tessdata_fast, Apache License 2.0
- Leptonica image library (inside the engine), http://www.leptonica.org, BSD 2-Clause License

Apache License 2.0: http://www.apache.org/licenses/LICENSE-2.0
`)
console.log('wrote web/reader')
