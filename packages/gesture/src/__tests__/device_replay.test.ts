// @vitest-environment jsdom
/**
 * Recorded traces as tests (G-9.1): the nine device recordings, trimmed to their
 * press windows (`fixtures/device/`), replayed through the real tracker, arena
 * and recognizers as dispatched pointer events with a manual clock. Every
 * expectation is computed here from the fixture rows, independently of the
 * library (see `device.ts`), and the totals are the numbers the data gives.
 *
 * DATA NOTES (where the data differs from the numbers quoted in ARCHITECTURE.md):
 * - The one mouse Pan at slop 6 is the 74.22 px drag (37 moves, 419 ms), not the
 *   4.87 px press: 4.87 < 6, so that press is a Tap (it is the press that a slop
 *   of 3 would turn into a Pan, see the named mutation "mouse slop 3").
 * - The 74 px drag's Tap fails with 'arbitration' (the Pan began at 6 px, before
 *   the Tap's own 10 px), so the 54 mouse presses are 1 Pan + 1 arbitrated Tap +
 *   49 recognized Taps + 4 timeouts.
 * - 39 single-finger touch presses move: 36 end with a pointerup and 3 with the
 *   recorded pointercancel. All 39 begin a Pan at slop 4; 35 begin at their first
 *   move. The largest "extra step beyond the finger's own" at began is 3.612 px
 *   (ARCH: 3.6; median 0 as ARCH; its p90 is 2.59 here, ARCH quotes 0.5).
 * - The two pinch windows: the first finger lifts 25 and 134 ms before the second.
 *   The centroid would jump 130.2 and 92.6 px at the first lift without the shift
 *   (ARCH quotes 132 and 91: the measured half-distances of the last processed
 *   positions, in event order, are 130.24 and 92.63; by timestamp 130.24 and 91.36).
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { LongPress, Pan, Tap } from '../index'
import { PointerTracker } from '../tracker/tracker'
import type { CancelReason, FailReason, GestureEvent } from '../types'
import {
    contractVelocity,
    DEVICE_DIR,
    distance,
    loadManifest,
    loadWindows,
    maxDisplacement,
    type PressWindow,
    pressHistory,
    pressOf,
    replay,
    samplesOf,
} from './device'
import { panModel } from './device_model'
import { installDomCleanup, ManualClock, mount } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

const windows = loadWindows()
const singles = windows.filter((w) => w.presses === 1)
const mouseWindows = singles.filter((w) => w.kind === 'mouse')
const touchWindows = singles.filter((w) => w.kind === 'touch')
const pairWindows = windows.filter((w) => w.presses === 2)
const label = (w: PressWindow) =>
    `${w.file.slice(11, 19)} ${w.file.slice(20, 26)} #${w.index}`

describe('fixtures and manifest (G-9.1)', () => {
    const manifest = loadManifest()

    it('lists the nine recordings, with source, revision and press counts, and every checksum holds', () => {
        expect(manifest.fixtures).toHaveLength(9)
        for (const entry of manifest.fixtures) {
            const text = readFileSync(path.join(DEVICE_DIR, entry.file), 'utf8')
            expect(
                createHash('sha256').update(text).digest('hex'),
                entry.file
            ).toBe(entry.sha256)
            expect(Buffer.byteLength(text), entry.file).toBe(entry.bytes)
            expect(entry.source, entry.file).toMatch(
                /^2026-11-16T09-\d\d-\d\d\.\d{3}Z-[a-z-]+\.json$/
            )
            expect(entry.revision).toBe('a21b36a+g0')
            const body = JSON.parse(text) as {
                source: string
                windows: { presses: number }[]
            }
            expect(body.source).toBe(entry.source)
            expect(body.windows).toHaveLength(entry.windows)
            expect(body.windows.reduce((n, w) => n + w.presses, 0)).toBe(
                entry.presses
            )
        }
    })

    it('has no fixture the manifest does not list, and stays modest in size', () => {
        const files = readdirSync(DEVICE_DIR)
            .filter((f) => f !== 'manifest.json')
            .sort()
        expect(files).toEqual(manifest.fixtures.map((f) => f.file).sort())
        const total = manifest.fixtures.reduce((n, f) => n + f.bytes, 0)
        expect(total).toBeLessThan(300_000)
    })

    it('holds every recorded press: 127 presses in 125 windows', () => {
        expect(manifest.fixtures.reduce((n, f) => n + f.presses, 0)).toBe(127)
        expect(windows).toHaveLength(125)
        const by = (pred: (w: PressWindow) => boolean) =>
            windows.filter(pred).length
        expect(by((w) => w.kind === 'mouse')).toBe(54)
        expect(by((w) => w.kind === 'touch' && w.presses === 1)).toBe(69)
        expect(by((w) => w.presses === 2)).toBe(2)
        expect(by((w) => w.kind === 'pen')).toBe(0)
    })

    it('every touch drag is there: 39 single-finger presses move (36 lifted, 3 pointercancel)', () => {
        const moving = touchWindows.filter((w) => pressOf(w).moves.length > 0)
        expect(moving).toHaveLength(39)
        expect(moving.filter((w) => pressOf(w).end.type === 'u')).toHaveLength(
            36
        )
        const cancels = touchWindows.filter((w) => pressOf(w).end.type === 'c')
        expect(cancels).toHaveLength(3)
        // the recorded cancels carry (0, 0), as iPadOS Safari sends them
        for (const w of cancels)
            expect([pressOf(w).end.x, pressOf(w).end.y]).toEqual([0, 0])
        // 30 touch presses never moved: the taps
        expect(
            touchWindows.filter(
                (w) =>
                    pressOf(w).moves.length === 0 && pressOf(w).end.type === 'u'
            )
        ).toHaveLength(30)
    })

    it('keeps the capture events of the page itself, each at (0, 0)', () => {
        const captureEvents = windows.flatMap((w) =>
            w.events.filter((e) => e.type === 'g' || e.type === 'l')
        )
        expect(captureEvents).toHaveLength(79)
        for (const e of captureEvents) expect([e.x, e.y]).toEqual([0, 0])
    })
})

interface Outcome {
    readonly pan: 'begin' | 'fail-lifted' | 'fail-arbitration' | 'none'
    readonly tap: 'recognized' | 'timeout' | 'arbitration' | 'slop' | 'browser'
}

/**
 * What Pan (6 px mouse) and Tap (10 px, 500 ms) must do with one mouse press, from
 * the data. When one pointermove carries samples past both 6 and 10 px, the member
 * attached first decides (each member sees the whole event in turn): a Pan first
 * begins and excludes the Tap ('arbitration'); a Tap first fails its slop first.
 */
function mouseExpectation(
    window: PressWindow,
    order: 'pan first' | 'tap first'
): Outcome {
    const press = pressOf(window)
    let panAt: number | null = null
    let exceedAt: number | null = null
    let bothInOneEvent = false
    const rows: { x: number; y: number; t: number }[][] =
        press.moves.map(samplesOf)
    if (press.end.type === 'u') rows.push([press.end])
    for (const row of rows) {
        const before = panAt
        for (const s of row) {
            const d = distance(s, press.down)
            if (panAt === null && d >= 6) panAt = s.t
            if (exceedAt === null && d > 10) exceedAt = s.t
        }
        if (before === null && panAt !== null && exceedAt !== null)
            bothInOneEvent = true
    }
    const due = press.down.t + 500
    if (panAt !== null && panAt < due)
        return bothInOneEvent && order === 'tap first'
            ? { pan: 'begin', tap: 'slop' }
            : { pan: 'begin', tap: 'arbitration' }
    if (exceedAt !== null && exceedAt < due)
        return { pan: 'fail-lifted', tap: 'slop' }
    const tap = press.end.t >= due ? 'timeout' : 'recognized'
    // a Tap that recognizes first (attached first) excludes the Pan at the lift; a Pan processed
    // first has already failed with 'lifted' (one terminal each, G-3.2)
    return {
        pan:
            tap === 'recognized' && order === 'tap first'
                ? 'fail-arbitration'
                : 'fail-lifted',
        tap,
    }
}

describe('the 54 mouse presses: one Pan (6 px) and one Tap (10 px) on one element (G-4.1)', () => {
    async function run(order: 'pan first' | 'tap first') {
        const results: {
            window: PressWindow
            pan: string
            tap: string
            down: PointerEvent
            click: boolean
            again: boolean
        }[] = []
        for (const w of mouseWindows) {
            const clock = new ManualClock()
            const el = mount()
            const log = { pan: 'none', tap: 'none' }
            const pan = new Pan({
                onBegin: () => {
                    log.pan = 'begin'
                },
                onFail: (r) => {
                    if (log.pan === 'none') log.pan = `fail-${r}`
                },
            })
            const tap = new Tap({
                timers: clock,
                onRecognize: () => {
                    log.tap = 'recognized'
                },
                onFail: (r) => {
                    log.tap = r
                },
            })
            if (order === 'pan first') {
                pan.attach(el)
                tap.attach(el)
            } else {
                tap.attach(el)
                pan.attach(el)
            }
            const dispatched = replay(w, el, clock)
            const click = (): boolean => {
                const event = new MouseEvent('click', {
                    bubbles: true,
                    cancelable: true,
                    detail: 1,
                })
                el.dispatchEvent(event)
                return event.defaultPrevented
            }
            results.push({
                window: w,
                pan: log.pan,
                tap: log.tap,
                down: dispatched[0]!.event,
                click: click(),
                again: click(),
            })
            pan.attach(null)
            tap.attach(null)
            await Promise.resolve()
            el.remove()
        }
        return results
    }

    for (const order of ['pan first', 'tap first'] as const)
        it(`gives exactly one Pan, 49 Taps and 4 timeouts, press by press (${order})`, async () => {
            const results = await run(order)
            expect(results).toHaveLength(54)
            for (const r of results) {
                const expected = mouseExpectation(r.window, order)
                expect({ pan: r.pan, tap: r.tap }, label(r.window)).toEqual({
                    pan: expected.pan,
                    tap: expected.tap,
                })
            }
            const count = (key: 'pan' | 'tap', value: string) =>
                results.filter((r) => r[key] === value).length
            expect(count('pan', 'begin')).toBe(1)
            expect(count('pan', 'fail-lifted')).toBe(
                order === 'pan first' ? 53 : 4
            )
            expect(count('pan', 'fail-arbitration')).toBe(
                order === 'pan first' ? 0 : 49
            )
            expect(count('tap', 'recognized')).toBe(49)
            expect(count('tap', 'timeout')).toBe(4)
            // the drag's Tap: excluded by the Pan, or (attached first, and one move carrying
            // samples past both 6 and 10 px) failed by its own slop
            expect(
                count('tap', order === 'pan first' ? 'arbitration' : 'slop')
            ).toBe(1)
        })

    it('the Pan is the 74 px drag; the 4.87 px press is a Tap (so a slop of 3 would turn it into a Pan)', async () => {
        const results = await run('pan first')
        const drag = results.find((r) => r.pan === 'begin')!
        const press = pressOf(drag.window)
        expect(press.moves).toHaveLength(37)
        expect(maxDisplacement(press)).toBeCloseTo(74.22, 1)
        const slow = mouseWindows.map(pressOf).filter((p) => {
            const d = maxDisplacement(p)
            return d > 3 && d < 6
        })
        expect(slow).toHaveLength(1)
        expect(maxDisplacement(slow[0]!)).toBeCloseTo(4.87, 2)
        const tapOfSlow = results.find(
            (r) => pressOf(r.window).down === slow[0]!.down
        )!
        expect(tapOfSlow.pan).toBe('fail-lifted')
        expect(tapOfSlow.tap).toBe('recognized')
    })

    it('the four timeouts are the holds of 749 to 855 ms', async () => {
        const results = await run('pan first')
        const holds = results
            .filter((r) => r.tap === 'timeout')
            .map((r) => Math.round(pressOf(r.window).duration))
            .sort((a, b) => a - b)
        expect(holds).toEqual([749, 750, 824, 855])
    })

    it('prevents the default of every mouse pointerdown (a dragging participant), and the click only after the drag', async () => {
        const results = await run('pan first')
        for (const r of results)
            expect(r.down.defaultPrevented, label(r.window)).toBe(true)
        const clicks = results.filter((r) => r.click)
        expect(clicks).toHaveLength(1)
        expect(clicks[0]!.pan).toBe('begin')
        for (const r of results) expect(r.again, label(r.window)).toBe(false)
    })
})

interface PanLog {
    kind: 'begin' | 'change' | 'end' | 'cancel' | 'fail'
    e?: GestureEvent
    reason?: CancelReason | FailReason
}

function panReplay(
    w: PressWindow,
    options: ConstructorParameters<typeof Pan>[0] = {}
) {
    const clock = new ManualClock()
    const el = mount()
    const log: PanLog[] = []
    const pan = new Pan({
        ...options,
        onBegin: (e) => log.push({ kind: 'begin', e }),
        onChange: (e) => log.push({ kind: 'change', e }),
        onEnd: (e) => log.push({ kind: 'end', e }),
        onCancel: (e, reason) => log.push({ kind: 'cancel', e, reason }),
        onFail: (reason) => log.push({ kind: 'fail', reason }),
    })
    pan.attach(el)
    const dispatched = replay(w, el, clock)
    const detach = async () => {
        pan.attach(null)
        await Promise.resolve()
        el.remove()
    }
    return { log, dispatched, detach, el, pan }
}

describe('the 39 single-finger touch drags and their velocities (G-4.1, G-6.1)', () => {
    const SLOP = 4
    const moving = touchWindows.filter((w) => pressOf(w).moves.length > 0)
    const extras: number[] = []
    let beganAtFirstMove = 0

    for (const w of moving)
        it(`${label(w)}: begins at the first sample past ${SLOP} px, never from (0, 0), ends with the contract velocity`, async () => {
            const press = pressOf(w)
            const { log, detach } = panReplay(w)
            // the first move whose samples reach the slop
            const begun = press.moves.findIndex((m) =>
                samplesOf(m).some((s) => distance(s, press.down) >= SLOP)
            )
            expect(begun).toBeGreaterThanOrEqual(0)
            const kinds = log.map((l) => l.kind)
            const after = press.moves.length - begun - 1
            // the lift (G-3.2): an up sample at a new position is delivered through
            // `onChange` before `onEnd`
            const lastMove = press.moves.at(-1)!
            const liftMoved =
                press.end.type === 'u' &&
                (press.end.x !== lastMove.x || press.end.y !== lastMove.y)
            expect(kinds).toEqual([
                'begin',
                ...Array<'change'>(after).fill('change'),
                ...(liftMoved ? (['change'] as const) : []),
                press.end.type === 'u' ? 'end' : 'cancel',
            ])
            // began: the dispatched position of that move, from the press (D-G18)
            const move = press.moves[begun]!
            const began = log[0]!.e!
            expect(began.translation).toEqual({
                x: move.x - press.down.x,
                y: move.y - press.down.y,
            })
            expect(began.travel).toEqual({ x: 0, y: 0 })
            expect(began.time).toBe(move.t)
            expect(began.pointers).toBe(1)
            expect(began.pointerType).toBe('touch')
            // the bound at began (G-4.1): the object's step exceeds the finger's own by < slop
            const previous = begun === 0 ? press.down : press.moves[begun - 1]!
            const own = distance(move, previous)
            const objectStep = Math.hypot(
                began.translation.x,
                began.translation.y
            )
            extras.push(objectStep - own)
            expect(objectStep - own).toBeLessThan(SLOP)
            if (begun === 0) beganAtFirstMove += 1
            // every begin/change carries the contract velocity of the history so far
            const history = pressHistory(
                { ...press, moves: press.moves.slice(0, begun + 1) },
                false
            )
            let expected = contractVelocity(history)
            expect(began.velocity.x).toBeCloseTo(expected.x, 6)
            expect(began.velocity.y).toBeCloseTo(expected.y, 6)
            for (let i = begun + 1; i < press.moves.length; i++) {
                const m = press.moves[i]!
                const change = log[i - begun]!.e!
                expect(change.translation).toEqual({
                    x: m.x - press.down.x,
                    y: m.y - press.down.y,
                })
                // travel: the translation since the recognizing event (G-4.1)
                expect(change.travel).toEqual({
                    x: change.translation.x - began.translation.x,
                    y: change.translation.y - began.translation.y,
                })
                expected = contractVelocity(
                    pressHistory(
                        { ...press, moves: press.moves.slice(0, i + 1) },
                        false
                    )
                )
                expect(change.velocity.x).toBeCloseTo(expected.x, 6)
                expect(change.velocity.y).toBeCloseTo(expected.y, 6)
            }
            const last = log.at(-1)!
            if (press.end.type === 'u') {
                // terminal geometry (G-3.2): onEnd repeats the last delivered geometry
                const before = log.at(-2)!.e!
                expect(last.e!.point).toEqual(before.point)
                expect(last.e!.translation).toEqual(before.translation)
                expect(last.e!.travel).toEqual(before.travel)
                expect(last.e!.pointers).toBe(before.pointers)
                // and the extra change is the lift's own, on the up sample's time
                if (liftMoved) expect(before.time).toBe(press.end.t)
                else expect(before.time).toBeLessThan(press.end.t + 1)
                // onEnd: the up sample is included, translation and release velocity (§6.1)
                const release = contractVelocity(pressHistory(press, true))
                expect(last.e!.translation).toEqual({
                    x: press.end.x - press.down.x,
                    y: press.end.y - press.down.y,
                })
                expect(last.e!.velocity.x).toBeCloseTo(release.x, 6)
                expect(last.e!.velocity.y).toBeCloseTo(release.y, 6)
                expect(last.e!.time).toBe(press.end.t)
            } else {
                // the recorded pointercancel: reason browser, last sample, never the (0, 0) it carries
                const lastMove = press.moves.at(-1)!
                expect(last.reason).toBe('browser')
                expect(last.e!.point).toEqual({ x: lastMove.x, y: lastMove.y })
                expect(last.e!.translation).toEqual({
                    x: lastMove.x - press.down.x,
                    y: lastMove.y - press.down.y,
                })
                expect(last.e!.time).toBe(lastMove.t)
                const velocity = contractVelocity(pressHistory(press, false))
                expect(last.e!.velocity.x).toBeCloseTo(velocity.x, 6)
                expect(last.e!.velocity.y).toBeCloseTo(velocity.y, 6)
                expect(last.e!.point.x).not.toBe(0)
            }
            await detach()
        })

    it('the totals of the data: 39 begin, 35 at their first move, the largest extra step is 3.61 px (< slop)', () => {
        expect(extras).toHaveLength(39)
        expect(beganAtFirstMove).toBe(35)
        const sorted = [...extras].sort((a, b) => a - b)
        expect(sorted.at(-1)!).toBeCloseTo(3.612, 2)
        expect(sorted[Math.floor(sorted.length / 2)]!).toBeCloseTo(0, 6)
        expect(sorted[Math.floor(sorted.length * 0.9)]!).toBeCloseTo(2.59, 1)
    })

    it('never ends a press with lost-capture: the recorded capture events of the page are not the tracker own', async () => {
        const reasons = new Set<string>()
        for (const w of moving) {
            const { log, detach } = panReplay(w)
            for (const l of log) if (l.reason) reasons.add(l.reason)
            await detach()
        }
        expect([...reasons]).toEqual(['browser'])
    })
})

describe('touch presses that never moved or never began, and the holds (G-4.2, G-4.3)', () => {
    it('Pan: 30 taps fail with lifted', async () => {
        let lifted = 0
        for (const w of touchWindows) {
            const press = pressOf(w)
            if (press.moves.length > 0) continue
            const { log, detach } = panReplay(w)
            expect(log, label(w)).toEqual([{ kind: 'fail', reason: 'lifted' }])
            lifted += 1
            await detach()
        }
        expect(lifted).toBe(30)
    })

    it('Tap (10 px, 500 ms): outcome by outcome from the data', async () => {
        const outcomes: Record<string, number> = {}
        for (const w of touchWindows) {
            const press = pressOf(w)
            const clock = new ManualClock()
            const el = mount()
            let outcome = 'none'
            const tap = new Tap({
                timers: clock,
                onRecognize: () => {
                    outcome = 'recognized'
                },
                onFail: (r) => {
                    outcome = r
                },
            })
            tap.attach(el)
            replay(w, el, clock)
            // expectation: the first sample past 10 px before the 500 ms mark is slop; a press
            // that reaches 500 ms times out; else the terminal decides
            const due = press.down.t + 500
            let exceed: number | null = null
            for (const m of press.moves)
                for (const s of samplesOf(m))
                    if (exceed === null && distance(s, press.down) > 10)
                        exceed = s.t
            if (
                press.end.type === 'u' &&
                exceed === null &&
                distance(press.end, press.down) > 10
            )
                exceed = press.end.t
            const expected =
                exceed !== null && exceed < due
                    ? 'slop'
                    : press.end.t >= due
                      ? 'timeout'
                      : press.end.type === 'c'
                        ? 'browser'
                        : 'recognized'
            expect(outcome, label(w)).toBe(expected)
            outcomes[outcome] = (outcomes[outcome] ?? 0) + 1
            tap.attach(null)
            await Promise.resolve()
            el.remove()
        }
        // 28 recognized (the 30 never-moving presses minus the 793 and 950 ms holds), the 3 holds
        // that run out their 500 ms, and 38 that leave the 10 px: 35 drags and the 3 recorded cancels
        expect(outcomes).toEqual(TAP_TOUCH_OUTCOMES)
    })

    it('LongPress (500 ms, 10 px): the three recorded touch holds begin; outcome by outcome from the data', async () => {
        const outcomes: Record<string, number> = {}
        for (const w of touchWindows) {
            const press = pressOf(w)
            const clock = new ManualClock()
            const el = mount()
            const log: string[] = []
            let beganAt = -1
            const lp = new LongPress({
                timers: clock,
                onBegin: (e) => {
                    log.push('begin')
                    beganAt = e.time
                },
                onEnd: () => log.push('end'),
                onCancel: (_e, r) => log.push(`cancel ${r}`),
                onFail: (r) => log.push(`fail ${r}`),
            })
            lp.attach(el)
            replay(w, el, clock)
            const due = press.down.t + 500
            let exceed: number | null = null
            for (const m of press.moves)
                for (const s of samplesOf(m))
                    if (exceed === null && distance(s, press.down) > 10)
                        exceed = s.t
            if (
                press.end.type === 'u' &&
                exceed === null &&
                distance(press.end, press.down) > 10
            )
                exceed = press.end.t
            let expected: string[]
            if (exceed !== null && exceed < due) expected = ['fail slop']
            else if (press.end.t >= due)
                expected = [
                    'begin',
                    press.end.type === 'u' ? 'end' : 'cancel browser',
                ]
            else
                expected = [
                    press.end.type === 'u' ? 'fail lifted' : 'fail browser',
                ]
            expect(log, label(w)).toEqual(expected)
            if (expected[0] === 'begin') expect(beganAt).toBe(due)
            const key = expected.join(' > ')
            outcomes[key] = (outcomes[key] ?? 0) + 1
            lp.attach(null)
            await Promise.resolve()
            el.remove()
        }
        expect(outcomes).toEqual(LONG_PRESS_TOUCH_OUTCOMES)
        // the messages bed's three touch holds (793, 850 and 950 ms)
        const holds = touchWindows
            .filter((w) => w.file.includes('messages'))
            .map((w) => Math.round(pressOf(w).duration))
            .filter((d) => d >= 500)
            .sort((a, b) => a - b)
        expect(holds).toEqual([793, 850, 950])
    })

    it('a recorded touch hold keeps the native menu cancelled while it is live, and releases it', async () => {
        const hold = touchWindows.find(
            (w) =>
                pressOf(w).duration === 950 ||
                Math.round(pressOf(w).duration) === 950
        )!
        const clock = new ManualClock()
        const el = mount()
        const lp = new LongPress({ timers: clock })
        lp.attach(el)
        const menus: boolean[] = []
        replay(hold, el, clock, ({ ev }) => {
            if (ev.type === 'd' || ev.type === 'u') {
                const menu = new Event('contextmenu', {
                    bubbles: true,
                    cancelable: true,
                })
                el.dispatchEvent(menu)
                menus.push(menu.defaultPrevented)
            }
        })
        // down: live (prevented); up: the press ended in the up handler already (released)
        expect(menus).toEqual([true, false])
        lp.attach(null)
        await Promise.resolve()
    })
})

describe('the 3 recorded browser cancels (G-5.7): negative fixtures of ANI_DEV_GESTURE_BROWSER_CANCEL', () => {
    const cancels = touchWindows.filter((w) => pressOf(w).end.type === 'c')

    /** The axis the arena attributes the cancel to: the larger last displacement. */
    const axisOf = (w: PressWindow): 'x' | 'y' => {
        const press = pressOf(w)
        const last = press.moves.at(-1)!
        return Math.abs(last.x - press.down.x) >=
            Math.abs(last.y - press.down.y)
            ? 'x'
            : 'y'
    }

    it('there are three, each ended with the browser reason from its last real sample', async () => {
        expect(cancels).toHaveLength(3)
        for (const w of cancels) {
            const press = pressOf(w)
            const { log, detach } = panReplay(w)
            expect(log.at(-1)).toMatchObject({
                kind: 'cancel',
                reason: 'browser',
            })
            expect(log.at(-1)!.e!.point).toEqual({
                x: press.moves.at(-1)!.x,
                y: press.moves.at(-1)!.y,
            })
            await detach()
        }
        // data: two moved mostly vertically (-17.5 and -33.5 px), one mostly horizontally (13 vs -10.5)
        expect(cancels.map(axisOf)).toEqual(['y', 'x', 'y'])
    })

    it('a Pan that does not reserve the cancelled axis reports nothing; one that does reports with the moved distance', async () => {
        // axis 'x' derives pan-y (the browser keeps y); axis 'y' derives pan-x (the browser keeps x)
        for (const [axis, reserved] of [
            ['x', 'x'],
            ['y', 'y'],
        ] as const)
            for (const w of cancels) {
                const reports: {
                    code: string
                    detail: Record<string, unknown>
                }[] = []
                PointerTracker.for(document).setDiagnostic((code, detail) =>
                    reports.push({ code, detail })
                )
                const clock = new ManualClock()
                const el = mount()
                const pan = new Pan({ axis })
                pan.attach(el)
                replay(w, el, clock)
                const browser = reports.filter(
                    (r) => r.code === 'ANI_DEV_GESTURE_BROWSER_CANCEL'
                )
                const press = pressOf(w)
                const last = press.moves.at(-1)!
                if (axisOf(w) === reserved) {
                    expect(browser, `${label(w)} axis ${axis}`).toHaveLength(1)
                    expect(browser[0]!.detail.movedPx).toBeCloseTo(
                        Math.hypot(
                            last.x - press.down.x,
                            last.y - press.down.y
                        ),
                        9
                    )
                } else expect(browser, `${label(w)} axis ${axis}`).toEqual([])
                pan.attach(null)
                await Promise.resolve()
                el.remove()
                PointerTracker.for(document).setDiagnostic(null)
            }
    })

    it('a Tap or a LongPress (never dragging) reports nothing for any of the three', async () => {
        for (const w of cancels) {
            const reports: string[] = []
            PointerTracker.for(document).setDiagnostic((code) =>
                reports.push(code)
            )
            const clock = new ManualClock()
            const el = mount()
            const tap = new Tap({ timers: clock })
            const lp = new LongPress({ timers: clock })
            tap.attach(el)
            lp.attach(el)
            replay(w, el, clock)
            expect(
                reports.filter((c) => c === 'ANI_DEV_GESTURE_BROWSER_CANCEL')
            ).toEqual([])
            tap.attach(null)
            lp.attach(null)
            await Promise.resolve()
            el.remove()
            PointerTracker.for(document).setDiagnostic(null)
        }
    })
})

describe('the two pinch windows: a Pan through a finger joining and lifting (G-2.5)', () => {
    it('there are two, each two fingers with the first finger lifting before the second', () => {
        expect(pairWindows).toHaveLength(2)
        for (const w of pairWindows) {
            const ups = w.events.filter((e) => e.type === 'u')
            const downs = w.events.filter((e) => e.type === 'd')
            expect(downs).toHaveLength(2)
            expect(ups).toHaveLength(2)
            expect(ups[0]!.id).not.toBe(ups[1]!.id)
        }
        expect(
            pairWindows.map((w) => {
                const ups = w.events.filter((e) => e.type === 'u')
                return ups[1]!.t - ups[0]!.t
            })
        ).toEqual([25, 134])
    })

    for (const [n, w] of pairWindows.entries())
        it(`window ${n + 1}: translation, travel and velocity equal the re-anchoring model at every event, and never jump`, async () => {
            const model = panModel(w.events, 4)
            const { log, detach } = panReplay(w)
            const kinds = log.map((l) => l.kind)
            expect(kinds).toEqual(model.events.map((e) => e.kind))
            expect(model.events.length).toBeGreaterThan(20)
            for (const [i, expected] of model.events.entries()) {
                const got = log[i]!.e!
                expect(got.translation.x, `event ${i}`).toBeCloseTo(
                    expected.translation.x,
                    9
                )
                expect(got.translation.y, `event ${i}`).toBeCloseTo(
                    expected.translation.y,
                    9
                )
                expect(got.translation.x - got.travel.x).toBeCloseTo(
                    model.start.x,
                    9
                )
                expect(got.translation.y - got.travel.y).toBeCloseTo(
                    model.start.y,
                    9
                )
                expect(got.velocity.x, `event ${i}`).toBeCloseTo(
                    expected.velocity.x,
                    6
                )
                expect(got.velocity.y, `event ${i}`).toBeCloseTo(
                    expected.velocity.y,
                    6
                )
                expect(got.pointers).toBe(expected.pointers)
            }
            // continuity, stated without the model: a move changes the translation by at most
            // the moving finger's own displacement (the centroid moves by it divided by the
            // finger count); a jump at a join or a lift would be half the fingers' distance
            for (let i = 1; i < model.events.length; i++) {
                const step = Math.hypot(
                    log[i]!.e!.translation.x - log[i - 1]!.e!.translation.x,
                    log[i]!.e!.translation.y - log[i - 1]!.e!.translation.y
                )
                expect(step, `event ${i}`).toBeLessThanOrEqual(
                    model.events[i]!.ownDisplacement + 1e-9
                )
            }
            // what the shift removes: the centroid jump at the first finger's lift
            expect(model.liftJump).toBeCloseTo(n === 0 ? 130.24 : 92.63, 1)
            const maxStep = Math.max(
                ...model.events
                    .slice(1)
                    .map((e, i) =>
                        Math.hypot(
                            e.translation.x - model.events[i]!.translation.x,
                            e.translation.y - model.events[i]!.translation.y
                        )
                    )
            )
            // named mutation "delete the re-anchoring shift": the translation would step by
            // liftJump (>= 90 px) at the event after the lift; the largest honest step is far less
            expect(maxStep).toBeLessThan(model.liftJump / 2)
            // the last event is the final lift
            expect(kinds.at(-1)).toBe('end')
            await detach()
        })
})

// What the data gives (derived with the replay above; each also asserted press by press).
const TAP_TOUCH_OUTCOMES: Record<string, number> = {
    recognized: 28,
    slop: 38,
    timeout: 3,
}

const LONG_PRESS_TOUCH_OUTCOMES: Record<string, number> = {
    'fail slop': 38,
    'fail lifted': 28,
    'begin > end': 3,
}
