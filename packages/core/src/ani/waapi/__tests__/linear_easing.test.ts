import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExecutionPlan, Groupable } from '~/ani/core/interface/core_types'

const planOf = (node: { construct: (plan: any, start: number) => void }) => {
    const plan: ExecutionPlan<Groupable> = []
    node.construct(plan, 0)
    return plan
}

// The compiler reads `CSS.supports` once per module instance: each test
// loads fresh modules with the platform it describes.
async function load(supports: boolean | null) {
    vi.resetModules()
    if (supports === null) vi.stubGlobal('CSS', undefined)
    else vi.stubGlobal('CSS', { supports: () => supports })
    const { compileToKeyframes } = await import('../compiler')
    const nodes = await import('~/nodes')
    const { timing } = await import('~/timing')
    return { compileToKeyframes, ...nodes, timing }
}

/** The opt-in `sampling` this file tests (C-7.1). */
const LINEAR = { sampling: 'linear' } as const

const numbers = (text: unknown) =>
    String(text)
        .match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)!
        .map(Number)

/** The value a keyframe list draws for the first number of `key` at `offset`. */
function drawn(
    keyframes: Array<Record<string, unknown>>,
    key: string,
    offset: number
): number {
    let i = 0
    while (
        i < keyframes.length - 2 &&
        (keyframes[i + 1]!.offset as number) <= offset
    )
        i++
    const a = keyframes[i]!
    const b = keyframes[i + 1]!
    const from = numbers(a[key])[0]!
    const to = numbers(b[key])[0]!
    const local =
        (offset - (a.offset as number)) /
            ((b.offset as number) - (a.offset as number)) || 0
    const easing = String(a.easing ?? 'linear')
    let progress = local
    if (easing.startsWith('linear(')) {
        const stops = easing
            .slice(7, -1)
            .split(',')
            .map((stop) => stop.trim().split(' '))
            .map(([p, at]) => [Number(p), Number(at!.slice(0, -1)) / 100])
        for (let s = 0; s < stops.length - 1; s++) {
            const [p0, t0] = stops[s]!
            const [p1, t1] = stops[s + 1]!
            if (local <= t1! || s === stops.length - 2) {
                progress =
                    p0! + (p1! - p0!) * ((local - t0!) / (t1! - t0!) || 0)
                break
            }
        }
    }
    return from + (to - from) * progress
}

afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
})

describe('compileToKeyframes linear() easing', () => {
    it('writes a spring interval as one keyframe with a linear() easing', async () => {
        const { compileToKeyframes, ani, timing } = await load(true)
        const node = ani({
            to: { translateX: 100, translateY: 50 },
            duration: 0.6,
            timing: timing.spring({ duration: 0.6, bounce: 0.3 }),
        })
        const keyframes = compileToKeyframes(
            planOf(node),
            {
                translateX: 0,
                translateY: 0,
            },
            undefined,
            LINEAR
        )
        expect(keyframes.length).toBeLessThan(5)
        expect(
            keyframes.filter((k) => String(k.easing).startsWith('linear('))
        ).toHaveLength(1)
    })

    it('draws the samples the keyframes held, within the style grid', async () => {
        const sampledModule = await load(null)
        const make = (m: typeof sampledModule) =>
            m.sequence([
                m.ani({
                    to: { translateX: 100, opacity: 1 },
                    duration: 0.5,
                    timing: m.timing.spring({ duration: 0.5, bounce: 0.2 }),
                }),
                m.ani({
                    to: { translateX: -40, opacity: 0.3 },
                    duration: 0.7,
                    timing: m.timing.spring({ duration: 0.7, bounce: 0.5 }),
                }),
            ])
        const sampled = sampledModule.compileToKeyframes(
            planOf(make(sampledModule)),
            {
                translateX: 0,
                opacity: 0,
            },
            undefined,
            LINEAR
        )
        const linearModule = await load(true)
        const collapsed = linearModule.compileToKeyframes(
            planOf(make(linearModule)),
            {
                translateX: 0,
                opacity: 0,
            },
            undefined,
            LINEAR
        )
        expect(collapsed.length).toBeLessThan(sampled.length / 10)
        // a jump holds two keyframes at one offset: compare between jumps
        const jumps = new Set(
            sampled
                .filter((k, i) => i > 0 && sampled[i - 1]!.offset === k.offset)
                .map((k) => k.offset)
        )
        for (const keyframe of sampled) {
            const offset = keyframe.offset
            if (jumps.has(offset)) continue
            for (const key of ['transform', 'opacity']) {
                expect(
                    Math.abs(
                        drawn(collapsed, key, offset) -
                            numbers(keyframe[key])[0]!
                    )
                ).toBeLessThanOrEqual(1e-3)
            }
        }
    })

    it('keeps the samples of two springs that share an interval', async () => {
        const { compileToKeyframes, ani, parallel, timing } = await load(true)
        const node = parallel([
            ani({
                to: { translateX: 100 },
                duration: 0.6,
                timing: timing.spring({ duration: 0.6, bounce: 0.3 }),
            }),
            ani({
                to: { translateY: 80 },
                duration: 0.6,
                timing: timing.spring({ duration: 0.4, bounce: 0 }),
            }),
        ])
        const keyframes = compileToKeyframes(
            planOf(node),
            {
                translateX: 0,
                translateY: 0,
            },
            undefined,
            LINEAR
        )
        expect(keyframes.length).toBeGreaterThan(50)
        expect(
            keyframes.some((k) => String(k.easing).startsWith('linear('))
        ).toBe(false)
    })

    it('keeps the samples where the platform has no linear()', async () => {
        for (const supports of [false, null]) {
            const { compileToKeyframes, ani, timing } = await load(supports)
            const node = ani({
                to: { translateX: 100 },
                duration: 0.6,
                timing: timing.spring({ duration: 0.6, bounce: 0.3 }),
            })
            const keyframes = compileToKeyframes(
                planOf(node),
                {
                    translateX: 0,
                },
                undefined,
                LINEAR
            )
            expect(keyframes.length).toBeGreaterThan(50)
        }
    })

    it('keeps the samples by default, where the platform has linear()', async () => {
        const { compileToKeyframes, ani, timing } = await load(true)
        const node = ani({
            to: { translateX: 100 },
            duration: 0.6,
            timing: timing.spring({ duration: 0.6, bounce: 0.3 }),
        })
        for (const options of [undefined, { sampling: 'keyframes' as const }]) {
            const keyframes = compileToKeyframes(
                planOf(node),
                { translateX: 0 },
                undefined,
                options
            )
            expect(keyframes.length).toBeGreaterThan(50)
            expect(
                keyframes.some((k) => String(k.easing).startsWith('linear('))
            ).toBe(false)
        }
    })
})

describe('waapiTimeline sampling option', () => {
    async function timelineModule() {
        const effects: Array<{ keyframes: Keyframe[] }> = []
        vi.resetModules()
        vi.stubGlobal('CSS', { supports: () => true })
        vi.stubGlobal(
            'KeyframeEffect',
            class {
                public constructor(
                    public target: unknown,
                    public keyframes: Keyframe[],
                    public options: KeyframeEffectOptions
                ) {
                    effects.push(this)
                }
            }
        )
        vi.stubGlobal(
            'Animation',
            class {
                public playState = 'running'
                public currentTime: number | null = null
                public finished = new Promise<void>(() => undefined)
                public play = () => undefined
                public pause = () => undefined
                public cancel = () => undefined
                public finish = () => undefined
                public commitStyles = () => undefined
                public constructor(public effect: unknown) {}
            }
        )
        vi.stubGlobal('document', { timeline: {} })
        const { waapiTimeline } = await import('../timeline')
        const { ani } = await import('~/nodes')
        const { timing } = await import('~/timing')
        const node = ani({
            to: { translateX: 100 },
            duration: 0.6,
            timing: timing.spring({ duration: 0.6, bounce: 0.3 }),
        })
        return { waapiTimeline, node, effects }
    }

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    it('plays sampled keyframes by default and linear() on opt-in', async () => {
        const { waapiTimeline, node, effects } = await timelineModule()
        waapiTimeline(node).play({} as Element, { from: { translateX: 0 } })
        waapiTimeline(node, { sampling: 'linear' }).play({} as Element, {
            from: { translateX: 0 },
        })
        const [sampled, linear] = effects
        expect(sampled!.keyframes.length).toBeGreaterThan(50)
        expect(
            sampled!.keyframes.some((k) =>
                String(k.easing).startsWith('linear(')
            )
        ).toBe(false)
        expect(linear!.keyframes.length).toBeLessThan(5)
        expect(
            linear!.keyframes.some((k) =>
                String(k.easing).startsWith('linear(')
            )
        ).toBe(true)
    })

    it('refuses another sampling', async () => {
        const { waapiTimeline, node } = await timelineModule()
        expect(() =>
            waapiTimeline(node, { sampling: 'curve' as unknown as 'linear' })
        ).toThrow(expect.objectContaining({ code: 'ANI_INVALID_OPTIONS' }))
    })
})
