import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The coded development-warning channel (ARCHITECTURE §7.5, errors.mdx):
// every library warning goes through core's `devWarn`, and every code has
// exactly one entry on the error reference page.

const PACKAGES = fileURLToPath(new URL('../../../', import.meta.url))
const ERROR_SOURCE = join(PACKAGES, 'core/src/error/ani_error.ts')
/** The gesture package's own coded errors (it imports nothing from core). */
const GESTURE_ERROR_SOURCE = join(PACKAGES, 'gesture/src/types.ts')
const ERRORS_PAGE = join(PACKAGES, 'web/content/docs/errors.mdx')
/** The one module allowed to print: the channel itself. */
const CHANNEL = join(PACKAGES, 'core/src/dev.ts')
/**
 * The gesture package's own print site (gesture ARCHITECTURE G-8.1). Gesture
 * imports no other Ani package (G-1.2), so it cannot reach `devWarn`; its
 * development build prints through this one file, in core's format. Exactly
 * one console call, held by a test below.
 */
const GESTURE_PRINT_SITE = join(PACKAGES, 'gesture/src/diagnostics_console.ts')
const CONSOLE = /\bconsole\s*\.\s*(warn|error|log|info|debug|trace)\b/

function sources(directory: string): string[] {
    const found: string[] = []
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name)
        if (entry.isDirectory()) {
            if (entry.name === '__tests__' || entry.name === 'node_modules') {
                continue
            }
            found.push(...sources(path))
        } else if (/\.(ts|tsx|mts|cts)$/.test(entry.name)) {
            found.push(path)
        }
    }
    return found
}

function librarySources(): string[] {
    const files: string[] = []
    for (const entry of readdirSync(PACKAGES, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const src = join(PACKAGES, entry.name, 'src')
        try {
            files.push(...sources(src))
        } catch {
            // a package without `src`
        }
    }
    return files
}

/** The members of one string-literal union type alias in `source`. */
function unionMembers(source: string, name: string): string[] {
    const start = source.indexOf(`export type ${name} =`)
    if (start < 0) throw new Error(`${name} not found`)
    const body = source.slice(start).split(/\n\s*\n/)[0] ?? ''
    return [...body.matchAll(/'([A-Z0-9_]+)'/g)].map((m) => m[1]!)
}

function headings(page: string): string[] {
    return [...page.matchAll(/^## (ANI_[A-Z0-9_]+)\s*$/gm)].map((m) => m[1]!)
}

describe('development warning channel', () => {
    it('no package source prints to the console except core/src/dev.ts and the gesture print site', () => {
        const files = librarySources()
        // the scan covers every package under packages/ (the docs site included)
        expect(
            files.some((file) => file.includes(`${sep}web${sep}src${sep}`))
        ).toBe(true)
        expect(files.length).toBeGreaterThan(100)
        const offenders: string[] = []
        for (const file of files) {
            if (file === CHANNEL || file === GESTURE_PRINT_SITE) continue
            const lines = readFileSync(file, 'utf8').split('\n')
            lines.forEach((line, index) => {
                if (CONSOLE.test(line)) {
                    offenders.push(
                        `${relative(PACKAGES, file).split(sep).join('/')}:${index + 1}`
                    )
                }
            })
        }
        expect(offenders).toEqual([])
    })

    it('the gesture print site has exactly one console call, behind the development flag', () => {
        const text = readFileSync(GESTURE_PRINT_SITE, 'utf8')
        const calls = text.split('\n').filter((line) => CONSOLE.test(line))
        expect(calls).toHaveLength(1)
        expect(text).toMatch(/if \(!DEV \|\| message === null\) return/)
    })

    it('the scan detects a raw console call (negative control)', () => {
        expect(CONSOLE.test("    console.warn('[ani-layout] x')")).toBe(true)
        expect(CONSOLE.test('if (x) console . error(e)')).toBe(true)
        expect(CONSOLE.test('// the devWarn channel')).toBe(false)
    })

    it('every AniDevWarningCode has one errors.mdx heading, and every ANI_DEV heading is a code', () => {
        const source = readFileSync(ERROR_SOURCE, 'utf8')
        const codes = unionMembers(source, 'AniDevWarningCode')
        const page = headings(readFileSync(ERRORS_PAGE, 'utf8'))
        expect(codes.length).toBeGreaterThan(2)
        expect(codes.every((code) => code.startsWith('ANI_DEV_'))).toBe(true)
        expect(new Set(codes).size).toBe(codes.length)
        const devHeadings = page.filter((h) => h.startsWith('ANI_DEV_'))
        expect([...devHeadings].sort()).toEqual([...codes].sort())
        expect(new Set(devHeadings).size).toBe(devHeadings.length)
    })

    it('every AniErrorCode and GestureErrorCode has one errors.mdx heading, and every other ANI heading is a code', () => {
        const codes = [
            ...unionMembers(readFileSync(ERROR_SOURCE, 'utf8'), 'AniErrorCode'),
            ...unionMembers(
                readFileSync(GESTURE_ERROR_SOURCE, 'utf8'),
                'GestureErrorCode'
            ),
        ]
        const page = headings(readFileSync(ERRORS_PAGE, 'utf8')).filter(
            (h) => !h.startsWith('ANI_DEV_')
        )
        expect([...page].sort()).toEqual([...codes].sort())
    })
})
