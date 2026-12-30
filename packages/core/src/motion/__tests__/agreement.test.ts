/**
 * The same random motions twice, frame by frame: a value and what the engines
 * before it (`follow` and `rafTimeline` of Ani 2) drew, as recorded.json holds
 * it, a list and its items as values of their own, and the browser's drawing
 * and the frame clock's.
 */
import { describe, expect, it } from 'vitest'
import { announceSeeds, propertyRuns } from '~/__tests__/property/helpers'
import { ani, type Motion, type Playback, type Timeline } from '..'
import { type Box, bench, box, curve, drawn, host, live, near } from './kit'
import recorded from './recorded.json'

const RUNS = propertyRuns(100)
announceSeeds('motion_agreement', 1, RUNS)
const FRAMES = 60
/** A frame in ms that ends at no instant a motion is written for: there a jump is drawn, or not yet. */
const BETWEEN = 10.013

/** Numbers from 0 to 1 that look random, the same for the same seed. */
function random(seed: number) {
    let state = seed * 7919 + 5
    const next = () => {
        state = (state * 1664525 + 1013904223) >>> 0
        return state / 2 ** 32
    }
    return {
        next,
        upTo: (limit: number) => Math.round(next() * limit * 1000) / 1000,
        whole: (limit: number) => Math.floor(next() * limit),
        pick: <T>(list: readonly T[]) =>
            list[Math.floor(next() * list.length)]!,
        chance: (share: number) => next() < share,
    }
}
type Random = ReturnType<typeof random>

type Values = { translateX: number; scale: number; opacity: number }
const START: Values = { translateX: 0, scale: 1, opacity: 0 }
const KEYS = ['translateX', 'scale', 'opacity'] as const
const REACH: Values = { translateX: 400, scale: 2, opacity: 1 }
/** How far the browser may draw from the value: what a curve is fitted within, and what is rounded. */
const DRAWN: Values = { translateX: 0.2, scale: 0.002, opacity: 0.002 }

/** A value as a browser draws it: an opacity ends at 0 and at 1. */
const taken = (values: Values, key: keyof Values): number =>
    key === 'opacity' ? Math.min(1, Math.max(0, values.opacity)) : values[key]

function shownOn(element: Box): Values {
    const [translateX, scale] = drawn(element, 'transform')
    const [opacity] = drawn(element, 'opacity')
    return { translateX: translateX!, scale: scale!, opacity: opacity! }
}

const EASES = ['linear', 'ease', 'in', 'out', 'inOut'] as const

function target(r: Random): Partial<Values> {
    const to: Partial<Values> = {}
    for (const key of KEYS) if (r.chance(0.5)) to[key] = r.upTo(REACH[key])
    return Object.keys(to).length > 0 ? to : { translateX: r.upTo(400) }
}

/** A motion of the things Ani 2 could say. */
function plain(r: Random, depth: number): Motion<Values> {
    const kind = r.next()
    if (depth === 0 || kind < 0.4) {
        const to = target(r)
        const duration = 0.05 + r.upTo(0.5)
        return ani.to(
            to,
            curve({ duration, ease: r.pick(EASES) })
        ) as Motion<Values>
    }
    const parts = Array.from({ length: 2 + r.whole(2) }, () =>
        plain(r, depth - 1)
    )
    if (kind < 0.65) return ani.sequence(parts)
    if (kind < 0.8) return ani.stagger(parts, r.upTo(0.2))
    if (kind < 0.9) return ani.delay(r.upTo(0.3), parts[0]!)
    return ani.loop(parts[0]!, 1 + r.whole(3))
}

function motion(r: Random, depth: number): Motion<Values> {
    const how = r.chance(0.5)
        ? ani.spring({
              duration: 0.1 + r.upTo(0.6),
              bounce: r.upTo(1.2) - 0.6,
          })
        : curve({ duration: 0.05 + r.upTo(0.6), ease: r.pick(EASES) })
    const step = () => ani.to(target(r), how) as Motion<Values>
    const kind = r.next()
    if (depth === 0 || kind < 0.4) return step()
    if (kind < 0.6)
        return ani.sequence([motion(r, depth - 1), motion(r, depth - 1)])
    if (kind < 0.7)
        return ani.sequence([step(), ani.set(target(r)), ani.delay(0.1)])
    if (kind < 0.85)
        return ani.parallel([motion(r, depth - 1), ani.delay(0.05, step())])
    return ani.loop(step(), 2)
}

const each = (what: (seed: number) => void) => {
    for (let seed = 1; seed <= RUNS; seed++) what(seed)
}

/** The recorded frames of one seed: every tenth is there. */
const shownAt = (frame: number) => (frame % 10 === 9 ? (frame - 9) / 10 : -1)
const known = (
    rows: readonly number[][],
    what: (seed: number, row: readonly number[]) => void
) =>
    rows.forEach((row, at) => {
        what(at + 1, row)
    })

describe('the same motion', () => {
    it('is the one follow() made, retargeted at random', () => {
        known(recorded.follow, (seed, row) => {
            const r = random(seed)
            const b = bench()
            const now = ani.value(START, { clock: b.clock })
            for (let i = 0; i < FRAMES; i++) {
                if (r.chance(0.15)) now.to(target(r))
                b.run(0.01)
                const at = shownAt(i)
                if (at >= 0)
                    KEYS.forEach((key, k) => {
                        const n = (at * KEYS.length + k) * 2
                        near(now.value[key], row[n]!, 1e-9)
                        near(now.velocity[key], row[n + 1]!, 1e-6)
                    })
            }
        })
    })

    it('is the one follow() made when a finger let go of it', () => {
        const first: number[] = []
        recorded.release.forEach((row, k) => {
            const b = bench()
            const spring = ani.spring({ duration: 0.5, bounce: 0 })
            const now = ani.value(
                { x: 0 },
                { clock: b.clock, transition: spring }
            )
            // something else keeps the page drawing
            ani.value({ x: 0 }, { clock: b.clock }).to(ani.delay(9))
            b.run(0.05)
            now.set({ x: 1 })
            b.wait([0, 4, 9][k]!)
            now.to({ x: 100 }, { velocity: { x: 500 } })
            for (const x of row) {
                b.run(0.01)
                near(now.value.x, x, 1e-9)
            }
            first.push(row[0]!)
        })
        // from when the value was set, not from when it was let go
        expect(first[1]).toBeGreaterThan(first[0]!)
    })

    it('is the one rafTimeline() made, held, sought and scrubbed at random', () => {
        known(recorded.timeline, (seed, [duration, ...row]) => {
            const r = random(seed)
            const now = plain(r, 3)
            const b = bench()
            const value = ani.value(START, { clock: b.clock })
            const is = value.timeline(ani.sequence([ani.set(START), now]))
            near(is.duration, duration!, 1e-9)
            is.play()
            let driven = false
            let progress = 0
            for (let i = 0; i < FRAMES; i++) {
                const act = r.next()
                if (act < 0.03) {
                    is.pause()
                    driven = false
                } else if (act < 0.06 && !driven) {
                    const time = r.next() * duration!
                    is.pause()
                    is.seek(time)
                } else if (act < 0.08) {
                    progress = r.next()
                    driven = true
                    is.scrub(() => progress)
                }
                b.run(0.01)
                const at = shownAt(i)
                if (at >= 0)
                    KEYS.forEach((key, k) => {
                        near(value.value[key], row[at * KEYS.length + k]!, 1e-9)
                    })
            }
        })
    })

    it('moves a list as it moves each item by itself', () => {
        each((seed) => {
            const r = random(seed)
            const b = bench()
            const count = 2 + r.whole(4)
            const list = ani.list(START, { clock: b.clock, count })
            const items = Array.from({ length: count }, () =>
                ani.value(START, { clock: b.clock })
            )
            const boxes = items.map(() => [box(), box()] as const)
            list.bind(boxes.map(([one]) => one))
            items.forEach((item, i) => {
                item.bind(boxes[i]![1])
            })
            for (let i = 0; i < FRAMES; i++) {
                const act = r.next()
                const at = r.whole(count)
                if (act < 0.06) {
                    const to = motion(r, 1)
                    const offset = r.upTo(0.1)
                    list.to(ani.stagger(to, offset))
                    items.forEach((item, k) => {
                        item.to(ani.delay(offset * k, to))
                    })
                } else if (act < 0.1) {
                    const to = motion(r, 1)
                    list.at(at).to(to)
                    items[at]!.to(to)
                } else if (act < 0.12) {
                    list.stop()
                    for (const item of items) item.stop()
                } else if (act < 0.14) {
                    const to = target(r)
                    list.set(to)
                    for (const item of items) item.set(to)
                }
                b.run(0.01)
                items.forEach((item, k) => {
                    for (const key of KEYS)
                        near(list.value[k]![key], item.value[key], 1e-9)
                    const [mine, its] = boxes[k]!
                    expect(mine.style).toEqual(its.style)
                })
            }
        })
    })

    it('is drawn by the browser as by the frame clock', () => {
        each((seed) => {
            const r = random(seed)
            const page = host()
            const b = bench()
            const element = box()
            const native = ani.value(START, { engine: page.engine })
            const frames = ani.value(START, { clock: b.clock })
            native.bind(element)
            const lines: [Playback, Timeline][] = []
            for (let i = 0; i < FRAMES; i++) {
                const act = r.next()
                const line = lines.at(-1)
                if (i === 0 || act < 0.06) {
                    const to = motion(r, 2)
                    lines.push([native.to(to), frames.to(to)])
                } else if (act < 0.08) {
                    line![0].pause()
                    line![1].pause()
                } else if (act < 0.1) {
                    const time = r.next() * line![1].duration
                    line![0].seek(time)
                    line![1].seek(time)
                } else if (act < 0.12) {
                    line![0].play()
                    line![1].play()
                }
                page.pass(BETWEEN)
                b.run(BETWEEN / 1000, BETWEEN)
                const seen = shownOn(element)
                for (const key of KEYS) {
                    near(native.value[key], frames.value[key], 1e-7)
                    near(taken(seen, key), taken(frames.value, key), DRAWN[key])
                }
                expect(lines.map(([one]) => one.status)).toEqual(
                    lines.map(([, one]) => one.status)
                )
            }
            native.dispose()
            expect(live(element)).toBe(0)
        })
    })

    it('is drawn by the browser item by item, and nothing is left behind', () => {
        each((seed) => {
            const r = random(seed)
            const page = host()
            const count = 1 + r.whole(4)
            const list = ani.list(START, { engine: page.engine })
            const boxes = Array.from({ length: count }, box)
            list.bind(boxes)
            const lines: Playback[] = []
            for (let i = 0; i < FRAMES; i++) {
                const act = r.next()
                const at = r.whole(count)
                const line = r.pick(lines)
                if (i === 0 || act < 0.05)
                    lines.push(list.to(ani.stagger(motion(r, 2), r.upTo(0.1))))
                else if (act < 0.1) lines.push(list.at(at).to(motion(r, 2)))
                else if (act < 0.12) line.pause()
                else if (act < 0.14) line.play()
                else if (act < 0.16) line.seek(r.upTo(1))
                else if (act < 0.17) line.finish()
                else if (act < 0.18) list.stop()
                else if (act < 0.2) list.at(at).set(target(r))
                // now and then the page is busy
                if (r.chance(0.1)) page.block(40)
                page.pass(BETWEEN)
                boxes.forEach((element, k) => {
                    const seen = shownOn(element)
                    const value = list.value[k]!
                    for (const key of KEYS)
                        near(taken(seen, key), taken(value, key), DRAWN[key])
                })
                if (list.status === 'IDLE')
                    for (const element of boxes) expect(live(element)).toBe(0)
            }
            page.pass(9000)
            for (const { status } of lines) expect(status).not.toBe('PLAYING')
            list.dispose()
        })
    })
})
