// 3.D mutants: each breaks one packed package (a repacked temp copy of its
// tarball; no repository file is touched) and shows the gate's failure lines.
//   node p3d_mutants.mts <worktree> <log>
import { createHash } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { join } from 'node:path'
const [wt, log] = process.argv.slice(2) as [string, string]
const lib = await import(`${wt}/tests/release/artifacts/lib.ts`)
const gate = await import(`${wt}/tests/release/artifacts/gate.ts`)
const { PACKAGES, packAll, makeConsumer, mutateTarball, tempDir } = lib
const sha = (f: string) => createHash('sha1').update(readFileSync(f)).digest('hex').slice(0, 12)
const tarballs = packAll(tempDir('packs'))
const core = PACKAGES.find((p: any) => p.dir === 'core'), layout = PACKAGES.find((p: any) => p.dir === 'layout'), react = PACKAGES.find((p: any) => p.dir === 'react')
const edit = (path: string, change: (m: any) => void) => { const m = JSON.parse(readFileSync(path, 'utf8')); change(m); writeFileSync(path, JSON.stringify(m, null, 2)) }
writeFileSync(log, '')
const out = (row: object) => appendFileSync(log, `${JSON.stringify(row)}\n`)
const orig = Object.fromEntries(Object.entries(tarballs).map(([k, v]) => [k, sha(v as string)]))

let broken = mutateTarball(tarballs.layout, (d: string) => edit(join(d, 'package.json'), (m) => { m.exports['.'].import.default = './dist/missing.js' }))
let small = makeConsumer({ core: tarballs.core, layout: broken }, [core, layout])
out({ mutant: 'M1 layout exports["."].import.default -> ./dist/missing.js', killed_by: { tarball_check: gate.checkTarballs({ ...tarballs, layout: broken }, [layout]), import: gate.checkExports(small, process.execPath, false, [core, layout]).slice(0, 2), publint: gate.lint(layout, broken).filter((l: string) => l.startsWith('publint')).map((l: string) => l.slice(0, 160)) } })
broken = mutateTarball(tarballs.layout, (d: string) => rmSync(join(d, 'dist/dev'), { recursive: true }))
small = makeConsumer({ core: tarballs.core, layout: broken }, [core, layout])
out({ mutant: 'M2 layout tarball without dist/dev', killed_by: { tarball_check: gate.checkTarballs({ ...tarballs, layout: broken }, [layout]).slice(0, 3), development_import: gate.checkExports(small, process.execPath, true, [core, layout]).slice(0, 2) } })
broken = mutateTarball(tarballs.react, (d: string) => { for (const f of ['dist/layout.js', 'dist/layout.cjs']) { const p = join(d, f); writeFileSync(p, readFileSync(p, 'utf8').replace(/^\s*'use client';?\s*/, '')) } })
small = makeConsumer({ core: tarballs.core, layout: tarballs.layout, react: broken }, [core, layout, react])
out({ mutant: "M3 react dist/layout.js and layout.cjs without 'use client' (F-09)", killed_by: { use_client: gate.checkUseClient(small) } })
broken = mutateTarball(tarballs.react, (d: string) => { edit(join(d, 'package.json'), (m) => { m.dependencies['@freestylejs/ani-core'] = 'workspace:^' }); writeFileSync(join(d, 'leak.ts'), 'export {}\n') })
out({ mutant: 'M4 react manifest keeps workspace:^ and a src-like file leaks', killed_by: { tarball_check: gate.checkTarballs({ ...tarballs, react: broken }, [react]) } })
const after = Object.fromEntries(Object.entries(tarballs).map(([k, v]) => [k, sha(v as string)]))
out({ restored: JSON.stringify(orig) === JSON.stringify(after), note: 'mutants repack temp copies; the packed tarballs and the repository are unchanged', tarball_sha1: orig })
process.stdout.write(readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => l.slice(0, 200)).join('\n') + '\n')
