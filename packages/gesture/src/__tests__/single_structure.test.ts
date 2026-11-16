/**
 * The single-structure gate (ARCHITECTURE.md G-11.1, decision D-G37): there is
 * one gesture structure in the repository. A source file outside
 * `packages/gesture/src` that follows a pointer after `pointerdown` (capture,
 * an up, cancel or lost-capture handler) is a second, private gesture path;
 * a removed symbol anywhere in source or docs is a bridge. Only the lab
 * recorder, which observes and recognizes nothing, is allowed to listen.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../../../..')

/** Following a pointer after its press. */
const FOLLOWING = [
    /\bsetPointerCapture\b/,
    /\breleasePointerCapture\b/,
    /\bonPointerUp\b/,
    /\bonPointerCancel\b/,
    /\bonLostPointerCapture\b/,
    /['"`]pointerup['"`]/,
    /['"`]pointercancel['"`]/,
    /['"`]lostpointercapture['"`]/,
]

/** Removed by the hard migration (G-11.1): no bridge may keep them alive. */
const REMOVED = [
    /\bcreatePointerGesture\b/,
    /\bcreatePointerSession\b/,
    /\busePointerDrag\b/,
    /\bTOUCH_SLOP\b/,
]

const ALLOWED_LISTENERS = ['packages/web/src/components/ios/lab_instruments/']
const SKIPPED_DIRS = new Set([
    'node_modules',
    'dist',
    '.next',
    '.source',
    '.turbo',
    'coverage',
    '__tests__',
])

function walk(dir: string, out: string[]): string[] {
    for (const name of readdirSync(dir)) {
        if (SKIPPED_DIRS.has(name)) continue
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path, out)
        else out.push(path)
    }
    return out
}

const isTest = (path: string) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(path)
const isSource = (path: string) =>
    /\.(ts|tsx|js|jsx|mjs)$/.test(path) && !isTest(path)
const isDoc = (path: string) => /\.(md|mdx)$/.test(path)

/** The offending lines of `text` for `patterns`. */
export function offences(text: string, patterns: readonly RegExp[]): string[] {
    return text
        .split('\n')
        .filter((line) => patterns.some((pattern) => pattern.test(line)))
        .map((line) => line.trim())
}

function scan(): { following: string[]; removed: string[] } {
    const following: string[] = []
    const removed: string[] = []
    const packages = join(REPO, 'packages')
    for (const pkg of readdirSync(packages)) {
        const root = join(packages, pkg)
        if (!statSync(root).isDirectory()) continue
        for (const file of walk(root, [])) {
            const path = relative(REPO, file)
            if (path.startsWith('packages/gesture/ARCHITECTURE.md')) continue
            if (/CHANGELOG\.md$/.test(path)) continue
            const source = isSource(file)
            if (!source && !isDoc(file)) continue
            const text = readFileSync(file, 'utf8')
            for (const line of offences(text, REMOVED))
                removed.push(`${path}: ${line}`)
            if (!source || path.startsWith('packages/gesture/src/')) continue
            if (ALLOWED_LISTENERS.some((allowed) => path.startsWith(allowed)))
                continue
            for (const line of offences(text, FOLLOWING))
                following.push(`${path}: ${line}`)
        }
    }
    return { following, removed }
}

describe('one gesture structure (G-11.1)', () => {
    const result = scan()

    it('no source outside the gesture package follows a pointer after its press', () => {
        expect(result.following).toEqual([])
    })

    it('no removed gesture symbol survives in source or docs', () => {
        expect(result.removed).toEqual([])
    })

    it('mutation: a bed that re-adds onPointerUp is caught', () => {
        const bed = '<div onPointerDown={down} onPointerUp={up} />'
        expect(offences(bed, FOLLOWING)).toHaveLength(1)
        expect(
            offences("el.addEventListener('pointercancel', end)", FOLLOWING)
        ).toHaveLength(1)
        expect(
            offences(
                '<div onPointerDown={play} onPointerMove={hover} />',
                FOLLOWING
            )
        ).toEqual([])
    })
})
