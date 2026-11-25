// The A/B gate's negative control (3.B acceptance): a copy of this checkout's
// package sources in which the engine's own work is synthetically `factor`×
// slower. The core clock's frame tick and the layout scope's `capture()` and
// `flush()` each spin for (factor − 1) × their own duration, measured with
// performance.now() (fine-grained in the bench's cross-origin isolated page).
// The checkout itself is never edited; the copy goes under bench/perf/.trees/
// (gitignored), where esbuild still resolves the workspace's node_modules.
//
//   node bench/perf/inject.ts [--factor 1.3] [--out bench/perf/.trees/slow]
//   node bench/perf/inject.ts --factor 1 --out bench/perf/.trees/copy   (unchanged copy)
//   node bench/perf/ab.ts --base . --head bench/perf/.trees/slow --scenario reverse-100
import {
    cpSync,
    existsSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from './host.ts'

function edit(path: string, edits: readonly [string, string][]): void {
    let text = readFileSync(path, 'utf8')
    for (const [from, to] of edits) {
        if (text.split(from).length !== 2) {
            throw new Error(
                `inject: anchor not found exactly once in ${path}: ${from}`
            )
        }
        text = text.replace(from, to)
    }
    writeFileSync(path, text)
}

function slowHelper(factor: number): string {
    return `
/** Injected by bench/perf/inject.ts: the A/B gate's synthetic ${factor}× slowdown. */
function __aniSlow<T>(work: () => T): T {
    const started = performance.now()
    try {
        return work()
    } finally {
        const end = performance.now() + ${factor - 1} * (performance.now() - started)
        while (performance.now() < end) {
            // spin
        }
    }
}
`
}

export function injectSlowdown(out: string, factor: number): void {
    if (!(factor >= 1)) throw new Error('inject: --factor must be ≥ 1')
    if (existsSync(out)) rmSync(out, { recursive: true })
    // Every file esbuild reads while bundling comes along with the sources, so
    // a --factor 1 copy bundles byte for byte like a checkout of the same
    // commit: each package's tsconfig.json resolves its `~/*` path alias
    // (without it esbuild finds bench/perf/tsconfig.json, which maps `~/*` to
    // this checkout's core, and bundles a second, un-slowed core), and each
    // package.json carries `sideEffects`, without which unused modules stay in
    // the bundle.
    const BUILD_FILES = ['package.json', 'tsconfig.json']
    const copyFiles = (from: string, to: string): void => {
        for (const file of BUILD_FILES)
            if (existsSync(join(from, file)))
                cpSync(join(from, file), join(to, file))
    }
    copyFiles(REPO_ROOT, out)
    for (const name of readdirSync(join(REPO_ROOT, 'packages'))) {
        const pkg = join(REPO_ROOT, 'packages', name)
        if (!existsSync(join(pkg, 'src'))) continue
        cpSync(join(pkg, 'src'), join(out, 'packages', name, 'src'), {
            recursive: true,
        })
        copyFiles(pkg, join(out, 'packages', name))
    }
    // --factor 1: a plain copy, the stand-in for a merge-base checkout
    if (factor === 1) return
    const clock = join(out, 'packages/core/src/loop/clock.ts')
    edit(clock, [
        [
            '    private tick(generation: number, timestamp: number): void {\n',
            '    private tick(generation: number, timestamp: number): void {\n        __aniSlow(() => this.tickBody(generation, timestamp))\n    }\n\n    private tickBody(generation: number, timestamp: number): void {\n',
        ],
    ])
    writeFileSync(clock, readFileSync(clock, 'utf8') + slowHelper(factor))
    const scope = join(out, 'packages/layout/src/scope/layout_group.ts')
    edit(scope, [
        [
            '        capture: () => takeCapture(true),\n',
            '        capture: () => __aniSlow(() => takeCapture(true)),\n',
        ],
        [
            '\n        flush,\n\n        take: takeDrive,\n',
            '\n        flush: () => __aniSlow(flush),\n\n        take: takeDrive,\n',
        ],
    ])
    writeFileSync(scope, readFileSync(scope, 'utf8') + slowHelper(factor))
}

if (import.meta.main) {
    const argv = process.argv.slice(2)
    let factor = 1.3
    let out = join(REPO_ROOT, 'bench/perf/.trees/slow')
    for (let i = 0; i < argv.length; i += 2) {
        if (argv[i] === '--factor') factor = Number(argv[i + 1])
        else if (argv[i] === '--out') out = argv[i + 1] ?? out
        else throw new Error(`unknown option ${argv[i]}`)
    }
    injectSlowdown(out, factor)
    process.stdout.write(
        `wrote ${out} (${factor === 1 ? 'unchanged copy' : `${factor}× capture, flush and frame tick`})\n`
    )
}
