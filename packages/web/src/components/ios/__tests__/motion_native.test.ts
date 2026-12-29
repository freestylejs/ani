// @vitest-environment jsdom
import { createClock } from '@freestylejs/ani-core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    eased,
    type FakeAnimation,
    WaapiFake,
} from '../../../../../core/src/__tests__/support/waapi_fake'
import { compare, pack, readGolden } from './motion_golden'
import { type Page, playOn, SCENARIOS, told } from './motion_traces'

/**
 * On the page's own time the beds hand their motions to the browser, which
 * plays them by itself. What it then shows in every frame at 120 Hz is what
 * the engines of before drew, and what it can move on another thread shares
 * no animation with what it cannot.
 */

/** What the elements show of a style they have none of. */
const BENEATH: Readonly<Record<string, string>> = {
    opacity: '1',
    transform: 'none',
    clipPath: 'none',
    filter: 'none',
    visibility: 'visible',
}
const NUMBER = /-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/g

/** What a browser shows between two values of a style: numbers go over, words turn at half. */
function between(from: string, to: string, p: number): string {
    if (from.replace(NUMBER, '#') !== to.replace(NUMBER, '#'))
        return p < 0.5 ? from : to
    const ends = to.match(NUMBER) ?? []
    let i = 0
    return from.replace(NUMBER, (number) =>
        String(Number(number) + (Number(ends[i++]) - Number(number)) * p)
    )
}

/** A page that plays animations by itself. */
function browserPage(reducedMotion: boolean): Page & { waapi: WaapiFake } {
    const waapi = new WaapiFake()
    waapi.install()
    // the engine makes its animations itself, on elements that can have some
    Object.defineProperty(Element.prototype, 'animate', {
        configurable: true,
        value: () => undefined,
    })
    vi.stubGlobal('getComputedStyle', () => ({
        ...BENEATH,
        getPropertyValue: () => '',
    }))
    const alarms: { at: number; run: () => void }[] = []
    vi.stubGlobal('setTimeout', (run: () => void, ms = 0) => {
        const alarm = { at: waapi.now + ms, run }
        alarms.push(alarm)
        return alarm
    })
    vi.stubGlobal('clearTimeout', (alarm: unknown) => {
        const at = alarms.indexOf(alarm as (typeof alarms)[number])
        if (at >= 0) alarms.splice(at, 1)
    })
    return {
        waapi,
        clock: createClock({ reducedMotion }),
        async frame(ms) {
            const until = waapi.now + ms
            for (;;) {
                alarms.sort((a, b) => a.at - b.at)
                if (!alarms[0] || alarms[0].at > until) break
                const { at, run } = alarms.shift()!
                waapi.advance(Math.max(0, at - waapi.now))
                run()
                await told()
            }
            waapi.advance(until - waapi.now)
            waapi.frame()
            waapi.resolvePending()
        },
        show() {
            waapi.frame()
            waapi.resolvePending()
        },
        over(element) {
            const shown: Record<string, string> = {}
            for (const animation of waapi.live())
                if (animation.effect.target === element)
                    Object.assign(shown, sampled(animation))
            return shown
        },
    }
}

function sampled({ currentTime, duration, keyframes }: FakeAnimation) {
    const at = Math.min(1, Math.max(0, (currentTime ?? 0) / duration))
    let i = 0
    while (i < keyframes.length - 2 && keyframes[i + 1]!.offset! <= at) i++
    const from = keyframes[i]!
    const to = keyframes[i + 1]!
    const span = to.offset! - from.offset!
    const p = eased(from.easing, span === 0 ? 1 : (at - from.offset!) / span)
    const shown: Record<string, string> = {}
    for (const name in from)
        if (!/^(offset|easing|composite)$/.test(name))
            shown[name] = between(
                String(from[name]),
                String(to[name]),
                p
            ).replace('initial', '')
    return shown
}

const golden = readGolden()
const ACCELERATED = /^(transform|opacity)$/
/** The styles an animation moves; one that only stands goes along with any. */
const moved = ({ keyframes }: FakeAnimation) =>
    Object.keys(keyframes[0]!).filter(
        (name) =>
            !/^(offset|easing|composite)$/.test(name) &&
            keyframes.some((frame) => frame[name] !== keyframes[0]![name])
    )

describe('the beds played by the browser', () => {
    let page: ReturnType<typeof browserPage>
    beforeEach(() => {
        playOn((reducedMotion) => {
            page = browserPage(reducedMotion)
            return page
        })
    })
    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
        Reflect.deleteProperty(Element.prototype, 'animate')
    })

    it.each(Object.keys(SCENARIOS))('%s', async (name) => {
        const { values, off } = compare(
            golden[name]!,
            pack(await SCENARIOS[name]!()),
            BENEATH
        )
        expect(off.filter(({ apart }) => apart > 1.001).slice(0, 5)).toEqual([])
        expect(values).toBeGreaterThan(100)

        const { animations } = page.waapi
        // the island's outline is no style, and a pointer never stops
        expect(animations.length > 0).toBe(!/^(island|pointer)/.test(name))
        for (const animation of animations) {
            const kinds = moved(animation).map((style) =>
                ACCELERATED.test(style)
            )
            expect(new Set(kinds).size).toBeLessThan(2)
        }
    })
})
