import { timing } from '@freestylejs/ani-core/adapter'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { curveOf } from '../motion'
import { play, progressStops } from '../realize/waapi'
import { stretchedSpring } from './stretched_spring'

/** The piecewise-linear progress evenly spaced stops draw. */
function evaluate(stops: readonly number[], tau: number): number {
    const n = stops.length - 1
    const at = Math.min(n - 1, Math.floor(tau * n))
    const local = tau * n - at
    return stops[at]! + (stops[at + 1]! - stops[at]!) * local
}

describe('waapi: sampled curve', () => {
    for (const [name, fn] of [
        ['linear', timing.linear()],
        ['ease-out', timing.easeOut()],
        ['spring', stretchedSpring({ m: 1, k: 170, c: 22 })],
        ['stiff spring', stretchedSpring({ m: 1, k: 900, c: 30 })],
    ] as const) {
        it(`${name}: a 600 px move is drawn within 0.05 px`, () => {
            const curve = curveOf(fn)
            const easing = progressStops(curve, 600)
            let worst = 0
            for (let i = 0; i <= 4000; i++) {
                const tau = i / 4000
                worst = Math.max(
                    worst,
                    600 * Math.abs(evaluate(easing, tau) - curve.value(tau))
                )
            }
            expect(worst).toBeLessThanOrEqual(0.05)
        })
    }

    it('estimates curvature on the 1024-interval grid and caps subdivisions at 1000, not a strict error bound', () => {
        const probes: number[] = []
        const curve = {
            value: (tau: number) => {
                probes.push(tau)
                return tau * tau
            },
            slope: (tau: number) => 2 * tau,
            slope0: 0,
        }
        const distance = 1e8
        const easing = progressStops(curve, distance)
        expect(probes.slice(0, 3)).toEqual([2 / 1024, 1 / 1024, 0])
        expect(probes.slice(3 * 1022, 3 * 1023)).toEqual([
            1,
            1023 / 1024,
            1022 / 1024,
        ])
        expect(probes).toHaveLength(3 * 1023 + 1001)
        expect(easing).toHaveLength(1001)
        expect(
            distance * Math.abs(evaluate(easing, 0.0005) - 0.0005 ** 2)
        ).toBeGreaterThan(0.05)
    })

    it('a straight curve needs two stops; the stops grow with the distance', () => {
        expect(progressStops(curveOf(timing.linear()), 600)).toEqual([0, 1])
        const spring = curveOf(stretchedSpring({ m: 1, k: 170, c: 22 }))
        const count = (d: number) => progressStops(spring, d).length
        expect(count(1000)).toBeGreaterThan(count(10))
    })
})

describe('waapi: the realized effect', () => {
    afterEach(() => vi.unstubAllGlobals())

    /** The keyframes and options `play` hands to `Element.animate`. */
    function realize(noAnchor: boolean) {
        vi.stubGlobal('requestAnimationFrame', () => 0)
        const calls: [Keyframe[], KeyframeAnimationOptions][] = []
        const animation = {
            pause: () => undefined,
            finished: new Promise<never>(() => undefined),
        }
        const element = {
            animate: (
                keyframes: Keyframe[],
                options: KeyframeAnimationOptions
            ) => {
                calls.push([keyframes, options])
                return animation
            },
        } as unknown as HTMLElement
        const curve = curveOf(stretchedSpring({ m: 1, k: 170, c: 22 }))
        play(
            element,
            {
                from: [-400, 30],
                to: [0, 0],
                duration: 0.8,
                delay: 0.1,
                curve,
                noAnchor,
                origin: 0,
            },
            () => undefined
        )
        expect(calls).toHaveLength(1)
        return { keyframes: calls[0]![0], options: calls[0]![1], curve }
    }

    it('bakes the curve into evenly spaced translate keyframes on a linear easing (WebKit keeps it on the compositor)', () => {
        const { keyframes, options, curve } = realize(false)
        const stops = progressStops(curve, 400)
        expect(options).toEqual({
            duration: 800,
            delay: 100,
            easing: 'linear',
            fill: 'backwards',
        })
        expect(keyframes).toHaveLength(stops.length)
        expect(keyframes[0]).toEqual({ offset: 0, translate: '-400px 30px' })
        expect(keyframes.at(-1)).toEqual({ offset: 1, translate: '0px 0px' })
        keyframes.forEach((k, i) => {
            expect(k.offset).toBeCloseTo(i / (stops.length - 1), 12)
            const [x, y] = String(k.translate)
                .split(' ')
                .map((v) => Number.parseFloat(v))
            expect(x).toBeCloseTo(-400 + 400 * stops[i]!, 5)
            expect(y).toBeCloseTo(30 - 30 * stops[i]!, 5)
            expect(k.easing).toBeUndefined()
        })
    })

    it('every keyframe carries overflow-anchor: none when the node is never the anchor', () => {
        const { keyframes } = realize(true)
        expect(keyframes.length).toBeGreaterThan(2)
        expect(keyframes.every((k) => k.overflowAnchor === 'none')).toBe(true)
    })
})
