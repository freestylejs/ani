/**
 * The import graph holds ARCHITECTURE.md G-1.3: imports point downward only, in
 * this order: kinematics (and the scroll model), the lease, the tracker, the
 * arena, the recognizers, the adapters. Calls that go upward cross an
 * interface the lower layer declares: the tracker declares `ArenaSink` and the
 * arena implements it; the arena declares `ArenaMember` and the recognizers
 * implement it.
 *
 * Every non-test `.ts` file of the package is classified here, explicitly: a
 * new root file or a new directory fails the test until it is given a layer.
 * Static imports, `import type`, re-exports, bare side-effect imports and
 * dynamic `import()` all count.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, posix, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The layers, bottom to top. `base` is the shared leaves anyone may import;
 * `facade` is the public entry that may import everything and that nothing may
 * import. The adapters (`@freestylejs/ani-react/gesture`) sit above the package
 * and import it only through its public surface, so they are not files here.
 */
const LAYERS = [
    'base',
    'kinematics',
    'lease',
    'tracker',
    'arena',
    'recognizers',
    'facade',
] as const
type Layer = (typeof LAYERS)[number]
const rank = (layer: Layer): number => LAYERS.indexOf(layer)

/** Root files, one by one: the shared leaves and the facade. */
const ROOT_FILES: Readonly<Record<string, Layer>> = {
    'timers.ts': 'base',
    'env.ts': 'base',
    'diagnostics_console.ts': 'base',
    'diagnostics.ts': 'base',
    'dispatch.ts': 'base',
    'errors.ts': 'base',
    'types.ts': 'base',
    'version.ts': 'base',
    'index.ts': 'facade',
}

/** Directories, each one layer (every file below it). */
const DIRECTORIES: Readonly<Record<string, Layer>> = {
    kinematics: 'kinematics',
    lease: 'lease',
    tracker: 'tracker',
    arena: 'arena',
    recognizers: 'recognizers',
    // the `/testing` entry: a separate entry, side by side with the facade
    testing: 'facade',
}

function layerOf(path: string): Layer | null {
    const segments = path.split('/')
    if (segments.length === 1) return ROOT_FILES[path] ?? null
    return DIRECTORIES[segments[0]!] ?? null
}

function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        if (name === '__tests__' || name === 'node_modules') continue
        const full = join(dir, name)
        if (statSync(full).isDirectory()) walk(full, out)
        else if (/\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name))
            out.push(full)
    }
    return out
}

/** The package's non-test sources: path relative to `src` (posix) to text. */
function sources(): Map<string, string> {
    const files = new Map<string, string>()
    for (const file of walk(SRC))
        files.set(
            relative(SRC, file).split('\\').join('/'),
            readFileSync(file, 'utf8')
        )
    return files
}

/** Every module specifier a file imports or re-exports. */
export function specifiers(text: string): string[] {
    const out: string[] = []
    // import ... from 'x' / export ... from 'x' (type-only included), across lines
    const from =
        /(?:^|\n)\s*(?:import|export)\b[^;'"]*?\bfrom\s*(['"])([^'"]+)\1/g
    // import 'x'
    const bare = /(?:^|\n)\s*import\s*(['"])([^'"]+)\1/g
    // import('x'), require('x')
    const dynamic = /\b(?:import|require)\s*\(\s*(['"])([^'"]+)\1\s*\)/g
    for (const pattern of [from, bare, dynamic])
        for (const match of text.matchAll(pattern)) out.push(match[2]!)
    return out
}

/** The file a relative specifier from `from` names, or `null`. */
function resolve(
    from: string,
    specifier: string,
    known: ReadonlySet<string>
): string | null {
    const target = posix.normalize(posix.join(posix.dirname(from), specifier))
    for (const candidate of [
        `${target}.ts`,
        `${target}.tsx`,
        `${target}/index.ts`,
        target,
    ])
        if (known.has(candidate)) return candidate
    return null
}

/** Everything wrong with a set of sources, as readable lines. */
export function violations(files: ReadonlyMap<string, string>): string[] {
    const problems: string[] = []
    const known = new Set(files.keys())
    for (const [path, text] of files) {
        const layer = layerOf(path)
        if (!layer) {
            problems.push(
                `${path}: not classified (add it to ROOT_FILES or DIRECTORIES)`
            )
            continue
        }
        for (const specifier of specifiers(text)) {
            if (!specifier.startsWith('.')) {
                problems.push(
                    `${path}: imports "${specifier}", a dependency (G-1.2: none)`
                )
                continue
            }
            const target = resolve(path, specifier, known)
            if (!target) {
                problems.push(
                    `${path}: imports "${specifier}", which is no file of the package`
                )
                continue
            }
            const targetLayer = layerOf(target)
            if (!targetLayer) continue // reported as unclassified on its own
            if (targetLayer === 'facade')
                problems.push(
                    `${path}: imports the facade (${target}); nothing may`
                )
            else if (layer !== 'facade' && rank(targetLayer) > rank(layer))
                problems.push(
                    `${path} (${layer}) imports ${target} (${targetLayer}): upward`
                )
        }
    }
    return problems
}

describe('the import graph holds the layers of G-1.3', () => {
    const files = sources()

    it('every file is classified, and the classification names no file that is gone', () => {
        expect(files.size).toBeGreaterThan(25)
        const unclassified = [...files.keys()].filter(
            (path) => layerOf(path) === null
        )
        expect(unclassified).toEqual([])
        for (const name of Object.keys(ROOT_FILES))
            expect(files.has(name), name).toBe(true)
        for (const dir of Object.keys(DIRECTORIES))
            expect(
                [...files.keys()].some((p) => p.startsWith(`${dir}/`)),
                dir
            ).toBe(true)
    })

    it('no import points upward, imports the facade, or reaches outside the package', () => {
        expect(violations(files)).toEqual([])
    })

    it('the shared leaves import only shared leaves, and the facade is the only file that sees everything', () => {
        for (const [path, text] of files) {
            if (layerOf(path) !== 'base') continue
            for (const specifier of specifiers(text)) {
                const target = resolve(path, specifier, new Set(files.keys()))
                expect(layerOf(target!), `${path} -> ${specifier}`).toBe('base')
            }
        }
        const facade = specifiers(files.get('index.ts')!)
        const reached = new Set(
            facade.map((s) =>
                layerOf(resolve('index.ts', s, new Set(files.keys()))!)
            )
        )
        expect(reached.has('recognizers')).toBe(true)
        expect(reached.has('tracker')).toBe(true)
    })

    it('every layer is populated, so the order is not vacuous', () => {
        for (const layer of LAYERS)
            expect(
                [...files.keys()].some((p) => layerOf(p) === layer),
                layer
            ).toBe(true)
    })
})

describe('the declared seams (G-1.3): upward calls cross an interface the lower layer declares', () => {
    const files = sources()
    const text = (path: string) => files.get(path)!

    it('the tracker declares ArenaSink; the arena implements it and imports the tracker, never the reverse', () => {
        expect(text('tracker/tracker.ts')).toMatch(
            /export interface ArenaSink\b/
        )
        expect(text('arena/arena.ts')).toMatch(
            /class GestureArena implements ArenaSink\b/
        )
        expect(specifiers(text('arena/arena.ts'))).toContain(
            '../tracker/tracker'
        )
        for (const [path, source] of files)
            if (path.startsWith('tracker/'))
                expect(
                    specifiers(source).some((s) => /arena|recognizers/.test(s)),
                    path
                ).toBe(false)
    })

    it('the arena declares ArenaMember; the recognizer core implements it and imports the arena, never the reverse', () => {
        expect(text('arena/arena.ts')).toMatch(/export interface ArenaMember\b/)
        expect(text('recognizers/core.ts')).toMatch(
            /implements\s+ArenaMember\b/
        )
        expect(specifiers(text('recognizers/core.ts'))).toContain(
            '../arena/arena'
        )
        for (const [path, source] of files)
            if (path.startsWith('arena/'))
                expect(
                    specifiers(source).some((s) => /recognizers/.test(s)),
                    path
                ).toBe(false)
    })

    it('the lease declares LeaseMember; the recognizer core implements it, and the lease imports no recognizer', () => {
        expect(text('lease/lease.ts')).toMatch(/export interface LeaseMember\b/)
        expect(text('recognizers/core.ts')).toMatch(
            /implements\s+[^{]*\bLeaseMember\b/
        )
        for (const [path, source] of files)
            if (path.startsWith('lease/'))
                expect(
                    specifiers(source).some((s) =>
                        /tracker|arena|recognizers/.test(s)
                    ),
                    path
                ).toBe(false)
    })

    it('the recognizer core takes the arena as a value (downward, allowed)', () => {
        const specifier =
            /import\s*\{[^}]*\bGestureArena\b[^}]*\}\s*from\s*'\.\.\/arena\/arena'/
        expect(text('recognizers/core.ts')).toMatch(specifier)
    })
})

describe('named mutations: the test bites', () => {
    const real = sources()
    const mutated = (path: string, addition: string): Map<string, string> => {
        const copy = new Map(real)
        copy.set(path, `${real.get(path)}\n${addition}\n`)
        return copy
    }

    it('the real tree is clean (the control for every mutation below)', () => {
        expect(violations(real)).toEqual([])
    })

    it('the tracker importing the arena fails (a value, a type, a re-export, a side-effect import, a dynamic import)', () => {
        for (const addition of [
            "import { GestureArena } from '../arena/arena'",
            "import type { ArenaMember } from '../arena/arena'",
            "export { GestureArena } from '../arena/arena'",
            "import '../arena/arena'",
            "const lazy = () => import('../arena/arena')",
            "import {\n    GestureArena,\n} from '../arena/arena'",
        ])
            expect(
                violations(mutated('tracker/tracker.ts', addition)),
                addition
            ).toEqual([
                'tracker/tracker.ts (tracker) imports arena/arena.ts (arena): upward',
            ])
    })

    it('each layer importing the one above it fails', () => {
        const cases: [string, string, string][] = [
            [
                'kinematics/velocity.ts',
                "import { Diagnostics } from '../lease/lease'",
                'kinematics',
            ],
            [
                'lease/lease.ts',
                "import { PointerRecord } from '../tracker/pointer'",
                'lease',
            ],
            [
                'tracker/pointer.ts',
                "import { GestureArena } from '../arena/arena'",
                'tracker',
            ],
            [
                'arena/arena.ts',
                "import { Pan } from '../recognizers/pan'",
                'arena',
            ],
        ]
        for (const [path, addition, layer] of cases) {
            const found = violations(mutated(path, addition))
            expect(found, path).toHaveLength(1)
            expect(found[0], path).toContain(`(${layer})`)
            expect(found[0], path).toContain('upward')
        }
    })

    it('a shared leaf importing a layer fails (base is a leaf)', () => {
        const found = violations(
            mutated('types.ts', "import { project } from './kinematics/decay'")
        )
        expect(found).toEqual([
            'types.ts (base) imports kinematics/decay.ts (kinematics): upward',
        ])
    })

    it('anything importing the facade fails; the facade may import everything', () => {
        expect(
            violations(
                mutated('recognizers/pan.ts', "import { Pan } from '../index'")
            )
        ).toEqual([
            'recognizers/pan.ts: imports the facade (index.ts); nothing may',
        ])
    })

    it('a new file or directory must be classified', () => {
        const withRoot = new Map(real)
        withRoot.set('newcomer.ts', 'export const x = 1')
        expect(violations(withRoot)).toEqual([
            'newcomer.ts: not classified (add it to ROOT_FILES or DIRECTORIES)',
        ])
        const withDir = new Map(real)
        withDir.set('scroll/model.ts', 'export const y = 1')
        expect(violations(withDir)).toEqual([
            'scroll/model.ts: not classified (add it to ROOT_FILES or DIRECTORIES)',
        ])
    })

    it('a dependency, or an import of a file that does not exist, fails', () => {
        expect(
            violations(mutated('lease/lease.ts', "import x from 'left-pad'"))
        ).toEqual([
            'lease/lease.ts: imports "left-pad", a dependency (G-1.2: none)',
        ])
        expect(
            violations(
                mutated('lease/lease.ts', "import { z } from './nowhere'")
            )
        ).toEqual([
            'lease/lease.ts: imports "./nowhere", which is no file of the package',
        ])
    })

    it('the scanner reads multi-line, type-only and re-export forms, and ignores strings that only look like imports', () => {
        const text = [
            "import type { A } from './a'",
            'import {',
            '    B,',
            "} from './b'",
            "export * from './c'",
            "export type { D } from './d'",
            'const note = "import { E } from \'./e\'"',
            '// import { F } from "./f"',
        ].join('\n')
        expect(specifiers(text).sort()).toEqual(['./a', './b', './c', './d'])
    })
})
