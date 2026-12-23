// Builds web/dist. `node tools/build.mjs` builds for test.cuewho.com; `--dev` builds for the local service.
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const dev = process.argv.includes('--dev')
const SUPABASE = 'https://qfzptzointccxkdfodcs.supabase.co'
// The publishable key is public by design (it only identifies the project). It is read from the environment, not stored here.
const KEY = process.env.CUEWHO_PUBLISHABLE_KEY ?? ''
if (!dev && !KEY) { console.error('Set CUEWHO_PUBLISHABLE_KEY to the project\'s publishable key before building for test.cuewho.com.'); process.exit(1) }
const OUT = process.env.CUEWHO_OUT || 'web/dist'
rmSync(OUT, { recursive: true, force: true }); mkdirSync(OUT, { recursive: true })
// The card reader: three files named by their content, fetched only when a member opens Scan. Never part of the app script.
const hashed = (from, file) => { const [stem, ext] = file.split('.'), bytes = readFileSync(from), name = `${stem}.${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${ext}`; writeFileSync(`${OUT}/${name}`, bytes); return name }
const READER = { worker: hashed('web/reader/reader.js', 'reader.js'), core: hashed('web/reader/reader-core.bin', 'reader-core.bin'), eng: hashed('web/reader/reader-eng.bin', 'reader-eng.bin') }
await build({ entryPoints: ['web/src/main.js'], bundle: true, format: 'esm', outfile: OUT + '/app.js', target: 'es2022', legalComments: 'none',
  define: { __DEV__: String(dev), __API_BASE__: JSON.stringify(dev ? '/api/v1' : SUPABASE + '/functions/v1/api/v1'),
    __SUPABASE_URL__: JSON.stringify(SUPABASE), __SUPABASE_KEY__: JSON.stringify(KEY), __READER__: JSON.stringify(READER) },
  alias: { '#auth': dev ? './web/src/auth-dev.js' : './web/src/auth.js' }, minifySyntax: true, minify: !dev })
copyFileSync('web/styles.css', OUT + '/styles.css')
copyFileSync('web/site.htaccess', OUT + '/.htaccess') // response headers the page cannot set for itself (no framing, no indexing, caching)
// The script and the stylesheet are named by their content. A new release therefore has new file names, and no browser
// or CDN can go on serving the last release's files under them (it happened on 23 December 2026 with plain names).
const named = file => {
  const [stem, ext] = file.split('.'), name = `${stem}.${createHash('sha256').update(readFileSync(`${OUT}/${file}`)).digest('hex').slice(0, 16)}.${ext}`
  renameSync(`${OUT}/${file}`, `${OUT}/${name}`); return name
}
const script = named('app.js'), sheet = named('styles.css')
const page = readFileSync('web/index.html', 'utf8').replace('__CONNECT__', dev ? "'self'" : `'self' ${SUPABASE}`)
if (!page.includes('src="app.js"') || !page.includes('href="styles.css"')) { console.error('web/index.html no longer names app.js and styles.css as the build expects.'); process.exit(1) }
writeFileSync(OUT + '/index.html', page.replace('src="app.js"', `src="${script}"`).replace('href="styles.css"', `href="${sheet}"`))
console.log('built', OUT, dev ? '(dev)' : '', script, sheet)
