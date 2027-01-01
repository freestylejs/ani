// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import vm from 'node:vm'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as adapter from '../../adapter'
import * as engine from '../../engine/index'
import * as core from '../../index'
import * as names from '../../motion/namespace'
import * as testing from '../../testing/index'
import * as values from '../../values/index'
import { typecheckFences } from './check'
import { consumerOf } from './consumers'
import {
    type ExtractedFence,
    extractDocsFences,
    extractFences,
    publicDocFiles,
} from './extractor'
import { installWaapiDomFake } from './waapi_dom_fake'

const MAX_OPT_OUTS = 5
const TYPECHECK_TIMEOUT_MS = 60_000
const INITIAL_FRAME_TIME = 1000
const TWO_SECONDS_FRAMES = 120
const FRAME_STEP_MS = 16.666

describe('P3B: every docs code example is a test', () => {
    const repoRoot = resolve(__dirname, '../../../../..')
    const fences = extractDocsFences(repoRoot)
    // a fence flagged `recipe` or `smoke`, or run by a test of its own, runs there, with what it needs
    const runnableFences = fences.filter((f) => consumerOf(f) === 'core-run')

    it('enforces opt-out budget and reports all opt-outs', () => {
        const optOuts = fences.filter((f) => f.nocheck !== undefined)
        for (const opt of optOuts) {
            // Requirement 5: list every opt-out in its output
            process.stdout.write(
                `[opt-out] ${opt.filePath}:${opt.fenceLine} (${opt.info}) reason: ${opt.nocheck}\n`
            )
        }
        expect(optOuts.length).toBeLessThanOrEqual(MAX_OPT_OUTS)
    })

    it(
        'type-checks every ts / typescript / tsx / vue / svelte fence in ONE ts.Program',
        () => {
            expect(
                typecheckFences(
                    repoRoot,
                    fences,
                    resolve(__dirname, 'ambient.d.ts')
                )
            ).toEqual([])
        },
        TYPECHECK_TIMEOUT_MS
    )

    describe('run core examples', () => {
        let frameTime = INITIAL_FRAME_TIME
        let native: ReturnType<typeof installWaapiDomFake>
        const pendingCallbacks = new Map<number, (timestamp: number) => void>()
        let nextCallbackId = 1

        const customRequire = (spec: string): unknown => {
            if (spec === '@freestylejs/ani-core') return core
            if (spec === '@freestylejs/ani-core/ani') return names
            if (spec === '@freestylejs/ani-core/adapter') return adapter
            if (spec === '@freestylejs/ani-core/engine') return engine
            if (spec === '@freestylejs/ani-core/testing') return testing
            if (spec === '@freestylejs/ani-core/values') return values
            throw new Error(`Unexpected import in core runner: ${spec}`)
        }

        beforeEach(() => {
            frameTime = INITIAL_FRAME_TIME
            pendingCallbacks.clear()
            nextCallbackId = 1
            testing.resetDefaultClock()

            vi.spyOn(console, 'log').mockImplementation(() => {
                /* noop */
            })
            vi.spyOn(console, 'warn').mockImplementation(() => {
                /* noop */
            })

            const mockRaf = (cb: (timestamp: number) => void): number => {
                const id = nextCallbackId++
                pendingCallbacks.set(id, cb)
                return id
            }
            const mockCaf = (id: number): void => {
                pendingCallbacks.delete(id)
            }

            window.requestAnimationFrame = mockRaf
            window.cancelAnimationFrame = mockCaf
            window.performance.now = () => frameTime

            const mediaMock = (query: string): MediaQueryList =>
                ({
                    matches: false,
                    media: query,
                    onchange: null,
                    addListener: () => {
                        /* noop */
                    },
                    removeListener: () => {
                        /* noop */
                    },
                    addEventListener: () => {
                        /* noop */
                    },
                    removeEventListener: () => {
                        /* noop */
                    },
                    dispatchEvent: () => false,
                }) as unknown as MediaQueryList

            window.matchMedia = mediaMock

            native = installWaapiDomFake(window, () => frameTime)
            const globalAny = globalThis as unknown as Record<string, unknown>

            document.body.innerHTML =
                '<div class="card"></div><div class="card"></div><div class="hero"></div><div class="list"></div>'

            globalAny.element = document.createElement('div')
            globalAny.scroller = document.createElement('div')
            globalAny.items = [
                document.createElement('div'),
                document.createElement('div'),
                document.createElement('div'),
            ]
            globalAny.container = document.createElement('div')
            globalAny.box = document.createElement('div')
            for (const name of ['hero', 'list', 'swatch', 'card', 'sheet'])
                globalAny[name] = document.createElement('div')
            // what "Outside the page" takes from the application: a canvas, its contexts and a renderer
            const nothing = (): undefined => undefined
            const anyCall = new Proxy(
                {},
                {
                    get: (_, key) =>
                        typeof key === 'string' && /^[A-Z_]+$/.test(key)
                            ? 0
                            : nothing,
                }
            )
            globalAny.canvas = document.createElement('canvas')
            globalAny.ctx = anyCall
            globalAny.gl = anyCall
            globalAny.device = { write: nothing }
            globalAny.draw = nothing
            globalAny.encoder = { add: () => Promise.resolve() }
            globalAny.session = { requestAnimationFrame: () => 0 }
            globalAny.mesh = { position: { y: 0 } }
            globalAny.log = { error: nothing }
        })

        afterEach(() => {
            testing.resetDefaultClock()
            native.restore()
            vi.restoreAllMocks()
        })

        // A fence marked `live` is an illustrative snippet that intentionally leaves a timeline
        // playing; the harness resets the default clock after every fence. Any other must
        // release its subscription before the reset.

        it.each(
            runnableFences
        )('$filePath:$codeLine ($sourceLang)', async (fence: ExtractedFence) => {
            const transpiled = ts.transpileModule(fence.rawCode, {
                compilerOptions: {
                    module: ts.ModuleKind.CommonJS,
                    target: ts.ScriptTarget.ES2021,
                    strict: true,
                },
            }).outputText

            let thrownError: unknown = undefined
            let unhandledRejection: unknown = undefined
            const rejectionHandler = (reason: unknown) => {
                unhandledRejection = reason
            }
            process.on('unhandledRejection', rejectionHandler)

            try {
                const exportsObj = {}
                const fn = vm.runInThisContext(
                    `(async function(exports, require) {\n${transpiled}\n})`,
                    { filename: `${fence.filePath}:${fence.codeLine}` }
                )
                const res = fn(exportsObj, customRequire)
                const promise = Promise.resolve(res)
                promise.catch((err: unknown) => {
                    if (thrownError === undefined) thrownError = err
                })

                // Drive 2 s of frames (120 frames at ~16.6ms)
                for (let i = 0; i < TWO_SECONDS_FRAMES; i++) {
                    frameTime += FRAME_STEP_MS
                    const cbs = [...pendingCallbacks.values()]
                    pendingCallbacks.clear()
                    for (const cb of cbs) cb(frameTime)
                    native.tick()
                    await new Promise<void>((r) => {
                        queueMicrotask(() => {
                            r()
                        })
                    })
                }

                if (
                    unhandledRejection !== undefined &&
                    thrownError === undefined
                ) {
                    thrownError = unhandledRejection
                }
            } catch (err) {
                thrownError = err
            } finally {
                process.off('unhandledRejection', rejectionHandler)
            }

            if (fence.throws) {
                expect(
                    thrownError,
                    `Expected fence at ${fence.filePath}:${fence.codeLine} to throw AniError`
                ).toBeDefined()
                expect(thrownError instanceof core.AniError).toBe(true)
            } else {
                expect(
                    thrownError,
                    `Unexpected error in ${fence.filePath}:${fence.codeLine}: ${String(thrownError)}`
                ).toBeUndefined()
            }

            if (!fence.live) {
                expect(core.defaultClock.size).toBe(0)
            }
            testing.resetDefaultClock()
            expect(core.defaultClock.size).toBe(0)
        })
    })
})

describe('docs WAAPI fake lifecycle', () => {
    it('holds pending play, resolves its origin, joins, finishes, cancels and replays', async () => {
        let now = 1000
        const native = installWaapiDomFake(window, () => now)
        try {
            const clock = new Animation(
                new KeyframeEffect(null, null, { duration: 100 }),
                document.timeline
            )
            clock.pause()
            expect(clock.currentTime).toBe(0)
            clock.currentTime = 12
            clock.play()
            const ready = clock.ready
            const finished = clock.finished
            let readyResolved = false
            void ready.then(() => {
                readyResolved = true
            })
            await Promise.resolve()
            expect(readyResolved).toBe(false)
            expect(clock.startTime).toBeNull()
            expect(clock.pending).toBe(true)
            now += 20
            expect(clock.currentTime).toBe(12)
            native.tick()
            expect(await ready).toBe(clock)
            expect(readyResolved).toBe(true)
            expect(clock.startTime).toBe(now - 12)
            const joined = new Animation(
                new KeyframeEffect(document.body, [], { duration: 100 }),
                document.timeline
            )
            joined.pause()
            joined.startTime = clock.startTime
            now += 25
            expect(joined.currentTime).toBe(37)
            expect(clock.currentTime).toBe(37)
            joined.pause()
            now += 10
            expect(joined.currentTime).toBe(37)
            const cancelled = joined.finished
            joined.play()
            const pending = joined.ready
            joined.cancel()
            await expect(cancelled).rejects.toMatchObject({
                name: 'AbortError',
            })
            await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
            expect(joined.currentTime).toBeNull()
            expect(joined.startTime).toBeNull()
            expect(joined.finished).not.toBe(cancelled)
            now += 100
            native.tick()
            expect(await finished).toBe(clock)
            expect(clock.currentTime).toBe(100)
            expect(clock.playState).toBe('finished')
            clock.play()
            expect(clock.currentTime).toBe(0)
            expect(clock.finished).not.toBe(finished)
            clock.finish()
            expect(await clock.finished).toBe(clock)
            expect(clock.currentTime).toBe(100)
        } finally {
            native.restore()
        }
    })
})

describe('P8-E: a removed API fails the docs check (negative controls)', () => {
    const repoRoot = resolve(__dirname, '../../../../..')
    const ambient = resolve(__dirname, 'ambient.d.ts')
    const check = (markdown: string): string[] =>
        typecheckFences(
            repoRoot,
            extractFences(
                repoRoot,
                'packages/web/content/docs/probe.md',
                markdown
            ),
            ambient
        )

    it('accepts a block that uses the grammar (positive control)', () => {
        expect(
            check(
                [
                    '```ts',
                    "import { ani } from '@freestylejs/ani-core'",
                    'const box = ani.value({ x: 0 })',
                    'box.to({ x: 1 }, ani.spring({ duration: 0.5, bounce: 0.2 }))',
                    'box.dispose()',
                    '```',
                ].join('\n')
            )
        ).toEqual([])
    })

    it.each([
        ['a spring by its constants', 'ani.spring({ stiffness: 100 })'],
        ['a definition by an object', 'ani.to({ to: { x: 1 }, duration: 1 })'],
        ['a stagger with options', 'ani.stagger({ x: 1 }, { offset: 0.1 })'],
        [
            'a removed export',
            "import { createVelocityEstimator } from '@freestylejs/ani-gesture'",
        ],
        [
            'a renamed option',
            "import { Pan } from '@freestylejs/ani-gesture'\nnew Pan({ clock: { now: () => 0 } })",
        ],
        [
            'a removed presence option',
            "import { usePresenceControl } from '@freestylejs/ani-react/layout'\nusePresenceControl({ maxExitMs: 500 })",
        ],
    ])('rejects %s in a usage block', (_name, line) => {
        const code = line.startsWith('import ')
            ? line
            : `import { ani } from '@freestylejs/ani-core'\n${line}`
        expect(check(['```ts', code, '```'].join('\n')).length).toBeGreaterThan(
            0
        )
    })

    it('rejects a declaration listing that names a removed type', () => {
        expect(
            check(
                '```ts\nfunction spring(constants: SpringConstants): void\n```'
            ).join('\n')
        ).toMatch(/SpringConstants/)
    })

    it('treats a declaration listing as ambient and a usage block as a program', () => {
        const [listing, program] = extractFences(
            repoRoot,
            'packages/web/content/docs/probe.md',
            '```ts\nfunction f(x: number): number\n```\n\n```ts\nconst y = 1\n```\n'
        )
        expect(listing?.signature).toBe(true)
        expect(program?.signature).toBe(false)
    })
})

describe('P8-E: no trace of a removed API in the public documents', () => {
    const repoRoot = resolve(__dirname, '../../../../..')
    // a removed name, in any public document
    const REMOVED = new RegExp(
        [
            // the API before `ani`
            String.raw`\b(?:rafTimeline|waapiTimeline|rafGroup|waapiFollow|createStates|compileToKeyframes|RafTimeline|WaapiTimeline|RafGroup)\b`,
            String.raw`\b(?:useAniRef|useAniGroup|useAniStates|useFollow|useWaapiFollow|useTimeline|createTimeline)\b`,
            String.raw`\ba\.(?:ani|follow|timing|physics|sequence|parallel|stagger|loop|delay)\b|\btiming\.(?:spring|linear|bezier|ease\w*)\(`,
            // older still
            String.raw`\b(?:dynamicSpring|springConstants|physics\.decay|maxExitMs|bounceMs|createVelocityEstimator|VelocityEstimator)\b`,
            String.raw`\{ m, k, c \}`,
        ].join('|')
    )
    // a line that says it is removed
    const STATES_REMOVAL = /\bremoved\b|\bno `\{ m, k, c \}`/

    const traces = (file: string, text: string): string[] =>
        text
            .split('\n')
            .flatMap((line, at) =>
                REMOVED.test(line) && !STATES_REMOVAL.test(line)
                    ? [`${file}:${at + 1}: ${line.trim().slice(0, 100)}`]
                    : []
            )

    // the one page that says what became of each removed name
    const GUIDE = 'packages/web/content/docs/guides/migration.mdx'

    it('finds none in the READMEs, the API.md files and the docs site', () => {
        const files = publicDocFiles(repoRoot).map((path) =>
            relative(repoRoot, path)
        )
        expect(files).toContain(GUIDE)
        const found = files
            .filter((file) => file !== GUIDE)
            .flatMap((file) =>
                traces(file, readFileSync(resolve(repoRoot, file), 'utf8'))
            )
        expect(found).toEqual([])
    })

    it('finds a removed name that no removal statement covers (negative control)', () => {
        for (const line of [
            'new Pan({ maxExitMs: 5 })',
            'timing.dynamicSpring(...)',
            'const t = a.rafTimeline(tree)',
            'a.ani({ to: { x: 1 }, duration: 1 })',
            '`waapiFollow` plays it in the browser',
            'a.createStates({ states })',
            'const { ref } = useAniGroup(group)',
            'timing: a.timing.spring()',
        ])
            expect(traces('packages/x/README.md', line), line).toHaveLength(1)
        expect(
            traces(
                'packages/x/README.md',
                'the `{ m, k, c }` form is removed (`ANI_REMOVED_API`)'
            )
        ).toEqual([])
        // the names that stay
        expect(
            traces(
                'packages/x/README.md',
                'card.timeline(ani.sequence([ani.delay(0.2)])) and useAniList'
            )
        ).toEqual([])
    })
})
