/**
 * The single-structure gate (ARCHITECTURE.md G-11.1, decision D-G37): there is
 * one gesture structure in the repository. A source file outside
 * `packages/gesture/src` that follows a pointer after `pointerdown` (capture,
 * an up, cancel or lost-capture handler) is a second, private gesture path;
 * a removed symbol anywhere in source or docs is a bridge. Only the lab
 * recorder, which observes and recognizes nothing, is allowed to listen.
 *
 * Executable documentation is held to the same rule: a code fence of a `.md` or
 * `.mdx` page under `packages` (the docs content, the package READMEs, the API
 * notes) that follows a pointer is a second, private gesture path that a reader
 * will copy (N-006: the `follow` page once taught one). Prose that names an event
 * in backticks is not executable and is not scanned.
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
    // the v1 revision (G-11.1): begin-relative values replace the `start*` fields,
    // seconds replace `bounceMs`
    /\bstartTranslation\b/,
    /\bstartScale\b/,
    /\bstartRotation\b/,
    /\bbounceMs\b/,
]

/**
 * Public gesture names the v1 revision removed (G-1.4, G-11.1). They are checked
 * as imports from the package entry, not as words: core's own `Clock` and the
 * gesture package's private velocity-estimator terms stay legal.
 */
const REMOVED_EXPORTS = new Set([
    'Clock',
    'createVelocityEstimator',
    'VelocityEstimator',
    'VELOCITY_WINDOW_MS',
    'VELOCITY_MIN_SPAN_MS',
    'VELOCITY_FALLBACK_MS',
    'VELOCITY_MAX_SAMPLES',
])

/**
 * The gesture package's own test internals (G-1.6, Done #2): no file outside
 * the gesture package imports them, as a module specifier. Shared recorded
 * evidence lives in `packages/gesture/test-data/`, which is not shipped.
 */
const FORBIDDEN_SPECIFIER =
    /(?:from|import)\s*\(?\s*['"][^'"]*gesture\/src\/__tests__\//

/** The lines of `text` that import a gesture test internal. */
export function forbiddenImports(text: string): string[] {
    return text
        .split('\n')
        .filter((line) => FORBIDDEN_SPECIFIER.test(line))
        .map((line) => line.trim())
}

/** The removed names `text` imports from `@freestylejs/ani-gesture`. */
export function removedImports(text: string): string[] {
    const found: string[] = []
    for (const m of text.matchAll(
        /(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]@freestylejs\/ani-gesture['"]/g
    ))
        for (const part of m[1]!.split(',')) {
            const name = part
                .trim()
                .replace(/^type\s+/, '')
                .split(/\s+as\s+/)[0]!
            if (REMOVED_EXPORTS.has(name)) found.push(name)
        }
    return found
}

const ALLOWED_LISTENERS = ['packages/web/src/components/ios/lab_instruments/']

/**
 * Documentation that names the following events on purpose, each with its reason.
 * Nothing else is exempt: a new page that shows raw pointer handling in a code
 * fence must be listed here with a justification, or use a recognizer.
 */
const DOC_EXCLUSIONS: Readonly<Record<string, string>> = {
    'packages/gesture/ARCHITECTURE.md':
        'the specification: it defines the rules by naming the events, and its fences are type declarations',
}

/** Release history names removed APIs and old patterns by design. */
const isChangelog = (path: string) => /CHANGELOG\.md$/.test(path)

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

/** The lines inside fenced code blocks (``` or ~~~, any length of three or more). */
export function fencedCode(text: string): string {
    const out: string[] = []
    let fence: string | null = null
    for (const line of text.split('\n')) {
        const marker = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
        if (fence === null) {
            if (marker) fence = marker
        } else if (
            marker &&
            marker[0] === fence[0] &&
            marker.length >= fence.length
        ) {
            fence = null
        } else out.push(line)
    }
    return out.join('\n')
}

/** What the gate finds in `files` (repo-relative path to text). */
export function scanFiles(files: ReadonlyMap<string, string>): {
    following: string[]
    removed: string[]
} {
    const following: string[] = []
    const removed: string[] = []
    for (const [path, text] of files) {
        if (path in DOC_EXCLUSIONS || isChangelog(path)) continue
        const doc = isDoc(path)
        if (!doc && !isSource(path)) continue
        for (const line of offences(text, REMOVED))
            removed.push(`${path}: ${line}`)
        for (const name of removedImports(text))
            removed.push(`${path}: imports the removed ${name}`)
        if (doc) {
            for (const line of offences(fencedCode(text), FOLLOWING))
                following.push(`${path}: ${line}`)
            continue
        }
        if (path.startsWith('packages/gesture/src/')) continue
        if (ALLOWED_LISTENERS.some((allowed) => path.startsWith(allowed)))
            continue
        for (const line of offences(text, FOLLOWING))
            following.push(`${path}: ${line}`)
    }
    return { following, removed }
}

/** Every file of every package the gate looks at. */
function repository(): Map<string, string> {
    const files = new Map<string, string>()
    const packages = join(REPO, 'packages')
    for (const pkg of readdirSync(packages)) {
        const root = join(packages, pkg)
        if (!statSync(root).isDirectory()) continue
        for (const file of walk(root, [])) {
            if (!isSource(file) && !isDoc(file)) continue
            files.set(relative(REPO, file), readFileSync(file, 'utf8'))
        }
    }
    return files
}

describe('one gesture structure (G-11.1)', () => {
    const files = repository()
    const result = scanFiles(files)

    it('no source outside the gesture package, and no documentation code fence, follows a pointer after its press', () => {
        expect(result.following).toEqual([])
    })

    it('no removed gesture symbol survives in source or docs', () => {
        expect(result.removed).toEqual([])
    })

    it('scans what it says it scans: the docs content, the package READMEs and the follow page', () => {
        const docs = [...files.keys()].filter(
            (p) => isDoc(p) && !isChangelog(p)
        )
        expect(
            docs.some((p) => p.startsWith('packages/web/content/docs/'))
        ).toBe(true)
        expect(docs).toContain('packages/gesture/README.md')
        expect(docs).toContain('packages/web/content/docs/core-api/follow.mdx')
        // every exclusion names a file that exists, with a reason
        for (const [path, reason] of Object.entries(DOC_EXCLUSIONS)) {
            expect(files.has(path), path).toBe(true)
            expect(reason.length).toBeGreaterThan(20)
        }
    })

    it('mutation: a removed public name is caught as an import from the entry; core Clock and private estimator terms are not', () => {
        expect(
            removedImports(
                "import { Pan, type Clock } from '@freestylejs/ani-gesture'"
            )
        ).toEqual(['Clock'])
        expect(
            removedImports(
                "export { createVelocityEstimator } from '@freestylejs/ani-gesture'"
            )
        ).toEqual(['createVelocityEstimator'])
        expect(
            removedImports("import type { Clock } from '@freestylejs/ani-core'")
        ).toEqual([])
        expect(
            removedImports(
                "import { Pan, Tap } from '@freestylejs/ani-gesture'"
            )
        ).toEqual([])
        expect(
            offences('const e = createVelocityEstimator()', REMOVED)
        ).toEqual([])
        expect(offences('e.startTranslation.x', REMOVED)).toHaveLength(1)
    })

    it('no file outside the gesture package, tests and browser rows included, imports a gesture test internal (Done #2)', () => {
        const SKIP = new Set([
            'node_modules',
            'dist',
            '.next',
            '.source',
            '.turbo',
            'coverage',
        ])
        const offenders: string[] = []
        const visit = (dir: string): void => {
            for (const name of readdirSync(dir)) {
                if (SKIP.has(name)) continue
                const path = join(dir, name)
                if (statSync(path).isDirectory()) visit(path)
                else if (/\.(ts|tsx|js|jsx|mjs|mts|cts)$/.test(name)) {
                    const rel = relative(REPO, path)
                    if (rel.startsWith('packages/gesture/')) continue
                    for (const line of forbiddenImports(
                        readFileSync(path, 'utf8')
                    ))
                        offenders.push(`${rel}: ${line}`)
                }
            }
        }
        visit(join(REPO, 'packages'))
        visit(join(REPO, 'tests'))
        expect(offenders).toEqual([])
    })

    it('mutation: an import of a gesture test internal from another package is caught; the shared test data is not', () => {
        expect(
            forbiddenImports(
                "import { TRACES } from '../../../packages/gesture/src/__tests__/traces'"
            )
        ).toHaveLength(1)
        expect(
            forbiddenImports(
                "} from '../../../../../gesture/src/__tests__/harness'"
            )
        ).toHaveLength(1)
        expect(
            forbiddenImports(
                "const m = await import('../gesture/src/__tests__/pointer')"
            )
        ).toHaveLength(1)
        expect(
            forbiddenImports(
                "import { TRACES } from '../../../packages/gesture/test-data/traces'"
            )
        ).toEqual([])
        // a comment that names the path is provenance, not an import
        expect(
            forbiddenImports('// see packages/gesture/src/__tests__/traces.ts')
        ).toEqual([])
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

/** The `follow` page's drag example as published before N-006: private drag state and its own velocity. */
const OLD_FOLLOW_EXAMPLE = [
    '---',
    'title: follow',
    '---',
    '',
    'Drag and release: follow the pointer with `jump`, then fling with the release velocity.',
    '',
    '```typescript',
    'let dragging = false;',
    'let pointerVelocity = 0; // px per second',
    '',
    'element.addEventListener("pointerdown", (event) => {',
    '  dragging = true;',
    '});',
    '',
    'element.addEventListener("pointermove", (event) => {',
    '  if (!dragging) return;',
    '  const dt = (event.timeStamp - lastTime) / 1000;',
    '  if (dt > 0) pointerVelocity = (event.clientX - lastX) / dt;',
    '});',
    '',
    'element.addEventListener("pointerup", () => {',
    '  dragging = false;',
    '  void card.set({ x: 0 }, { velocity: { x: pointerVelocity } });',
    '});',
    '```',
].join('\n')

describe('executable documentation is gated like source (N-006)', () => {
    const PAGE = 'packages/web/content/docs/core-api/follow.mdx'
    const scanOne = (path: string, text: string) =>
        scanFiles(new Map([[path, text]]))

    it('named mutation: the old follow example, a private drag with its own velocity, fails the gate', () => {
        const result = scanOne(PAGE, OLD_FOLLOW_EXAMPLE)
        expect(result.following).toEqual([
            `${PAGE}: element.addEventListener("pointerup", () => {`,
        ])
    })

    it('the page as published now passes, and teaches the recognizer', () => {
        const text = readFileSync(join(REPO, PAGE), 'utf8')
        expect(scanOne(PAGE, text)).toEqual({ following: [], removed: [] })
        expect(text).toContain('@freestylejs/ani-gesture')
        expect(text).toContain('event.velocity')
        expect(text).not.toMatch(/addEventListener\(["'`]pointer/)
    })

    it('a README or an API note with a private drag in a code fence fails; the same words in prose do not', () => {
        const fenced = [
            'Drag it:',
            '```ts',
            'el.setPointerCapture(event.pointerId)',
            '```',
        ].join('\n')
        for (const path of [
            'packages/react/README.md',
            'packages/gesture/README.md',
            'packages/react/src/API.md',
        ])
            expect(scanOne(path, fenced).following, path).toHaveLength(1)
        const prose =
            'Map `pointercancel` and `lostpointercapture` to `cancel()`; never call setPointerCapture yourself.'
        expect(scanOne('packages/react/README.md', prose).following).toEqual([])
    })

    it('tilde fences and longer fences are fences; an unclosed fence runs to the end', () => {
        for (const text of [
            ['~~~', "x.addEventListener('pointerup', f)", '~~~'].join('\n'),
            [
                '````mdx',
                '```',
                "x.addEventListener('pointerup', f)",
                '````',
            ].join('\n'),
            ['```', "x.addEventListener('pointerup', f)"].join('\n'),
        ])
            expect(
                scanOne('packages/web/content/docs/x.mdx', text).following
            ).toHaveLength(1)
        // the prose after a closed fence is prose again
        const after = ['```', 'ok()', '```', "the 'pointerup' event"].join('\n')
        expect(
            scanOne('packages/web/content/docs/x.mdx', after).following
        ).toEqual([])
    })

    it('only the listed exclusions and the changelogs are exempt, and each exclusion is exact', () => {
        const drag = [
            '```ts',
            "el.addEventListener('pointerup', f)",
            '```',
        ].join('\n')
        expect(
            scanOne('packages/gesture/ARCHITECTURE.md', drag).following
        ).toEqual([])
        expect(
            scanOne('packages/gesture/CHANGELOG.md', drag).following
        ).toEqual([])
        expect(
            scanOne('packages/layout/ARCHITECTURE.md', drag).following
        ).toHaveLength(1)
        expect(
            scanOne('packages/web/content/docs/guides/layout.mdx', drag)
                .following
        ).toHaveLength(1)
    })

    it('removed symbols stay banned in docs, prose included', () => {
        const result = scanOne(
            'packages/web/content/docs/x.mdx',
            'Use usePointerDrag for it.'
        )
        expect(result.removed).toHaveLength(1)
    })
})
