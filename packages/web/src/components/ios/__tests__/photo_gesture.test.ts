// @vitest-environment jsdom
/**
 * The Photos viewer's gesture controller through the real recognizers: one
 * Pan and one Pinch (simultaneous), a double tap and a single tap that waits
 * for it, wired as the bed wires them, on a jsdom element. The zoom is a real
 * `ani.value` on a manual clock; the dismiss hold is recorded. Each rule's
 * named mutation is killed by the test that says so.
 */

import { ani } from '@freestylejs/ani-core/next'
import {
    decayPosition,
    type GestureEvent,
    Pan,
    Pinch,
    type PinchEvent,
    type Point,
    PointerTracker,
    rubberBand,
    Tap,
} from '@freestylejs/ani-gesture'
import {
    Finger,
    pointerEvent,
    stubPointerCapture,
} from '@freestylejs/ani-gesture/testing'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
    type ManualClock as AniManualClock,
    createManualClock,
} from '../../../../../core/src/testing/index'
import {
    bandScale,
    type DismissFrame,
    DOUBLE_TAP_SCALE,
    IDENTITY,
    MAX_ZOOM,
    panRange,
    ViewerGesture,
    zoomValues,
} from '../photo_gesture'
import pinchWindows from './fixtures/pinch_09_51_30.json'

/** Timers the test advances by hand (the Tap and its failure wait). */
class ManualClock {
    time = 0
    private nextId = 1
    private readonly pending = new Map<
        number,
        { at: number; run: () => void }
    >()
    now(): number {
        return this.time
    }
    setTimeout(callback: () => void, ms: number): unknown {
        const id = this.nextId++
        this.pending.set(id, { at: this.time + ms, run: callback })
        return id
    }
    clearTimeout(handle: unknown): void {
        this.pending.delete(handle as number)
    }
    /** Moves time forward, running every timer that falls due, in order. */
    advance(ms: number): void {
        const target = this.time + ms
        for (;;) {
            let next: [number, { at: number; run: () => void }] | null = null
            for (const entry of this.pending)
                if (
                    entry[1].at <= target &&
                    (!next || entry[1].at < next[1].at)
                )
                    next = entry
            if (!next) break
            this.pending.delete(next[0])
            this.time = Math.max(this.time, next[1].at)
            next[1].run()
        }
        this.time = target
    }
}

const mounted: Element[] = []
function mount(): HTMLElement {
    const element = document.createElement('div')
    document.body.appendChild(element)
    mounted.push(element)
    return element
}
interface Detachable {
    attach(element: Element | null): void
}
const attached: Detachable[] = []
function use<T extends Detachable>(recognizer: T): T {
    attached.push(recognizer)
    return recognizer
}
afterEach(async () => {
    for (const recognizer of attached.splice(0)) recognizer.attach(null)
    await Promise.resolve()
    PointerTracker.for(document).setDiagnostic(null)
    for (const element of mounted.splice(0)) element.remove()
})

/** One recorded pointer event of a press window (`fixtures/pinch_09_51_30.json`). */
interface RecordedEvent {
    readonly type: string
    readonly id: number
    readonly primary: boolean
    readonly x: number
    readonly y: number
    readonly t: number
    readonly buttons: number
    readonly coalesced: readonly { x: number; y: number; t: number }[]
}
interface RecordedWindow {
    readonly kind: 'touch'
    readonly events: readonly RecordedEvent[]
}

/** Feeds a recorded window to `target` as dispatched pointer events, advancing the clock to each event's time first. */
function replay(
    window: RecordedWindow,
    target: EventTarget,
    clock: ManualClock
): void {
    const primary = new Map<number, boolean>()
    clock.time = window.events[0]!.t
    for (const ev of window.events) {
        clock.advance(Math.max(0, ev.t - clock.time))
        if (ev.type === 'd') primary.set(ev.id, ev.primary)
        const name = {
            d: 'pointerdown',
            m: 'pointermove',
            u: 'pointerup',
            c: 'pointercancel',
            g: 'gotpointercapture',
            l: 'lostpointercapture',
        }[ev.type]!
        target.dispatchEvent(
            pointerEvent(name, ev.x, ev.y, ev.t, {
                id: ev.id,
                kind: window.kind,
                primary: primary.get(ev.id) ?? true,
                ...(ev.type === 'm' && {
                    buttons: ev.buttons,
                    coalesced: ev.coalesced.map((s) => ({
                        x: s.x,
                        y: s.y,
                        time: s.t,
                    })),
                }),
            })
        )
    }
}

let restoreCapture: (() => void) | undefined
beforeEach(() => {
    restoreCapture = stubPointerCapture()
})
afterEach(() => restoreCapture?.())

const BOX = { left: 0, top: 155, width: 390, height: 390 }
const STAGE = { left: 0, top: 0, width: 390, height: 700 }
const SPRING = { duration: 0.4198, bounce: -0.0022 }
const TOLERANCE = { position: 0.001, speed: 0.001 }

interface Logged {
    readonly kind: 'pan' | 'pinch'
    readonly event: GestureEvent | PinchEvent
    readonly pose: { scale: number; x: number; y: number }
}

function rig({
    hold = true,
    reduced = false,
    box = BOX as typeof BOX,
    stage = STAGE as typeof STAGE,
} = {}) {
    const mc: AniManualClock = createManualClock({ reducedMotion: reduced })
    const taps = new ManualClock()
    const zoom = ani.value(zoomValues(IDENTITY), {
        clock: mc.clock,
        transition: ani.spring(SPRING),
        tolerance: TOLERANCE,
    })
    const frames: DismissFrame[] = []
    const ends: { outcome: string; velocity: Point }[] = []
    const log: Logged[] = []
    let measures = 0
    const zoomed: boolean[] = []
    let chrome = 0
    const gesture = new ViewerGesture({
        measure: () => {
            measures++
            return { box, stage }
        },
        hold: () =>
            hold
                ? {
                      place: (frame) => void frames.push(frame),
                      end: (outcome, velocity) =>
                          void ends.push({ outcome, velocity }),
                  }
                : null,
        zoom,
        zoomed: (on) => void zoomed.push(on),
        clock: mc.clock,
    })
    const pose = () => ({
        scale: zoom.value.scale,
        x: zoom.value.translateX,
        y: zoom.value.translateY,
    })
    const record = (kind: Logged['kind'], event: GestureEvent | PinchEvent) =>
        void log.push({ kind, event, pose: pose() })
    const element = mount()
    const pinch = use(
        new Pinch({
            onBegin: (e) => {
                gesture.pinchBegin(e)
                record('pinch', e)
            },
            onChange: (e) => {
                gesture.pinchChange(e)
                record('pinch', e)
            },
            onEnd: (e) => gesture.pinchEnd(e),
            onCancel: () => gesture.pinchCancel(),
        })
    )
    const pan = use(
        new Pan({
            simultaneousWith: [pinch],
            // as the bed: a photo that cannot be held declines the press (D-G42)
            onPress: () => {
                if (!gesture.press()) pan.cancel()
            },
            onBegin: (e) => {
                gesture.panBegin(e)
                record('pan', e)
            },
            onChange: (e) => {
                gesture.panChange(e)
                record('pan', e)
            },
            onEnd: (e) => {
                record('pan', e)
                gesture.panEnd(e)
            },
            onCancel: () => gesture.panCancel(),
            onFail: () => gesture.panFail(),
        })
    )
    const double = use(
        new Tap({
            taps: 2,
            timers: taps,
            onRecognize: (e) => gesture.doubleTap(e.point),
        })
    )
    const single = use(
        new Tap({
            requireFailureOf: [double],
            timers: taps,
            onRecognize: () => void chrome++,
        })
    )
    for (const recognizer of [pan, pinch, double, single])
        recognizer.attach(element)
    return {
        box,
        pan,
        pinch,
        zoomed,
        mc,
        taps,
        zoom,
        gesture,
        element,
        frames,
        ends,
        log,
        pose,
        get measures() {
            return measures
        },
        get chrome() {
            return chrome
        },
    }
}

type Rig = ReturnType<typeof rig>

/** Two quick taps at one point (client px), 80 ms apart. */
function doubleTap(r: Rig, x: number, y: number, t: number) {
    const f = new Finger({ kind: 'touch', id: 1 })
    r.taps.time = t
    f.down(r.element, x, y, t)
    f.up(r.element, x, y, t + 40)
    r.taps.time = t + 80
    f.down(r.element, x, y, t + 80)
    f.up(r.element, x, y, t + 120)
}

/** The content point (box px at scale 1) drawn under a client point. */
function contentUnder(
    pose: { scale: number; x: number; y: number },
    point: Point,
    box: { left: number; top: number } = BOX
) {
    return {
        x: (point.x - box.left - pose.x) / pose.scale,
        y: (point.y - box.top - pose.y) / pose.scale,
    }
}

/** The zoom settled at `DOUBLE_TAP_SCALE` about a box point that no bound clamps. */
function zoomIn(r: Rig) {
    doubleTap(r, 100, 355, 0)
    r.mc.frames(150, 16)
    expect(r.pose().scale).toBeCloseTo(DOUBLE_TAP_SCALE, 6)
}

describe('pinch zoom (R2a)', () => {
    it('keeps the content point under the focal while the fingers spread and move (mutations: pan-while-pinching, scale-about-centre, scale-slop)', () => {
        const r = rig()
        const a = new Finger({ kind: 'touch', id: 1 })
        const b = new Finger({ kind: 'touch', id: 2, primary: false })
        a.down(r.element, 150, 350, 0)
        b.down(r.element, 250, 350, 0)
        // a symmetric spread: the centroid stays, the Pinch begins first
        for (let i = 1; i <= 4; i++) {
            a.move(r.element, 150 - 4 * i, 350, 10 * i)
            b.move(r.element, 250 + 4 * i, 350, 10 * i)
        }
        // then the fingers spread while both travel right and down: the Pan
        // begins too, and its increments must not be applied twice
        for (let i = 1; i <= 12; i++) {
            a.move(r.element, 134 - 3 * i + 5 * i, 350 + 2 * i, 40 + 10 * i)
            b.move(r.element, 266 + 7 * i + 5 * i, 350 + 2 * i, 40 + 10 * i)
        }
        const pinches = r.log.filter((l) => l.kind === 'pinch')
        expect(pinches.length).toBeGreaterThan(10)
        expect(r.log.some((l) => l.kind === 'pan')).toBe(true)
        const first = pinches[0]!
        // the begin moves nothing: the slop never steps the photo
        expect(first.pose).toEqual({ scale: 1, x: 0, y: 0 })
        const held = contentUnder(first.pose, (first.event as PinchEvent).focal)
        for (const { event, pose } of pinches) {
            const e = event as PinchEvent
            expect(pose.scale).toBeCloseTo(e.zoom, 12)
            const under = contentUnder(pose, e.focal)
            expect(under.x).toBeCloseTo(held.x, 9)
            expect(under.y).toBeCloseTo(held.y, 9)
        }
        expect(pinches.at(-1)!.pose.scale).toBeGreaterThan(2)
    })

    it('a finger lift hands the grip to the Pan with no jump (mutation: lift-jump)', () => {
        const r = rig()
        const a = new Finger({ kind: 'touch', id: 1 })
        const b = new Finger({ kind: 'touch', id: 2, primary: false })
        a.down(r.element, 150, 350, 0)
        b.down(r.element, 250, 350, 0)
        for (let i = 1; i <= 8; i++) {
            a.move(r.element, 150 - 12 * i, 350 + i, 10 * i)
            b.move(r.element, 250 + 12 * i, 350 + i, 10 * i)
        }
        b.up(r.element, 346, 358, 90)
        // about ×2.6: no bound reaches the photo
        expect(r.pose().scale).toBeGreaterThan(2.5)
        const before = r.pose()
        // the remaining finger moves 5 px right, 3 px down: the photo exactly with it
        a.move(r.element, 59, 361, 100)
        a.move(r.element, 64, 364, 110)
        const after = r.pose()
        expect(after.scale).toBe(before.scale)
        expect(after.x - before.x).toBeCloseTo(10, 9)
        expect(after.y - before.y).toBeCloseTo(6, 9)
    })

    it('a scale past the limits resists, and settles back to MAX_ZOOM or to fit (mutation: no-settle)', () => {
        const r = rig()
        const a = new Finger({ kind: 'touch', id: 1 })
        const b = new Finger({ kind: 'touch', id: 2, primary: false })
        a.down(r.element, 175, 350, 0)
        b.down(r.element, 215, 350, 0)
        // spread to ×6: the band shows less than the fingers ask
        for (let i = 1; i <= 10; i++) {
            a.move(r.element, 175 - 10 * i, 350, 10 * i)
            b.move(r.element, 215 + 10 * i, 350, 10 * i)
        }
        const spread = r.log.at(-1)!
        const asked = (spread.event as PinchEvent).zoom
        expect(asked).toBeGreaterThan(MAX_ZOOM)
        expect(spread.pose.scale).toBeGreaterThan(MAX_ZOOM)
        expect(spread.pose.scale).toBeLessThan(asked)
        a.up(r.element, 75, 350, 300)
        b.up(r.element, 315, 350, 300)
        r.mc.frames(150, 16)
        expect(r.pose().scale).toBeCloseTo(MAX_ZOOM, 6)
        const x = panRange(MAX_ZOOM, BOX.width, BOX.left, STAGE.width)
        const y = panRange(MAX_ZOOM, BOX.height, BOX.top, STAGE.height)
        expect(r.pose().x).toBeGreaterThanOrEqual(x.min - 1e-6)
        expect(r.pose().x).toBeLessThanOrEqual(x.max + 1e-6)
        expect(r.pose().y).toBeGreaterThanOrEqual(y.min - 1e-6)
        expect(r.pose().y).toBeLessThanOrEqual(y.max + 1e-6)
        // pinched in below fit: back to fit
        a.down(r.element, 100, 350, 1000)
        b.down(r.element, 300, 350, 1000)
        for (let i = 1; i <= 10; i++) {
            a.move(r.element, 100 + 9 * i, 350, 1000 + 10 * i)
            b.move(r.element, 300 - 9 * i, 350, 1000 + 10 * i)
        }
        a.up(r.element, 190, 350, 1300)
        b.up(r.element, 210, 350, 1300)
        r.mc.frames(150, 16)
        expect(r.pose().scale).toBeCloseTo(1, 6)
        expect(r.pose().x).toBeCloseTo(0, 6)
        expect(r.pose().y).toBeCloseTo(0, 6)
        // at rest nothing is scheduled
        expect(r.mc.pending).toBe(0)
    })
})

describe('zoomed pan (UIScrollView)', () => {
    it('a pinch can leave the photo further past a bound than the stage is wide; the Pan continues from there with no jump (mutation: pinch-to-pan band edge)', () => {
        const r = rig()
        zoomIn(r)
        const a = new Finger({ kind: 'touch', id: 1 })
        const b = new Finger({ kind: 'touch', id: 2, primary: false })
        a.down(r.element, 150, 400, 2000)
        b.down(r.element, 250, 400, 2000)
        // spread to begin the Pinch, then carry both fingers 800 px right
        a.move(r.element, 146, 400, 2010)
        b.move(r.element, 254, 400, 2010)
        for (let i = 1; i <= 40; i++) {
            a.move(r.element, 146 + 20 * i, 400, 2010 + 10 * i)
            b.move(r.element, 254 + 20 * i, 400, 2010 + 10 * i)
        }
        const range = panRange(r.pose().scale, BOX.width, BOX.left, STAGE.width)
        expect(r.pose().x - range.max).toBeGreaterThan(STAGE.width)
        b.up(r.element, 1054, 400, 2420)
        const before = r.pose()
        a.move(r.element, 951, 400, 2430)
        const after = r.pose()
        // the band takes part of the finger's 5 px, never more than all of it
        expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(5 + 1e-9)
        a.up(r.element, 951, 400, 2440)
    })

    it('a drag past a bound shows the 0.55 rubber band, and the release bounces back to it (mutation: unbounded-pan)', () => {
        const r = rig()
        zoomIn(r)
        const start = r.pose()
        const range = panRange(
            DOUBLE_TAP_SCALE,
            BOX.width,
            BOX.left,
            STAGE.width
        )
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 100, 400, 2000)
        f.move(r.element, 104, 400, 2010) // the slop: the photo stays
        for (let i = 1; i <= 25; i++)
            f.move(r.element, 104 + 20 * i, 400, 2010 + 10 * i)
        const raw = start.x + 500
        const over = raw - range.max
        expect(over).toBeGreaterThan(0)
        expect(r.pose().x).toBeCloseTo(
            range.max + 0.55 * rubberBand(over, STAGE.width / 0.55),
            9
        )
        // held still, then lifted: no momentum, the bounce returns to the bound
        f.up(r.element, 604, 400, 2500)
        r.mc.frames(120, 16)
        expect(r.pose().x).toBeCloseTo(range.max, 3)
        expect(r.mc.pending).toBe(0)
    })

    it('the release coasts on the ScrollModel closed form, and a finger landing stops it with no jump (mutation: momentum-by-spring)', () => {
        const r = rig()
        zoomIn(r)
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 200, 400, 3000)
        for (let i = 1; i <= 10; i++)
            f.move(r.element, 200 - 5 * i, 400, 3000 + 10 * i)
        f.up(r.element, 150, 400, 3100)
        const lift = r.log.at(-1)!
        const v = lift.event.velocity
        expect(v.x).toBeLessThan(-300)
        const x0 = r.pose().x
        // the time the clock hands every animatable, frame by frame
        let elapsed = 0
        r.mc.clock.subscribe({ update: (dt) => void (elapsed += dt * 1000) })
        for (let k = 0; k < 20; k++) {
            r.mc.frame(16)
            expect(r.pose().x).toBeCloseTo(
                decayPosition(x0, v.x, 0.998, elapsed),
                6
            )
        }
        // a finger lands: the photo stays where it is drawn, nothing moves on
        const drawn = r.pose()
        f.down(r.element, 150, 400, 4000)
        r.mc.frames(10, 16)
        expect(r.pose()).toEqual(drawn)
        f.up(r.element, 150, 400, 4040)
    })

    it('reduced motion: no momentum, the release lands at once', () => {
        const r = rig({ reduced: true })
        zoomIn(r)
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 200, 400, 3000)
        for (let i = 1; i <= 10; i++)
            f.move(r.element, 200 - 5 * i, 400, 3000 + 10 * i)
        const lifted = r.pose()
        f.up(r.element, 150, 400, 3100)
        r.mc.frame(16)
        expect(r.pose()).toEqual(lifted)
        expect(r.mc.pending).toBe(0)
    })
})

describe('double tap and single tap', () => {
    it('a double tap zooms toward the tapped point and back; it never toggles the chrome (mutations: double-tap-centre, single-not-waiting)', () => {
        const r = rig()
        doubleTap(r, 100, 355, 0)
        r.mc.frames(150, 16)
        const zoomed = r.pose()
        expect(zoomed.scale).toBeCloseTo(DOUBLE_TAP_SCALE, 6)
        // the tapped content point stays under the tap (no bound clamps it here)
        const under = contentUnder(zoomed, { x: 100, y: 355 })
        expect(under.x).toBeCloseTo(100, 4)
        expect(under.y).toBeCloseTo(200, 4)
        r.taps.advance(1000)
        expect(r.chrome).toBe(0)
        doubleTap(r, 300, 300, 2000)
        r.mc.frames(150, 16)
        expect(r.pose().scale).toBeCloseTo(1, 6)
        expect(r.pose().x).toBeCloseTo(0, 6)
        r.taps.advance(1000)
        expect(r.chrome).toBe(0)
        // a single tap toggles the chrome once the double has failed
        const f = new Finger({ kind: 'touch', id: 1 })
        r.taps.time = 5000
        f.down(r.element, 200, 300, 5000)
        f.up(r.element, 200, 300, 5040)
        expect(r.chrome).toBe(0)
        r.taps.advance(400)
        expect(r.chrome).toBe(1)
        // the taps never held the photo: each press was abandoned
        expect(r.ends.every((e) => e.outcome === 'abandon')).toBe(true)
    })
})

describe('dismiss drag (R2b)', () => {
    it('the slop never steps the photo; x follows the finger 1:1 on both sides of the press row (mutations: slop-jump, x-gain)', () => {
        const r = rig()
        const f = new Finger({ kind: 'touch', id: 1 })
        // the press at the box's centre: the held point is the centre
        f.down(r.element, 195, 350, 0)
        f.move(r.element, 196, 352, 10)
        f.move(r.element, 198, 356, 20) // past the 4 px slop: began
        expect(r.frames).toHaveLength(1)
        expect(r.frames[0]!.offset).toEqual({ x: 0, y: 0 })
        expect(r.frames[0]!.scale).toBe(1)
        // then down 4, up across the press row and on up, 4 px right per event
        let x = 198
        let y = 356
        for (let i = 0; i < 12; i++) {
            x += 4
            y += i < 2 ? 4 : -4
            f.move(r.element, x, y, 30 + 10 * i)
            const frame = r.frames.at(-1)!
            expect(frame.offset.x).toBeCloseTo(x - 198, 9)
        }
        // the upward travel resists: a band continuous at the press row
        const up = r.frames.at(-1)!
        expect(up.offset.y).toBeCloseTo(rubberBand(y - 356, 90), 9)
        f.up(r.element, x, y, 200)
    })

    it('a finger joining and lifting moves nothing (mutation: lift-jump)', () => {
        const r = rig()
        const a = new Finger({ kind: 'touch', id: 1 })
        const b = new Finger({ kind: 'touch', id: 2, primary: false })
        a.down(r.element, 195, 350, 0)
        for (let i = 1; i <= 4; i++) a.move(r.element, 195, 350 + 5 * i, 10 * i)
        const before = r.frames.at(-1)!
        // a second finger lands 120 px to the right and both move together
        // (their distance stays: no pinch)
        b.down(r.element, 315, 370, 45)
        a.move(r.element, 195, 373, 50)
        b.move(r.element, 315, 373, 50)
        const joined = r.frames.at(-1)!
        expect(joined.offset.y - before.offset.y).toBeCloseTo(3, 9)
        b.up(r.element, 315, 373, 60)
        a.move(r.element, 195, 379, 70)
        const lifted = r.frames.at(-1)!
        // held at the box's centre, the offset is the travel itself: 6 px of
        // finger moves it 6 px (a raw-centroid mapping would jump by half the
        // fingers' distance, 60 px across and 1.5 down)
        expect(lifted.offset.y - joined.offset.y).toBeCloseTo(6, 9)
        for (const frame of r.frames) expect(frame.offset.x).toBeCloseTo(0, 9)
        a.up(r.element, 195, 379, 80)
    })

    it('a pinch during the drag scales the dismissing photo about its focal; pinched larger, the release returns (mutation: pinch-ignored-in-dismiss)', () => {
        const r = rig()
        const a = new Finger({ kind: 'touch', id: 1 })
        const b = new Finger({ kind: 'touch', id: 2, primary: false })
        a.down(r.element, 195, 350, 0)
        for (let i = 1; i <= 8; i++) a.move(r.element, 195, 350 + 5 * i, 10 * i)
        b.down(r.element, 255, 390, 85)
        for (let i = 1; i <= 8; i++) {
            a.move(r.element, 195 - 4 * i, 390 + i, 90 + 10 * i)
            b.move(r.element, 255 + 4 * i, 390 + i, 90 + 10 * i)
        }
        const pinches = r.log.filter((l) => l.kind === 'pinch')
        expect(pinches.length).toBeGreaterThan(3)
        // the content fraction under the focal is the same at every pinch event
        const fraction = (frame: DismissFrame, focal: Point) => {
            const width = BOX.width * frame.scale
            const height = BOX.height * frame.scale
            const cx = BOX.left + BOX.width / 2 + frame.offset.x
            const cy = BOX.top + BOX.height / 2 + frame.offset.y
            return {
                x: (focal.x - cx) / width,
                y: (focal.y - cy) / height,
            }
        }
        const placed = r.frames.slice(-pinches.length)
        const held = fraction(
            placed[0]!,
            (pinches[0]!.event as PinchEvent).focal
        )
        pinches.forEach((p, i) => {
            const e = p.event as PinchEvent
            const now = fraction(placed[i]!, e.focal)
            expect(now.x).toBeCloseTo(held.x, 9)
            expect(now.y).toBeCloseTo(held.y, 9)
        })
        const last = r.frames.at(-1)!
        const factor = (pinches.at(-1)!.event as PinchEvent).zoom
        expect(factor).toBeGreaterThan(1)
        expect(last.scale).toBeCloseTo((1 - 0.42 * last.progress) * factor, 12)
        // a flick down with the photo pinched larger returns it
        b.up(r.element, 287, 398, 175)
        a.move(r.element, 163, 420, 180)
        a.move(r.element, 163, 450, 190)
        a.up(r.element, 163, 480, 200)
        expect(r.ends.at(-1)!.outcome).toBe('return')
    })

    it('a downward flick dismisses; a short drag held still returns; one layout read per press (mutation: per-move layout read)', () => {
        const r = rig()
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 200, 300, 0)
        f.move(r.element, 200, 320, 16)
        f.move(r.element, 200, 340, 32)
        f.up(r.element, 200, 360, 48)
        expect(r.ends.at(-1)!.outcome).toBe('dismiss')
        expect(r.measures).toBe(1)
        f.down(r.element, 200, 300, 1000)
        for (let i = 1; i <= 8; i++)
            f.move(r.element, 200, 300 + 5 * i, 1000 + 16 * i)
        f.up(r.element, 200, 340, 1400)
        expect(r.ends.at(-1)!.outcome).toBe('return')
        expect(r.measures).toBe(2)
    })
})

describe('replay: the recorded iPad pinches (09-51-30)', () => {
    const windows = pinchWindows.windows as readonly RecordedWindow[]

    it('has both pinch windows', () => {
        expect(windows).toHaveLength(2)
    })

    it.each(
        windows.map((w, n) => [n + 1, w] as const)
    )('window %i zooms about the focal at every event, and the first lift moves the photo no more than the finger (mutations: pan-while-pinching, scale-about-centre, lift-jump)', (_, w) => {
        // a phone-sized stage around the first touch, with a 3:2 photo
        // centred in it, as the recorded viewer drew it
        const start = w.events[0]!
        const stage = {
            left: start.x - 195,
            top: start.y - 390,
            width: 390,
            height: 780,
        }
        const box = {
            left: stage.left,
            top: stage.top + 260,
            width: 390,
            height: 260,
        }
        const r = rig({ box, stage })
        replay(w, r.element, r.taps)
        const pinches = r.log.filter((l) => l.kind === 'pinch')
        expect(pinches.length).toBeGreaterThan(5)
        const first = pinches[0]!
        const held = contentUnder(
            first.pose,
            (first.event as PinchEvent).focal,
            box
        )
        let peak = 0
        for (const { event, pose } of pinches) {
            const e = event as PinchEvent
            // below ×1 the recorded fingers meet the band
            expect(pose.scale).toBeCloseTo(bandScale(e.zoom), 12)
            const under = contentUnder(pose, e.focal, box)
            expect(under.x).toBeCloseTo(held.x, 6)
            expect(under.y).toBeCloseTo(held.y, 6)
            peak = Math.max(peak, pose.scale)
        }
        // the recorded peaks (×3.15, ×3.56 against the join) stay under MAX_ZOOM
        expect(peak).toBeGreaterThan(2)
        expect(peak).toBeLessThan(MAX_ZOOM)
        // after the first finger's lift the Pan holds the photo: each step is
        // at most the finger's own (the band only takes some of it away)
        const last = r.log.lastIndexOf(pinches.at(-1)!)
        let previous: Logged | undefined
        let checked = 0
        for (const [i, entry] of r.log.entries()) {
            if (entry.kind !== 'pan') continue
            if (previous && i > last) {
                const finger = Math.hypot(
                    entry.event.translation.x - previous.event.translation.x,
                    entry.event.translation.y - previous.event.translation.y
                )
                const moved = Math.hypot(
                    entry.pose.x - r.log[i - 1]!.pose.x,
                    entry.pose.y - r.log[i - 1]!.pose.y
                )
                expect(moved).toBeLessThanOrEqual(finger + 1e-9)
                checked++
            }
            previous = entry
        }
        expect(checked).toBeGreaterThan(0)
    })
})

/** A flick left at ×2.5: the models coast (in range, inside the bounds). */
function coast(r: Rig, t: number) {
    zoomIn(r)
    const f = new Finger({ kind: 'touch', id: 1 })
    f.down(r.element, 200, 400, t)
    for (let i = 1; i <= 10; i++)
        f.move(r.element, 200 - 5 * i, 400, t + 10 * i)
    f.up(r.element, 150, 400, t + 100)
    r.mc.frames(3, 16)
    const a = r.pose().x
    r.mc.frame(16)
    expect(r.pose().x).toBeLessThan(a)
}

describe('keyboard commands take the motion over (CP4-D01)', () => {
    it.each([
        ['0', 1],
        ['+', MAX_ZOOM],
        ['-', DOUBLE_TAP_SCALE / 2],
    ] as const)('%s during momentum lands on its target, and the momentum writes no more (mutation: keyboard-loses-to-momentum)', async (key, target) => {
        const r = rig()
        coast(r, 2000)
        if (key === '0') r.gesture.fit()
        else r.gesture.zoomBy(key === '+' ? 2 : 0.5)
        const commanded = r.pose()
        r.mc.frame(16)
        // the spring moved it toward the target: no frame writer put it back
        expect(Math.abs(r.pose().scale - target)).toBeLessThan(
            Math.abs(commanded.scale - target)
        )
        r.mc.frames(180, 16)
        expect(r.pose().scale).toBeCloseTo(target, 5)
        // landed: nothing left on the clock
        expect(r.mc.clock.size).toBe(0)
        if (target === 1) {
            // the landing's promise reports the unzoom
            await Promise.resolve()
            await Promise.resolve()
            expect(r.pose()).toEqual({ scale: 1, x: 0, y: 0 })
            expect(r.zoomed.at(-1)).toBe(false)
        }
    })

    it('repeated commands during their landing compose from where the zoom is heading', () => {
        const r = rig()
        coast(r, 2000)
        r.gesture.zoomBy(2) // ×2.5 → MAX_ZOOM
        r.mc.frames(5, 16)
        r.gesture.zoomBy(0.5) // from MAX_ZOOM (the target), not the drawn scale
        r.mc.frames(5, 16)
        r.gesture.zoomBy(0.5) // ×2 → ×1: back to fit
        r.mc.frames(180, 16)
        expect(r.pose()).toEqual({ scale: 1, x: 0, y: 0 })
        expect(r.mc.clock.size).toBe(0)
        const s = rig()
        coast(s, 2000)
        s.gesture.fit()
        s.mc.frames(4, 16)
        s.gesture.zoomBy(2)
        s.mc.frames(180, 16)
        expect(s.pose().scale).toBeCloseTo(2, 5)
        expect(s.mc.clock.size).toBe(0)
    })
})

type Key = '0' | '+' | '-'
/** Where a key lands from a resting scale: `0` fits, `+`/`-` double or halve within [1, MAX_ZOOM]. */
function keyTarget(key: Key, scale: number) {
    if (key === '0') return 1
    return Math.min(MAX_ZOOM, Math.max(1, key === '+' ? scale * 2 : scale / 2))
}
function command(r: Rig, key: Key) {
    if (key === '0') r.gesture.fit()
    else r.gesture.zoomBy(key === '+' ? 2 : 0.5)
}

/**
 * A live touch on the photo, still down: a one-finger Pan, or a two-finger
 * Pinch (a symmetric spread, so the Pan tracks the touch without beginning).
 */
function liveTouch(r: Rig, kind: 'pan' | 'pinch', t: number) {
    const fingers =
        kind === 'pan'
            ? [{ f: new Finger({ kind: 'touch', id: 1 }), x: 200, y: 355 }]
            : [
                  { f: new Finger({ kind: 'touch', id: 1 }), x: 150, y: 355 },
                  {
                      f: new Finger({ kind: 'touch', id: 2, primary: false }),
                      x: 250,
                      y: 355,
                  },
              ]
    let time = t
    for (const p of fingers) p.f.down(r.element, p.x, p.y, time)
    const step = (dx: number, dy: number, spread: number) => {
        time += 16
        fingers.forEach((p, i) => {
            p.x += dx + (i === 0 ? -spread : spread)
            p.y += dy
            p.f.move(r.element, p.x, p.y, time)
        })
    }
    for (let i = 0; i < 6; i++)
        if (kind === 'pan') step(6, 4, 0)
        else step(0, 0, 3)
    if (kind === 'pan') expect(r.pan.state).toBe('changed')
    else expect(r.pinch.state).toBe('changed')
    return {
        /** A sample `travel` px from the last one (0: the same coordinates). */
        sample: (travel: number) => step(travel, travel, 0),
        end(how: 'lift' | 'cancel') {
            time += 16
            for (const p of fingers)
                if (how === 'lift') p.f.up(r.element, p.x, p.y, time)
                else p.f.cancel(r.element, time)
        },
    }
}

describe('a command supersedes a live touch (CP4-R2-D01)', () => {
    it.each(
        (['0', '+', '-'] as const).flatMap((key) =>
            (['pan', 'pinch'] as const).flatMap((kind) =>
                (['lift', 'cancel'] as const).map(
                    (how) => [key, kind, how] as const
                )
            )
        )
    )('%s during a live %s, then %s: the touch never writes back the pose the command replaced; the next press grips the photo where it is drawn (mutation: command-keeps-touch)', (key, kind, how) => {
        const r = rig()
        zoomIn(r)
        const touch = liveTouch(r, kind, 5000)
        const stale = r.pose()
        const target = keyTarget(key, stale.scale)
        expect(stale.scale).not.toBeCloseTo(target, 2)
        const ended = r.ends.length
        command(r, key)
        // during the landing: a zero-travel and a small sample write nothing
        r.mc.frames(5, 16)
        const landing = r.pose()
        touch.sample(0)
        expect(r.pose()).toEqual(landing)
        touch.sample(3)
        expect(r.pose()).toEqual(landing)
        r.mc.frame(16)
        expect(r.pose().scale).not.toBeCloseTo(stale.scale, 2)
        // landed: still nothing from the touch
        r.mc.frames(180, 16)
        const landed = r.pose()
        expect(landed.scale).toBeCloseTo(target, 5)
        touch.sample(0)
        touch.sample(3)
        expect(r.pose()).toEqual(landed)
        // the terminal settles nothing: no fling, no spring, an idle clock
        touch.end(how)
        r.mc.frames(60, 16)
        expect(r.pose()).toEqual(landed)
        expect(r.mc.clock.size).toBe(0)
        // the touch held no photo (it was zoomed): nothing was let go
        expect(r.ends).toHaveLength(ended)
        // the next press
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 200, 300, 9000)
        if (landed.scale > 1) {
            let last = r.pose()
            let moved = 0
            for (let i = 1; i <= 5; i++) {
                f.move(r.element, 200 + 10 * i, 300, 9000 + 16 * i)
                const now = r.pose()
                expect(now.scale).toBe(landed.scale)
                // no jump: each step at most the finger's
                expect(Math.abs(now.x - last.x)).toBeLessThanOrEqual(10 + 1e-9)
                moved += Math.abs(now.x - last.x)
                last = now
            }
            expect(moved).toBeGreaterThan(0)
        } else {
            // at fit, a one-finger drag is a dismiss again
            for (let i = 1; i <= 5; i++)
                f.move(r.element, 200, 300 + 10 * i, 9000 + 16 * i)
            expect(r.frames.length).toBeGreaterThan(0)
            expect(r.pose()).toEqual(landed)
        }
        f.up(r.element, 200, 350, 9400)
    })

    it('during a dismiss drag: the photo returns, still, once; the touch, and a pinch joining it, move nothing; its flick dismisses nothing', () => {
        const r = rig()
        const a = new Finger({ kind: 'touch', id: 1 })
        a.down(r.element, 200, 300, 0)
        for (let i = 1; i <= 4; i++)
            a.move(r.element, 200, 300 + 10 * i, 16 * i)
        const placed = r.frames.length
        expect(placed).toBeGreaterThan(0)
        r.gesture.zoomBy(2)
        expect(r.ends).toEqual([
            { outcome: 'return', velocity: { x: 0, y: 0 } },
        ])
        r.mc.frames(3, 16)
        const landing = r.pose()
        a.move(r.element, 200, 360, 80)
        const b = new Finger({ kind: 'touch', id: 2, primary: false })
        b.down(r.element, 260, 360, 90)
        for (let i = 1; i <= 4; i++) {
            a.move(r.element, 200 - 5 * i, 360 + 20 * i, 90 + 16 * i)
            b.move(r.element, 260 + 5 * i, 360 + 20 * i, 90 + 16 * i)
        }
        expect(r.pose()).toEqual(landing)
        expect(r.frames.length).toBe(placed)
        b.up(r.element, 280, 440, 160)
        a.up(r.element, 180, 460, 170)
        expect(r.ends).toHaveLength(1)
        r.mc.frames(180, 16)
        expect(r.pose().scale).toBeCloseTo(2, 5)
        expect(r.mc.clock.size).toBe(0)
    })

    it('a press not yet dragging: the held photo is let go; the drag that follows moves nothing', () => {
        const r = rig()
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 200, 300, 0)
        r.gesture.fit()
        expect(r.ends).toEqual([
            { outcome: 'abandon', velocity: { x: 0, y: 0 } },
        ])
        for (let i = 1; i <= 5; i++)
            f.move(r.element, 200, 300 + 20 * i, 16 * i)
        expect(r.pan.state).toBe('changed')
        expect(r.frames).toEqual([])
        f.up(r.element, 200, 420, 96)
        expect(r.ends).toHaveLength(1)
        expect(r.pose()).toEqual({ scale: 1, x: 0, y: 0 })
        expect(r.mc.clock.size).toBe(0)
    })

    it.each([
        'lift',
        'cancel',
    ] as const)('a touch left out of range, superseded, then %s: its terminal springs nothing back to the replaced pose (mutation: superseded-terminal-settles)', (how) => {
        const r = rig()
        zoomIn(r)
        const a = new Finger({ kind: 'touch', id: 1 })
        const b = new Finger({ kind: 'touch', id: 2, primary: false })
        a.down(r.element, 150, 355, 5000)
        b.down(r.element, 250, 355, 5000)
        for (let i = 1; i <= 8; i++) {
            a.move(r.element, 150 - 8 * i, 355, 5000 + 16 * i)
            b.move(r.element, 250 + 8 * i, 355, 5000 + 16 * i)
        }
        // pinched past MAX_ZOOM: a release here would spring back to it
        expect(r.pose().scale).toBeGreaterThan(MAX_ZOOM)
        r.gesture.fit()
        r.mc.frames(180, 16)
        expect(r.pose().scale).toBeCloseTo(1, 5)
        if (how === 'lift') {
            a.up(r.element, 86, 355, 5200)
            b.up(r.element, 314, 355, 5200)
        } else {
            a.cancel(r.element, 5200)
            b.cancel(r.element, 5200)
        }
        r.mc.frames(120, 16)
        expect(r.pose().scale).toBeCloseTo(1, 5)
        expect(r.mc.clock.size).toBe(0)
    })

    it('the viewer reset during a live pinch: fit at once, and the pinch writes nothing after it', () => {
        const r = rig()
        zoomIn(r)
        const touch = liveTouch(r, 'pinch', 5000)
        r.gesture.reset()
        expect(r.pose()).toEqual({ scale: 1, x: 0, y: 0 })
        touch.sample(0)
        touch.sample(3)
        touch.end('lift')
        r.mc.frames(60, 16)
        expect(r.pose()).toEqual({ scale: 1, x: 0, y: 0 })
        expect(r.mc.clock.size).toBe(0)
    })
})

/** A symmetric pinch: the centroid stays, so the Pan never begins. */
function symmetric(r: Rig, steps: number) {
    const a = new Finger({ kind: 'touch', id: 1 })
    const b = new Finger({ kind: 'touch', id: 2, primary: false })
    a.down(r.element, 185, 350, 0)
    b.down(r.element, 205, 350, 0)
    for (let i = 1; i <= steps; i++) {
        a.move(r.element, 185 - 2 * i, 350, 10 * i)
        b.move(r.element, 205 + 2 * i, 350, 10 * i)
    }
    expect(r.pinch.state).toBe('changed')
    expect(r.pan.state).toBe('possible')
    return { a, b, ax: 185 - 2 * steps, bx: 205 + 2 * steps, t: 10 * steps }
}

describe('a pinch the Pan never joined (CP4-D02)', () => {
    it.each([
        ['out of range, second finger first', 22, 'b'],
        ['out of range, first finger first', 22, 'a'],
        ['in range, second finger first', 8, 'b'],
        ['in range, first finger first', 8, 'a'],
    ] as const)('%s: the first lift holds the pose while a finger remains; it moves the photo; the last lift releases (mutation: release-on-pinch-end)', (_, steps, first) => {
        const r = rig()
        const { a, b, ax, bx, t } = symmetric(r, steps)
        const lifted = first === 'a' ? a : b
        const stays = first === 'a' ? b : a
        const liftedX = first === 'a' ? ax : bx
        let x = first === 'a' ? bx : ax
        lifted.up(r.element, liftedX, 350, t + 10)
        const held = r.pose()
        r.mc.frames(20, 16)
        expect(r.pose()).toEqual(held)
        // the remaining finger drags the photo: the Pan begins now and
        // carries it from where it is, with no step at its begin
        x += 10
        stays.move(r.element, x, 350, t + 30)
        expect(r.pose()).toEqual(held)
        x += 6
        stays.move(r.element, x, 350, t + 40)
        expect(r.pose().scale).toBe(held.scale)
        const moved = r.pose().x - held.x
        expect(moved).toBeGreaterThan(0)
        expect(moved).toBeLessThanOrEqual(6 + 1e-9)
        // the last lift, held still: out of range settles to MAX_ZOOM, in
        // range rests (within its bounds)
        stays.up(r.element, x, 350, t + 400)
        r.mc.frames(180, 16)
        if (held.scale > MAX_ZOOM)
            expect(r.pose().scale).toBeCloseTo(MAX_ZOOM, 5)
        else expect(r.pose().scale).toBe(held.scale)
        const range = panRange(r.pose().scale, BOX.width, BOX.left, STAGE.width)
        expect(r.pose().x).toBeLessThanOrEqual(range.max + 1e-6)
        expect(r.pose().x).toBeGreaterThanOrEqual(range.min - 1e-6)
        expect(r.mc.clock.size).toBe(0)
    })

    it('a pinch the Pan never joined, both fingers lifted still: the last lift settles', () => {
        const r = rig()
        const { a, b, ax, bx, t } = symmetric(r, 22)
        b.up(r.element, bx, 350, t + 10)
        r.mc.frames(10, 16)
        expect(r.pose().scale).toBeGreaterThan(MAX_ZOOM)
        a.up(r.element, ax, 350, t + 200)
        r.mc.frames(180, 16)
        expect(r.pose().scale).toBeCloseTo(MAX_ZOOM, 5)
        expect(r.mc.clock.size).toBe(0)
    })
})

describe('a press that catches motion and lifts without a drag (CP4-D03)', () => {
    /** Zoomed, dragged 200 px past a bound on `axis`, released still: the bounce runs. */
    function bounce(r: Rig, axis: 'x' | 'y') {
        zoomIn(r)
        const f = new Finger({ kind: 'touch', id: 1 })
        const dx = axis === 'x' ? 1 : 0
        const dy = axis === 'y' ? 1 : 0
        f.down(r.element, 100, 300, 2000)
        f.move(r.element, 100 + 5 * dx, 300 + 5 * dy, 2010)
        for (let i = 1; i <= 20; i++)
            f.move(
                r.element,
                105 * dx + 100 * (1 - dx) + 20 * i * dx,
                305 * dy + 300 * (1 - dy) + 20 * i * dy,
                2010 + 10 * i
            )
        f.up(r.element, 100 + 405 * dx, 300 + 405 * dy, 2400)
        r.mc.frames(4, 16)
    }

    it.each([
        ['x', 'lifted'],
        ['y', 'lifted'],
        ['x', 'cancelled'],
        ['y', 'cancelled'],
    ] as const)('a bounce past the %s bound, caught and %s: it settles on the bound and the clock goes idle (mutation: no-drag-abandons)', (axis, end) => {
        const r = rig()
        bounce(r, axis)
        const scale = r.pose().scale
        const range =
            axis === 'x'
                ? panRange(scale, BOX.width, BOX.left, STAGE.width)
                : panRange(scale, BOX.height, BOX.top, STAGE.height)
        expect(r.pose()[axis]).toBeGreaterThan(range.max + 1)
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 200, 400, 3000)
        if (end === 'lifted') f.up(r.element, 200, 400, 3600)
        else f.cancel(r.element, 3600)
        r.mc.frames(240, 16)
        expect(r.pose()[axis]).toBeCloseTo(range.max, 5)
        expect(r.mc.clock.size).toBe(0)
    })

    it('a scale settle, caught and lifted without a drag: it still lands on MAX_ZOOM', () => {
        const r = rig()
        const { a, b, ax, bx, t } = symmetric(r, 22)
        b.up(r.element, bx, 350, t + 10)
        a.up(r.element, ax, 350, t + 20)
        r.mc.frames(3, 16)
        expect(r.pose().scale).toBeGreaterThan(MAX_ZOOM)
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 200, 400, 3000)
        f.up(r.element, 200, 400, 3600)
        r.mc.frames(240, 16)
        expect(r.pose().scale).toBeCloseTo(MAX_ZOOM, 5)
        expect(r.mc.clock.size).toBe(0)
    })

    it('momentum caught in range stays where it was caught: no fling is restored', () => {
        const r = rig()
        coast(r, 2000)
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 200, 400, 3000)
        const caught = r.pose()
        f.up(r.element, 200, 400, 3600)
        r.mc.frames(120, 16)
        expect(r.pose()).toEqual(caught)
        expect(r.mc.clock.size).toBe(0)
    })
})

describe('teardown and refusal', () => {
    it('dispose is terminal: a deferred recognizer terminal after it moves and schedules nothing (mutation: dispose-not-terminal)', async () => {
        const r = rig()
        zoomIn(r)
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 100, 400, 2000)
        f.move(r.element, 105, 400, 2010)
        f.move(r.element, 305, 400, 2020)
        const drawn = r.pose()
        r.gesture.dispose()
        // the bed's unmount: the recognizers detach on a microtask and
        // deliver their terminals then
        r.pan.attach(null)
        r.pinch.attach(null)
        await Promise.resolve()
        r.mc.frames(60, 16)
        expect(r.mc.clock.size).toBe(0)
        expect(r.pose()).toEqual(drawn)
        r.gesture.zoomBy(2)
        r.gesture.fit()
        r.mc.frames(10, 16)
        expect(r.pose()).toEqual(drawn)
        expect(r.mc.clock.size).toBe(0)
    })

    it('a photo that cannot be held declines the press: the Pan fails before it begins, and nothing moves (D-G42, mutation: refusal-continues)', () => {
        const r = rig({ hold: false })
        const f = new Finger({ kind: 'touch', id: 1 })
        f.down(r.element, 195, 350, 0)
        expect(r.pan.state).toBe('failed')
        f.move(r.element, 205, 360, 10)
        f.move(r.element, 260, 420, 20)
        f.up(r.element, 260, 420, 30)
        expect(r.log.filter((l) => l.kind === 'pan')).toEqual([])
        expect(r.pose()).toEqual({ scale: 1, x: 0, y: 0 })
        expect(r.mc.clock.size).toBe(0)
    })
})
