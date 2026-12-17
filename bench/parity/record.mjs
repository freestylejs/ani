// Records the golden digests of the byte-parity scenarios
// (packages/core/src/__tests__/parity) from the sources of another checkout:
//
//   git worktree add /tmp/ani-base c403e7a
//   node bench/parity/record.mjs /tmp/ani-base
//
// The scenarios are this checkout's; only the engine comes from <root>. The
// digests are written to `golden.json` next to `parity.test.ts`, which
// compares this checkout's engine with them. Development build, as vitest
// runs the sources. `--out <file>` writes the logs and digests elsewhere
// instead (to diff two engines line by line).
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { register } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

register(new URL('./loader.mjs', import.meta.url))

const args = process.argv.slice(2)
const outAt = args.indexOf('--out')
const out = outAt === -1 ? null : args.splice(outAt, 2)[1]
const root = args[0]
if (root === undefined) {
    console.error(
        'usage: node bench/parity/record.mjs <checkout> [--out <file>]'
    )
    process.exit(2)
}
const source = (path) =>
    pathToFileURL(resolve(root, 'packages/core/src', path)).href
const here = new URL(
    '../../packages/core/src/__tests__/parity/',
    import.meta.url
)

const core = await import(source('index.ts'))
const waapiFake = await import(source('ani/waapi/__tests__/waapi_fake.ts'))
const { resetDefaultClock } = await import(source('loop/clock.ts'))
const { vi } = await import('vitest')
const { runParity } = await import(new URL('scenarios.ts', here).href)

const logs = await runParity({
    ...core,
    __waapiFake: waapiFake,
    __vi: vi,
    resetDefaultClock,
})
const scenarios = {}
for (const [name, lines] of Object.entries(logs)) {
    scenarios[name] = {
        lines: lines.length,
        sha256: createHash('sha256').update(lines.join('\n')).digest('hex'),
    }
}
let engine = null
try {
    engine = execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
} catch {
    // not a git checkout: the digests carry no commit
}
if (out !== null) {
    writeFileSync(out, `${JSON.stringify({ scenarios, logs })}\n`)
} else {
    writeFileSync(
        new URL('golden.json', here),
        `${JSON.stringify({ engine, scenarios }, null, 4)}\n`
    )
}
for (const [name, digest] of Object.entries(scenarios))
    console.log(
        `${digest.sha256.slice(0, 12)} ${String(digest.lines).padStart(5)} ${name}`
    )
