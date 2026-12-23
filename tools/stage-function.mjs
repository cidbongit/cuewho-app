// Lays out edge function `api` for deployment: .deploy/api/index.ts plus .deploy/api/_shared/**, copied from supabase/functions.
// The only change is the entry file's import paths ('../_shared/' becomes './_shared/') so the function is self-contained.
// Prints each file's size and SHA-256 so what is deployed can be compared with what was built.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD']).toString().trim()
const dirty = execFileSync('git', ['status', '--porcelain', 'supabase/functions']).toString().trim() ? ' + uncommitted changes' : ''
rmSync('.deploy/api', { recursive: true, force: true }); mkdirSync('.deploy/api', { recursive: true })
cpSync('supabase/functions/_shared', '.deploy/api/_shared', { recursive: true })
const entry = readFileSync('supabase/functions/api/index.ts', 'utf8')
if (!entry.includes("'../_shared/")) throw new Error('entry file no longer imports from ../_shared')
writeFileSync('.deploy/api/index.ts', `// Deployed from cuewho-app ${commit}${dirty} by tools/stage-function.mjs.\n` + entry.replaceAll("'../_shared/", "'./_shared/"))
const walk = d => readdirSync(d).flatMap(n => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)])
const files = walk('.deploy/api').sort().map(p => { const b = readFileSync(p); return { name: relative('.deploy/api', p), bytes: b.length, sha256: createHash('sha256').update(b).digest('hex') } })
writeFileSync('.deploy/api.manifest.json', JSON.stringify({ commit: commit + dirty, files }, null, 1))
for (const f of files) console.log(f.sha256, String(f.bytes).padStart(6), f.name)
console.log(files.length, 'files,', files.reduce((n, f) => n + f.bytes, 0), 'bytes')
