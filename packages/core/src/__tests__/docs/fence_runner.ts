// Runs a published docs fence as published (P8 phase E, E-01): the recipe suites take the exact body
// of a fence from its page, transpile it and execute it against the public entries, so the page
// cannot drift from what the tests exercise. There is no second handwritten copy.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { type ExtractedFence, extractFences } from './extractor'

/** The fences of a page whose info string carries `title="<title>"`; the one with that title. */
export function loadFence(
    repoRoot: string,
    page: string,
    title: string
): ExtractedFence {
    const fences = extractFences(
        repoRoot,
        page,
        readFileSync(join(repoRoot, page), 'utf8')
    )
    const found = fences.filter((fence) => fence.title === title)
    if (found.length !== 1) {
        throw new Error(
            `${page}: expected one fence titled "${title}", found ${found.length}`
        )
    }
    return found[0] as ExtractedFence
}

/** The one fence of a page flagged `smoke`: a framework example a smoke suite mounts as published. */
export function loadSmokeFence(repoRoot: string, page: string): ExtractedFence {
    const found = extractFences(
        repoRoot,
        page,
        readFileSync(join(repoRoot, page), 'utf8')
    ).filter((fence) => fence.execution === 'smoke')
    if (found.length !== 1)
        throw new Error(
            `${page}: expected one smoke fence, found ${found.length}`
        )
    return found[0] as ExtractedFence
}

/** The one other example of a page with `contains` in it: a suite asserts what the generic one only plays. */
export function loadUsageFence(
    repoRoot: string,
    page: string,
    contains: string
): ExtractedFence {
    const found = extractFences(
        repoRoot,
        page,
        readFileSync(join(repoRoot, page), 'utf8')
    ).filter(
        (fence) => fence.execution === null && fence.source.includes(contains)
    )
    if (found.length !== 1)
        throw new Error(
            `${page}: expected one example with "${contains}", found ${found.length}`
        )
    return found[0] as ExtractedFence
}

export type Modules = Record<string, unknown>

/**
 * Executes the fence as a CommonJS module: `require` serves only the modules the caller lists (the
 * public entries, a framework), so a fence that reaches for anything else fails. `epilogue` is
 * appended to the published body to expose bindings to the test; it never replaces any of it.
 */
export function runFence(
    fence: ExtractedFence,
    modules: Modules,
    epilogue = ''
): Record<string, any> {
    const output = ts.transpileModule(`${fence.rawCode}\n${epilogue}`, {
        fileName: fence.lang === 'tsx' ? 'fence.tsx' : 'fence.ts',
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
            strict: true,
        },
    }).outputText
    const exports: Record<string, any> = {}
    const module = { exports }
    const require = (specifier: string): unknown => {
        if (!(specifier in modules)) {
            throw new Error(
                `${fence.filePath}:${fence.codeLine}: the fence imports "${specifier}", which is not a public entry the suite provides`
            )
        }
        return modules[specifier]
    }
    new Function('exports', 'require', 'module', output)(
        exports,
        require,
        module
    )
    return exports
}

/** A fake frame source for the default clock: `frame(ms)` runs the pending requests one frame later. */
export interface FrameLoop {
    frame(ms?: number): void
    frames(count: number, ms?: number): void
    /** Milliseconds of the loop's time. */
    readonly now: number
    restore(): void
}

export function installFrameLoop(
    window: Window & typeof globalThis,
    start = 1000
): FrameLoop {
    let time = start
    const pending = new Map<number, (timestamp: number) => void>()
    let next = 1
    const raf = window.requestAnimationFrame
    const caf = window.cancelAnimationFrame
    const nowOf = window.performance.now
    window.requestAnimationFrame = (callback) => {
        const id = next++
        pending.set(id, callback)
        return id
    }
    window.cancelAnimationFrame = (id) => {
        pending.delete(id)
    }
    window.performance.now = () => time
    const frame = (ms = 16): void => {
        time += ms
        const callbacks = [...pending.values()]
        pending.clear()
        for (const callback of callbacks) callback(time)
    }
    return {
        frame,
        frames(count, ms = 16) {
            for (let i = 0; i < count; i++) frame(ms)
        },
        get now() {
            return time
        },
        restore() {
            window.requestAnimationFrame = raf
            window.cancelAnimationFrame = caf
            window.performance.now = nowOf
        },
    }
}
