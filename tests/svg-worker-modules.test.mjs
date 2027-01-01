import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { publishSvgWorkers } from '../vite.config.js'

test('JS-only static hosts can load both workers, imports, OCR and runtime without touching source modules', async t => {
  const root = await mkdtemp(join(tmpdir(), 'manga-svg-host-'))
  t.after(() => rm(root, {recursive:true,force:true}))
  const dir = join(root, 'svg-export')
  await cp('public/svg-export', dir, {recursive:true,filter: p => !p.endsWith('runtime')})
  const rt = join(dir,'runtime')
  const {mkdir} = await import('node:fs/promises')
  await mkdir(rt)
  const vendors = ['color-trace','ort','ort-wasm-simd-threaded','tesseract','svg-render']
  for (const name of vendors) await writeFile(join(rt,name+'.mjs'), 'export default "vendor.mjs"')
  const original = await readFile(join(dir,'manga-svg-worker.mjs'),'utf8')
  await publishSvgWorkers(root)
  assert.equal(await readFile(join(dir,'manga-svg-worker.mjs'),'utf8'), original)
  const entries = await readdir(dir)
  for (const name of ['manga-svg-worker.js','verify-render.js']) assert.ok(entries.includes(name))
  for (const name of entries.filter(s => s.endsWith('.js'))) {
    const body = await readFile(join(dir,name),'utf8')
    assert.doesNotMatch(body,/\.mjs\b/)
    for (const [,rel] of body.matchAll(/['"](\.\/[-\w/]+\.js)['"]/g)) await readFile(join(dir,rel))
  }
  assert.match(await readFile(join(dir,'local-background-repair.js'),'utf8'),/ort-wasm-simd-threaded\.js/)
  for (const name of vendors) assert.equal(await readFile(join(rt,name+'.js'),'utf8'), 'export default "vendor.mjs"')
  await assert.rejects(publishSvgWorkers(root), /Duplicate SVG worker module/)
})
