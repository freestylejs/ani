/** A clock turned by hand, elements that remember, and a browser that plays what it is given. */
import { afterEach, expect, vi } from 'vitest'
import { type FakeAnimation, WaapiFake } from '~/__tests__/support/waapi_fake'
import { isAniError } from '~/error'
import { type CreateClockOptions, createClock } from '~/loop'
import { physics } from '~/physics'
import { ani } from '..'
import { isFields, Node, SELF } from '../node'

afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    browser = null
})

/* ── a clock turned by hand ── */

export function bench(options: CreateClockOptions = {}) {
    let now = 1000
    let next = 1
    const frames = new Map<number, (time: number) => void>()
    const clock = createClock({
        requestFrame: (frame) => {
            frames.set(next, frame)
            return next++
        },
        cancelFrame: (id) => void frames.delete(id as number),
        now: () => now,
        reducedMotion: false,
        ...options,
    })
    return {
        clock,
        /** Turns the clock for `seconds`, a frame every `step` ms. */
        run(seconds: number, step = 10) {
            for (let i = 0; i < Math.round((seconds * 1000) / step); i++) {
                now += step
                const due = [...frames.values()]
                frames.clear()
                for (const frame of due) frame(now)
            }
        },
        /** Lets `ms` pass, and no frame. */
        wait(ms: number) {
            now += ms
        },
        get idle() {
            return clock.size === 0
        },
    }
}

export const { spring: springOf, curve } = ani
/** Straight, in `duration` seconds. */
export const line = (duration: number) => curve({ duration, ease: 'linear' })
/** One turn a second, for ever. */
export const turn = () =>
    ani.loop(ani.sequence([ani.set({ x: 0 }), ani.to({ x: 360 }, line(1))]))
/** Where a spring is after `t` seconds, `x0` away from its target. */
export const spring = (
    t: number,
    x0: number,
    v0 = 0,
    options = { duration: 0.5, bounce: 0 }
) => physics.spring(options).at(t, x0, v0)

export const closed = { height: 80, r: 12 }
export const open = ani.sequence([
    { height: 400 },
    ani.to({ r: 0 }, curve({ duration: 0.2, ease: 'out' })),
])

/** Where a motion leaves the keys it names. */
function endOf(motion: unknown): Record<string, unknown> {
    const end: Record<string, unknown> = {}
    const walk = (one: unknown, key: string): void => {
        if (one instanceof Node) {
            if (one.kind === 'delay') return
            if (Array.isArray(one.body))
                for (const child of one.body) walk(child, key)
            else walk(one.body, key)
        } else if (isFields(one)) for (const name in one) walk(one[name], name)
        else end[key] = one
    }
    walk(motion, SELF)
    return end
}

/** A value that has what an entrance and an exit move. */
export const presence = (
    motions: { initial?: object; enter: unknown; exit: unknown },
    clock: ReturnType<typeof createClock>
): any =>
    ani.value(
        {
            ...endOf(motions.enter),
            ...endOf(motions.exit),
            ...motions.initial,
        } as Record<string, number>,
        { clock }
    )

/* ── what is asked ── */

export function near(x: number, y: number, within = 1e-6): void {
    expect(Math.abs(x - y), `${x} is not ${y}`).toBeLessThanOrEqual(within)
}

/** The same as data: -0 is 0, and a key that is `undefined` is none. */
export function is(x: unknown, y: unknown): void {
    expect(JSON.stringify(x)).toBe(JSON.stringify(y))
}

/** Expects a coded error, and gives its message. */
export function code(run: () => unknown, expected: string): string {
    try {
        run()
    } catch (error) {
        if (!isAniError(error)) throw error
        expect(error.code).toBe(expected)
        return error.message
    }
    throw Error(`expected ${expected}`)
}

export const later = () => new Promise((resolve) => setTimeout(resolve))

/** How a promise ended, or that it did not yet. */
export async function settled(promise: Promise<unknown>): Promise<unknown> {
    let result: unknown = 'pending'
    void promise.then((value) => {
        result = value
    })
    await later()
    return result
}

/** From now on, the errors told as uncaught are kept here. */
export function uncaught(): unknown[] {
    const errors: unknown[] = []
    vi.stubGlobal('queueMicrotask', (task: () => void) => {
        void Promise.resolve()
            .then(task)
            .catch((error) => errors.push(error))
    })
    return errors
}

/* ── a browser ── */

interface Browser {
    /** It asks for no frame. */
    hidden: boolean
    readonly waapi: WaapiFake
    readonly alarms: { at: number; run: () => void }[]
}
let browser: Browser | null = null

/** Plays the frames that wait. */
function flush(): void {
    if (browser === null || browser.hidden) return
    const { waapi } = browser
    for (let i = 0; i < 4 && waapi.pendingFrames > 0; i++) {
        waapi.frame()
        waapi.resolvePending()
    }
}

/** A page whose time passes when it is told to. */
export function host({ copies = false } = {}) {
    const waapi = new WaapiFake()
    // its effects are the browser's own: one may be made of another
    waapi.copies = copies
    waapi.install()
    const alarms: Browser['alarms'] = []
    const page: Browser = { waapi, alarms, hidden: false }
    browser = page
    const { setTimeout: set, clearTimeout: clear } = globalThis
    vi.stubGlobal('setTimeout', (run: () => void, ms?: number) => {
        // the tests' own waits are real ones
        if (typeof ms !== 'number') return set(run)
        const alarm = { at: waapi.now + ms, run }
        alarms.push(alarm)
        return alarm
    })
    vi.stubGlobal('clearTimeout', (alarm: unknown) => {
        const at = alarms.indexOf(alarm as (typeof alarms)[number])
        if (at >= 0) alarms.splice(at, 1)
        else clear(alarm as ReturnType<typeof setTimeout>)
    })
    return {
        engine: ani.browser,
        /** How many effects were made, copies included. */
        get effects() {
            return waapi.effects
        },
        /** Lets `ms` pass, waking whoever asked to be. */
        pass(ms: number) {
            flush()
            const until = waapi.now + ms
            for (;;) {
                alarms.sort((a, b) => a.at - b.at)
                const alarm = alarms[0]
                if (alarm === undefined || alarm.at > until + 1e-9) break
                alarms.shift()
                waapi.advance(Math.max(0, alarm.at - waapi.now))
                alarm.run()
                flush()
            }
            waapi.advance(until - waapi.now)
        },
        /** One frame, and the browser has not started what it was given. */
        frame() {
            waapi.frame()
        },
        /** Lets `ms` pass and draws one frame; the browser starts nothing by itself. */
        step(ms: number) {
            waapi.advance(ms)
            waapi.frame()
        },
        /** Lets `ms` pass while the page is busy. */
        block(ms: number) {
            waapi.advance(ms)
            flush()
        },
        /** Draws no frame any more. */
        hide() {
            page.hidden = true
        },
        get waiting() {
            return alarms.length
        },
    }
}

/** What was once asked of the browser for an element. */
export interface Played {
    readonly frames: Keyframe[]
    readonly duration: number
    readonly iterations: number | undefined
    readonly options: KeyframeEffectOptions
    readonly live: boolean
}

export interface Box {
    readonly style: any
    readonly runs: Played[]
    animate(): void
}

/** An element: its styles are text, as a browser keeps them. */
export function box(): Box {
    const kept: Record<string, string> = {}
    const style = new Proxy(kept, {
        set: (target, name, value) => {
            target[String(name)] = String(value)
            return true
        },
    })
    Object.defineProperty(kept, 'setProperty', {
        value: (name: string, value: string) => {
            kept[name] = value
        },
    })
    Object.defineProperty(kept, 'getPropertyValue', {
        value: (name: string) => kept[name] ?? '',
    })
    const element: Box = {
        style,
        get runs() {
            return animationsOf(element).map((animation) => ({
                frames: animation.keyframes,
                duration: animation.duration,
                iterations: animation.effect.options.iterations,
                options: animation.effect.options,
                live: animation.playState !== 'idle',
            }))
        },
        animate: () => undefined,
    }
    return element
}

const animationsOf = (element: unknown): FakeAnimation[] =>
    browser?.waapi.animations.filter(
        ({ effect }) => effect.target === element
    ) ?? []

/** How many animations draw an element, once the next frame is there. */
export function live(element: Box): number {
    flush()
    return element.runs.filter((run) => run.live).length
}

/** The numbers an element shows of a style now, whoever draws it. */
export function drawn(element: Box, name: string): number[] {
    flush()
    let shown = numbers(element.style[name])
    for (const animation of animationsOf(element)) {
        const { startTime, effect, keyframes, playState } = animation
        if (playState === 'idle' || startTime === null) continue
        // another animation of the element draws that one
        if (!(name in keyframes[0]!)) continue
        const {
            delay = 0,
            duration,
            endDelay = 0,
            iterations = 1,
            fill,
            easing = 'linear',
        } = effect.options
        const length = duration as number
        const time = browser!.waapi.now - startTime - delay
        if (time < 0 && fill !== 'both' && fill !== 'backwards') continue
        // an end delay less than 0 cuts it short there
        const active = length * iterations + Math.min(0, endDelay)
        if (time > active && fill !== 'both' && fill !== 'forwards') continue
        const turns = Math.min(
            iterations,
            Math.max(0, Math.min(time, active) / length)
        )
        // the effect's own easing first, then each keyframe's
        shown = between(
            keyframes,
            name,
            eased(easing, iterations === 1 ? turns : turns % 1)
        )
    }
    return shown
}

function between(frames: Keyframe[], name: string, progress: number): number[] {
    let i = 0
    while (i < frames.length - 2 && frames[i + 1]!.offset! <= progress) i++
    const from = frames[i]!
    const to = frames[i + 1]!
    const span = to.offset! - from.offset!
    const u = span === 0 ? 1 : (progress - from.offset!) / span
    const p = eased(from.easing ?? 'linear', u)
    const end = numbers(to[name])
    return numbers(from[name]).map((x, k) => x + (end[k]! - x) * p)
}

const numbers = (text: unknown): number[] =>
    (String(text ?? '').match(/-?\d*\.?\d+(e-?\d+)?/g) ?? []).map(Number)

const NAMED: Record<string, number[]> = {
    ease: [0.25, 0.1, 0.25, 1],
    'ease-in': [0.42, 0, 1, 1],
    'ease-out': [0, 0, 0.58, 1],
    'ease-in-out': [0.42, 0, 0.58, 1],
}

/** A CSS easing at `x`, by halving. */
function eased(easing: string, x: number): number {
    if (easing === 'linear') return x
    if (easing.startsWith('linear(')) return linearAt(easing, x)
    const [x1, y1, x2, y2] =
        NAMED[easing] ?? numbers(easing.slice('cubic-bezier'.length))
    const at = (u: number, a: number, b: number) =>
        3 * u * (1 - u) ** 2 * a + 3 * u * u * (1 - u) * b + u ** 3
    let low = 0
    let high = 1
    for (let i = 0; i < 60; i++) {
        const middle = (low + high) / 2
        if (at(middle, x1!, x2!) < x) low = middle
        else high = middle
    }
    return at((low + high) / 2, y1!, y2!)
}

/** CSS `linear()` at `x`: its points, each at the percent it names or spread between those that do. */
function linearAt(easing: string, x: number): number {
    const points = easing
        .slice('linear('.length, -1)
        .split(',')
        .map((point) => {
            const [output, percent] = point.trim().split(/\s+/)
            return {
                y: Number(output),
                x:
                    percent === undefined
                        ? Number.NaN
                        : Number.parseFloat(percent) / 100,
            }
        })
    points[0]!.x = Number.isNaN(points[0]!.x) ? 0 : points[0]!.x
    const last = points.at(-1)!
    last.x = Number.isNaN(last.x) ? 1 : last.x
    // those that name none are spread evenly between those that do
    for (let i = 1; i < points.length - 1; i++) {
        if (!Number.isNaN(points[i]!.x)) continue
        let j = i
        while (Number.isNaN(points[j]!.x)) j++
        const from = points[i - 1]!.x
        for (let k = i; k < j; k++)
            points[k]!.x =
                from + ((points[j]!.x - from) * (k - i + 1)) / (j - i + 1)
    }
    if (x <= points[0]!.x) return points[0]!.y
    for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!
        const b = points[i]!
        if (x <= b.x)
            return b.x === a.x
                ? b.y
                : a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x)
    }
    return last.y
}
