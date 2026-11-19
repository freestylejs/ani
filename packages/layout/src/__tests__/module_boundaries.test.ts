// ARCHITECTURE §7.4: "The pure modules and `physics` import nothing from the
// DOM or the clock." Each pure module of the §7.4 table may import only other
// pure modules, `./types` (types only), and the clock-free names of
// @freestylejs/ani-core below; its code (comments excluded) names no DOM or
// clock global. The lists are explicit: a new import fails here until it is
// judged pure and added.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const PURE = [
    'geometry',
    'motion',
    'plan',
    'solve',
    'measure',
    'drive_outcome',
    'held_size',
    'drawn_velocity',
] as const

/**
 * `./env`: the build-time development flag (`DEV`), a constant that reads no
 * DOM and no clock; a pure module may import it (3.C: layout folds its own
 * development text, so it cannot take the flag from its peer core).
 */
const FLAG_MODULES = ['env'] as const

/** Clock-free @freestylejs/ani-core names (physics, timing curves, errors). */
const CORE_ALLOWED = new Set([
    'physics',
    'Spring',
    'timing',
    'TimingFunction',
    'BezierTimingFunction',
    'LinearTimingFunction',
    'SpringTimingFunction',
    'ReducedMotionPolicy',
    'createAniError',
    'DEV',
])

const DOM_OR_CLOCK =
    /\b(document|window|navigator|globalThis|requestAnimationFrame|cancelAnimationFrame|performance|queueMicrotask|setTimeout|setInterval|getComputedStyle|MutationObserver|ResizeObserver|IntersectionObserver|HTMLElement|Element|Node|defaultClock|createClock)\b/

interface Import {
    readonly from: string
    readonly names: readonly string[]
    readonly typeOnly: boolean
}

function importsOf(source: string): Import[] {
    const found: Import[] = []
    const pattern = /import\s+(type\s+)?\{([^}]*)\}\s+from\s+'([^']+)'/g
    for (const match of source.matchAll(pattern)) {
        const names = match[2]!
            .split(',')
            .map((name) => name.trim())
            .filter(Boolean)
        found.push({
            from: match[3]!,
            typeOnly: match[1] !== undefined,
            names: names.map((name) => name.replace(/^type\s+/, '')),
        })
    }
    if (/import\s+(?!type\s*\{|\{)[^'"]*from\s+'/.test(source)) {
        found.push({
            from: '<default or namespace import>',
            names: [],
            typeOnly: false,
        })
    }
    return found
}

function withoutComments(source: string): string {
    return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
}

/** The §7.4 violations of one module's source, as readable lines. */
export function boundaryViolations(source: string): string[] {
    const violations: string[] = []
    for (const entry of importsOf(source)) {
        if (entry.from.startsWith('./')) {
            const target = entry.from.slice(2)
            if (target === 'types') {
                if (!entry.typeOnly)
                    violations.push(`value import from ./types`)
            } else if (
                !(PURE as readonly string[]).includes(target) &&
                !(FLAG_MODULES as readonly string[]).includes(target)
            ) {
                violations.push(`imports ${entry.from}, not a pure module`)
            }
        } else if (
            entry.from === '@freestylejs/ani-core' ||
            entry.from === '@freestylejs/ani-core/adapter'
        ) {
            for (const name of entry.names) {
                if (!CORE_ALLOWED.has(name))
                    violations.push(
                        `imports ${name} from @freestylejs/ani-core`
                    )
            }
        } else {
            violations.push(`imports ${entry.from}`)
        }
    }
    const code = withoutComments(source)
    const global = DOM_OR_CLOCK.exec(code)
    if (global) violations.push(`names ${global[1]}`)
    return violations
}

describe('§7.4 module boundaries', () => {
    for (const name of PURE) {
        it(`${name}.ts imports nothing from the DOM or the clock`, () => {
            const source = readFileSync(
                new URL(`../${name}.ts`, import.meta.url),
                'utf8'
            )
            expect(boundaryViolations(source)).toEqual([])
        })
    }

    it('the check fails on a clock import, a DOM global and a shell import (negative control)', () => {
        expect(
            boundaryViolations(
                "import { defaultClock } from '@freestylejs/ani-core'\n"
            )
        ).toContain('imports defaultClock from @freestylejs/ani-core')
        expect(
            boundaryViolations('export const w = () => window.innerWidth\n')
        ).toEqual(['names window'])
        expect(boundaryViolations("import { put } from './dom'\n")).toEqual([
            'imports ./dom, not a pure module',
        ])
        expect(
            boundaryViolations("import { createTrack } from './types'\n")
        ).toEqual(['value import from ./types'])
    })
})
