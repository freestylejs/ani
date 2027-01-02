/**
 * A launch drawn by the browser as one curve of its own (CSS `linear()`): the
 * same as the frame clock draws it, within what a keyframe is held to; two
 * keyframes an element; one easing for every launch alike; and where it comes
 * to rest, the same text as before.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ani } from '..'
import { bench, box, drawn, host, is, live, near } from './kit'

type Values = {
    translateX: number
    translateY: number
    scale: number
    opacity: number
}
const START: Values = { translateX: 0, translateY: 0, scale: 1, opacity: 0 }
const KEYS = ['translateX', 'translateY', 'scale', 'opacity'] as const
/** What a keyframe is held to, and a little for the text it is written as. */
const DRAWN: Values = {
    translateX: 0.101,
    translateY: 0.101,
    scale: 0.000101,
    opacity: 0.00101,
}
const BOUNCES = [0, 0.2, 0.5, 0.8, -0.3]

const withLinear = () =>
    vi.stubGlobal('CSS', {
        supports: (_: string, v: string) => v.startsWith('linear('),
    })
afterEach(() => vi.unstubAllGlobals())

function random(seed: number) {
    let state = seed * 7919 + 5
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0
        return state / 2 ** 32
    }
}

const shown = (element: ReturnType<typeof box>): Values => {
    const [translateX, translateY, scale] = drawn(element, 'transform')
    const [opacity] = drawn(element, 'opacity')
    return {
        translateX: translateX!,
        translateY: translateY!,
        scale: scale!,
        opacity: opacity!,
    }
}
const taken = (values: Values, key: keyof Values): number =>
    key === 'opacity' ? Math.min(1, Math.max(0, values.opacity)) : values[key]

describe('a launch as one curve of the browser', () => {
    it('is drawn as the frame clock draws it', () => {
        let curves = 0
        for (let seed = 1; seed <= 120; seed++) {
            withLinear()
            const next = random(seed)
            const page = host()
            const b = bench()
            const element = box()
            const native = ani.value(START, { engine: page.engine })
            const frames = ani.value(START, { clock: b.clock })
            native.bind(element)
            // all of them, or one alone: a scale or an opacity that goes furthest
            const alone = KEYS[Math.floor(next() * 5)]
            const goal = (): Values => {
                const all: Values = {
                    translateX: Math.round((next() - 0.3) * 600_000) / 1000,
                    translateY: Math.round(next() * 200_000) / 1000,
                    scale: 0.5 + Math.round(next() * 1500) / 1000,
                    opacity: Math.round(next() * 1000) / 1000,
                }
                return alone === undefined
                    ? all
                    : { ...START, [alone]: all[alone] }
            }
            const how = () =>
                ani.spring({
                    // slow ones too
                    duration: 0.15 + Math.round(next() * 2800) / 1000,
                    bounce: BOUNCES[Math.floor(next() * BOUNCES.length)]!,
                })
            const to = goal()
            const way = how()
            native.to(to, way)
            frames.to(to, way)
            live(element)
            // one of many swings is fitted: the curve would take too many points
            const [run] = element.runs
            if (
                String(
                    run!.options.easing ?? run!.frames[0]!.easing
                ).startsWith('linear(')
            )
                curves++
            for (let i = 0; i < 3000; i++) {
                page.pass(10.013)
                b.run(0.010013, 10.013)
                const seen = shown(element)
                for (const key of KEYS) {
                    // its own value at this very time: within what a keyframe is held to
                    near(taken(seen, key), taken(native.value, key), DRAWN[key])
                    near(native.value[key], frames.value[key], 1e-7)
                }
                if (native.status === 'IDLE') break
            }
            expect(native.status).toBe('IDLE')
            native.dispose()
            expect(live(element)).toBe(0)
        }
        expect(curves).toBeGreaterThan(100)
    })

    it('is two keyframes, and its easing is every launch alike', () => {
        withLinear()
        const page = host()
        const a = box()
        const c = box()
        const way = ani.spring({ duration: 0.5, bounce: 0.2 })
        const one = ani.value(START, { engine: page.engine })
        const two = ani.value(START, { engine: page.engine })
        one.bind(a)
        two.bind(c)
        one.to({ translateX: 120, translateY: 30, opacity: 0.8 }, way)
        two.to({ translateX: 110, translateY: 70, opacity: 0.6 }, way)
        live(a)
        const [first] = a.runs
        const [second] = c.runs
        is(first!.frames.length, 2)
        is(second!.frames.length, 2)
        expect(first!.frames[0]!.easing).toMatch(/^linear\(/)
        is(first!.frames[0]!.easing, second!.frames[0]!.easing)
        expect(first!.frames[1]).toEqual({
            offset: 1,
            easing: 'linear',
            opacity: 0.8,
            transform: 'translateX(120px) translateY(30px) scale(1)',
        })
    })

    it('puts a scale at rest where the value does, and goes on from there', () => {
        withLinear()
        const page = host()
        const element = box()
        const value = ani.value(START, { engine: page.engine })
        value.bind(element)
        value.to(
            { translateX: 300, scale: 1.2 },
            ani.spring({ duration: 3, bounce: 0 })
        )
        live(element)
        // one animation: the curve eases it all, and the scale goes to rest at
        // the progress the curve has where the value puts it there
        is(element.runs.length, 1)
        const { frames, options } = element.runs[0]!
        expect(String(options.easing)).toMatch(/^linear\(/)
        is(frames.length, 4)
        is(frames[1]!.offset, frames[2]!.offset)
        expect(String(frames[1]!.transform)).not.toMatch(/scale\(1\.2\)$/)
        expect(String(frames[2]!.transform)).toMatch(/scale\(1\.2\)$/)
    })

    it('cuts once where a fade and a scale come to rest at once', () => {
        withLinear()
        const page = host(),
            b = bench(),
            element = box(),
            value = ani.value(START, { engine: page.engine }),
            twin = ani.value(START, { clock: b.clock }),
            goal = { translateX: 300, scale: 2, opacity: 1 },
            how = ani.spring({ duration: 0.8, bounce: 0 })
        value.bind(element)
        value.to(goal, how)
        twin.to(goal, how)
        live(element)
        // one animation, and one step where both are at rest
        is(element.runs.length, 1)
        is(element.runs[0]!.frames.length, 4)
        for (let i = 0; i < 200; i++) {
            page.pass(10)
            b.run(0.01)
            const now = shown(element)
            for (const key of KEYS)
                near(now[key], taken(twin.value, key), DRAWN[key])
        }
    })

    it('shows where it comes to rest from where it shows nothing new, though the page is busy and lands it late', () => {
        for (const bounce of [-0.5, 0, 0.3])
            for (const goal of [
                { scale: 1.6 },
                { opacity: 0.7 },
                { translateX: 240, scale: 0.8 },
                { scale: 1.6, opacity: 0.7 },
                { opacity: 1 },
            ]) {
                withLinear()
                const page = host(),
                    b = bench(),
                    element = box(),
                    value = ani.value(START, { engine: page.engine }),
                    twin = ani.value(START, { clock: b.clock }),
                    how = ani.spring({ duration: 0.7, bounce })
                value.bind(element)
                value.to(goal, how)
                twin.to(goal, how)
                live(element)
                // nothing lands it: the browser draws on, by itself
                for (let i = 0; i < 300; i++) {
                    page.block(10)
                    b.run(0.01)
                    const now = shown(element)
                    for (const key of KEYS)
                        near(
                            taken(now, key),
                            taken(twin.value, key),
                            DRAWN[key]
                        )
                }
            }
    })

    it('a piece of a bouncing curve that comes back near where it was is told no larger', () => {
        withLinear()
        const page = host(),
            b = bench(),
            element = box(),
            value = ani.value(START, { engine: page.engine }),
            twin = ani.value(START, { clock: b.clock }),
            goal = {
                translateX: 378.11,
                translateY: 89.085,
                scale: 1.163,
                opacity: 0.939,
            },
            how = ani.spring({ duration: 0.57, bounce: 0.76 })
        value.bind(element)
        value.to(goal, how)
        twin.to(goal, how)
        live(element)
        // nothing lands it: all it shows is its keyframes
        for (let i = 0; i < 500; i++) {
            page.block(10)
            b.run(0.01)
            const now = shown(element)
            for (const key of KEYS)
                near(taken(now, key), taken(twin.value, key), DRAWN[key])
        }
    })

    it('ends where it comes to rest as it did before', () => {
        const way = ani.spring({ duration: 0.4, bounce: 0.5 })
        const to = {
            translateX: 321.123,
            translateY: -7.5,
            scale: 1.05,
            opacity: 0.37,
        }
        const last = (linear: boolean) => {
            if (linear) withLinear()
            const page = host()
            const element = box()
            const value = ani.value(START, { engine: page.engine })
            value.bind(element)
            value.to(to, way)
            live(element)
            const frames = element.runs[0]!.frames
            const { offset: _, easing: __, ...end } = frames.at(-1)!
            vi.unstubAllGlobals()
            value.dispose()
            return end
        }
        is(last(true), last(false))
    })

    it('is not one where a lane does not leave from rest', () => {
        withLinear()
        const page = host()
        const element = box()
        const value = ani.value(START, { engine: page.engine })
        value.bind(element)
        value.to({ translateX: 100 }, { velocity: { translateX: 500 } })
        live(element)
        expect(element.runs[0]!.frames.length).toBeGreaterThan(2)
    })
})
