// ARCHITECTURE §7.4: "The pure modules and `physics` import nothing from the
// DOM or the clock." Each pure module of the §7.4 table may import only other
// pure modules, `./types` (types only), and the clock-free names of
// @freestylejs/ani-core below; its code (comments excluded) names no DOM or
// clock global. The lists are explicit: a new import fails here until it is
// judged pure and added.
import { readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const PURE = [
    'geometry',
    'motion',
    'plan',
    'solve',
    'settle',
    'measure',
    'drive_outcome',
    'held_size',
    'drawn_velocity',
    'scope/constants',
    'scope/options',
    'scope/track_math',
    'scope/report',
    'scope/flush/read/planned',
] as const

const TYPES_ONLY = ['scope/model', 'scope/flush/pass'] as const
let moduleUnderTest = ''

/**
 * `./env`: the build-time development flag (`DEV`), a constant that reads no
 * DOM and no clock; a pure module may import it (3.C: layout folds its own
 * development text, so it cannot take the flag from its peer core).
 */
const FLAG_MODULES = ['env'] as const

/** Clock-free @freestylejs/ani-core names (physics, its shared springs and settle defaults, the text of a number, timing curves, errors). */
const CORE_ALLOWED = new Set([
    'physics',
    'Spring',
    'sharedSpring',
    'dampingGap',
    'decimal',
    'MAX_SETTLE',
    'SETTLE_POSITION',
    'SETTLE_SPEED',
    'timing',
    'TimingFunction',
    'BezierTimingFunction',
    'LinearTimingFunction',
    'SpringTimingFunction',
    'ReducedMotion',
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

function relativeTarget(from: string, specifier: string): string {
    const base = from.includes('/') ? posix.dirname(from) : ''
    return posix.normalize(posix.join(base, specifier)).replace(/^\.\//, '')
}

function typeOnlyViolations(source: string): string[] {
    const file = ts.createSourceFile(
        'types.ts',
        source,
        ts.ScriptTarget.ESNext,
        true,
        ts.ScriptKind.TS
    )
    const violations: string[] = []
    for (const statement of file.statements) {
        if (ts.isImportDeclaration(statement)) {
            if (!statement.importClause?.isTypeOnly)
                violations.push('value import in types-only module')
            continue
        }
        if (
            ts.isInterfaceDeclaration(statement) ||
            ts.isTypeAliasDeclaration(statement)
        )
            continue
        if (ts.isExportDeclaration(statement) && statement.isTypeOnly) continue
        violations.push('contains runtime statement')
    }
    return violations
}

function scopedViolations(module: string, source: string): string[] {
    const previous = moduleUnderTest
    moduleUnderTest = module
    try {
        return boundaryViolations(source)
    } finally {
        moduleUnderTest = previous
    }
}

/** The §7.4 violations of one module's source, as readable lines. */
export function boundaryViolations(source: string): string[] {
    const violations: string[] = []
    for (const entry of importsOf(source)) {
        if (entry.from.startsWith('.')) {
            const target = relativeTarget(moduleUnderTest, entry.from)
            if (target === 'types') {
                if (!entry.typeOnly)
                    violations.push(`value import from ./types`)
            } else if ((TYPES_ONLY as readonly string[]).includes(target)) {
                if (!entry.typeOnly)
                    violations.push(`value import from ${entry.from}`)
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

function readScopeSources(): Map<string, string> {
    const found = new Map<string, string>()
    const walk = (dir: URL, prefix: string): void => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory()) {
                walk(new URL(`${entry.name}/`, dir), `${prefix}/${entry.name}`)
            } else if (entry.isFile() && entry.name.endsWith('.ts')) {
                found.set(
                    `${prefix}/${entry.name.slice(0, -3)}`,
                    readFileSync(new URL(entry.name, dir), 'utf8')
                )
            }
        }
    }
    walk(new URL('../scope/', import.meta.url), 'scope')
    return found
}

function scopeImportCycle(
    sources: ReadonlyMap<string, string>
): string[] | null {
    const graph = new Map<string, string[]>()
    for (const [name, source] of sources) {
        const targets = importsOf(source)
            .filter((entry) => entry.from.startsWith('.'))
            .map((entry) => relativeTarget(name, entry.from))
            .filter((target) => sources.has(target))
        graph.set(name, [...new Set(targets)])
    }
    const visiting = new Set<string>()
    const visited = new Set<string>()
    const stack: string[] = []
    const visit = (name: string): string[] | null => {
        if (visiting.has(name)) {
            const at = stack.indexOf(name)
            return [...stack.slice(at), name]
        }
        if (visited.has(name)) return null
        visiting.add(name)
        stack.push(name)
        for (const target of graph.get(name) ?? []) {
            const cycle = visit(target)
            if (cycle) return cycle
        }
        stack.pop()
        visiting.delete(name)
        visited.add(name)
        return null
    }
    for (const name of graph.keys()) {
        const cycle = visit(name)
        if (cycle) return cycle
    }
    return null
}

describe('§7.4 module boundaries', () => {
    for (const name of PURE) {
        it(`${name}.ts imports nothing from the DOM or the clock`, () => {
            moduleUnderTest = name
            const source = readFileSync(
                new URL(`../${name}.ts`, import.meta.url),
                'utf8'
            )
            expect(boundaryViolations(source)).toEqual([])
            moduleUnderTest = ''
        })
    }

    for (const name of TYPES_ONLY) {
        it(`${name}.ts contains types only`, () => {
            const source = readFileSync(
                new URL(`../${name}.ts`, import.meta.url),
                'utf8'
            )
            expect(typeOnlyViolations(source)).toEqual([])
        })
    }

    it('resolves parent-directory imports before judging purity (negative control)', () => {
        expect(
            scopedViolations('scope/example', "import { put } from '../dom'\n")
        ).toEqual(['imports ../dom, not a pure module'])
        expect(
            scopedViolations(
                'scope/example',
                "import { compose } from '../geometry'\n"
            )
        ).toEqual([])
    })

    it('allows DOM type names only in a verified types-only module (negative control)', () => {
        expect(
            typeOnlyViolations(
                'interface Model { readonly element: HTMLElement }\nexport type { Model }\n'
            )
        ).toEqual([])
        expect(
            typeOnlyViolations(
                'interface Model { readonly element: HTMLElement }\nexport const runtime = 1\n'
            )
        ).toEqual(['contains runtime statement'])
    })

    it('the scope import-cycle check detects a synthetic cycle (negative control)', () => {
        expect(
            scopeImportCycle(
                new Map([
                    ['scope/a', "import { b } from './b'\nexport const a = b"],
                    ['scope/b', "import { a } from './a'\nexport const b = a"],
                ])
            )
        ).toEqual(['scope/a', 'scope/b', 'scope/a'])
        expect(scopeImportCycle(readScopeSources())).toBeNull()
    })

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
