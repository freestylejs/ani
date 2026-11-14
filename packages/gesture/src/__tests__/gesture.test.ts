// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
    createPointerGesture,
    type GestureCancelReason,
    type GestureFrame,
    type PointerGesture,
    type PointerGestureHandlers,
    TOUCH_SLOP,
} from '../gesture'
import { captures, pointerEvent, stubPointerCapture } from './pointer'
import { TRACES } from './traces'

let failCapture = false
stubPointerCapture({ throwOnSet: () => failCapture })

interface Log {
    starts: GestureFrame[]
    moves: GestureFrame[]
    ends: GestureFrame[]
    cancels: [GestureFrame, GestureCancelReason][]
}

let element: HTMLElement
let log: Log
let gesture: PointerGesture

function handlers(
    extra: Partial<PointerGestureHandlers> = {}
): PointerGestureHandlers {
    return {
        onStart: (frame) => void log.starts.push(frame),
        onMove: (frame) => void log.moves.push(frame),
        onEnd: (frame) => void log.ends.push(frame),
        onCancel: (frame, reason) => void log.cancels.push([frame, reason]),
        ...extra,
    }
}

beforeEach(() => {
    failCapture = false
    element = document.createElement('div')
    document.body.append(element)
    log = { starts: [], moves: [], ends: [], cancels: [] }
    gesture = createPointerGesture(handlers())
})
afterEach(() => {
    element.remove()
    vi.restoreAllMocks()
})

const down = (x = 0, y = 0, t = 100, o = {}) =>
    gesture.down(pointerEvent('pointerdown', x, y, t, o), element)
const move = (x: number, y: number, t: number, o = {}) =>
    gesture.move(pointerEvent('pointermove', x, y, t, o))
const up = (x: number, y: number, t: number, o = {}) =>
    gesture.up(pointerEvent('pointerup', x, y, t, o))

describe('pointer gesture: ownership', () => {
    it('captures the pointer for the gesture and releases it exactly once at the end', () => {
        expect(down(10, 20)).toBe(true)
        expect(gesture.active).toBe(true)
        expect(captures.get(element)).toBe(1)
        expect(log.starts[0]).toMatchObject({
            element,
            pointerId: 1,
            x: 10,
            y: 20,
            dx: 0,
            dy: 0,
            distance: 0,
        })
        move(30, 20, 116)
        expect(log.moves[0]).toMatchObject({ x: 30, dx: 20, distance: 20 })
        up(40, 20, 132)
        expect(gesture.active).toBe(false)
        expect(captures.has(element)).toBe(false)
        expect(log.ends).toHaveLength(1)
        expect(log.ends[0]).toMatchObject({ x: 40, dx: 30, distance: 30 })
        expect(log.cancels).toHaveLength(0)
    })

    it('a second press, a foreign pointer, a non-primary or non-left press start nothing', () => {
        expect(down(0, 0, 100, { button: 2 })).toBe(false)
        expect(down(0, 0, 100, { primary: false })).toBe(false)
        expect(down()).toBe(true)
        expect(down(0, 0, 101, { id: 2 })).toBe(false)
        move(50, 0, 120, { id: 2 })
        up(50, 0, 130, { id: 2 })
        gesture.pointerCancel(
            pointerEvent('pointercancel', 0, 0, 131, { id: 2 })
        )
        gesture.lostCapture(
            pointerEvent('lostpointercapture', 0, 0, 131, { id: 2 })
        )
        expect(log.moves).toHaveLength(0)
        expect(log.ends).toHaveLength(0)
        expect(log.cancels).toHaveLength(0)
        expect(gesture.active).toBe(true)
    })

    it('a detached element, a non-finite press or a disabled gesture start nothing', () => {
        const loose = document.createElement('div')
        expect(
            gesture.down(pointerEvent('pointerdown', 0, 0, 100), loose)
        ).toBe(false)
        expect(down(Number.NaN, 0)).toBe(false)
        expect(down(0, 0, Number.POSITIVE_INFINITY)).toBe(false)
        gesture.update(handlers({ disabled: true }))
        expect(down()).toBe(false)
        expect(log.starts).toHaveLength(0)
    })

    it('a refused capture starts nothing', () => {
        failCapture = true
        expect(down()).toBe(false)
        expect(gesture.active).toBe(false)
        expect(log.starts).toHaveLength(0)
    })

    it('onStart returning false declines the gesture and releases capture', () => {
        gesture.update(handlers({ onStart: () => false }))
        expect(down()).toBe(false)
        expect(gesture.active).toBe(false)
        expect(captures.has(element)).toBe(false)
        expect(log.cancels).toHaveLength(0)
    })

    it('prevents the default of a mouse press, never of a touch press', () => {
        const mouse = pointerEvent('pointerdown', 0, 0, 100)
        gesture.down(mouse, element)
        expect(mouse.defaultPrevented).toBe(true)
        gesture.cancel()
        const touch = pointerEvent('pointerdown', 0, 0, 200, { kind: 'touch' })
        gesture.down(touch, element)
        expect(touch.defaultPrevented).toBe(false)
    })
})

describe('pointer gesture: cancel reasons', () => {
    const reasons = () => log.cancels.map(([, reason]) => reason)

    it('pointercancel → cancel; lostpointercapture → lost-capture', () => {
        down()
        gesture.pointerCancel(pointerEvent('pointercancel', 0, 0, 110))
        down(0, 0, 200)
        gesture.lostCapture(pointerEvent('lostpointercapture', 0, 0, 210))
        expect(reasons()).toEqual(['cancel', 'lost-capture'])
        expect(captures.has(element)).toBe(false)
    })

    it('blur and a hidden document → blur, through connect; the disconnect stops it', () => {
        const disconnect = gesture.connect(window)
        down()
        window.dispatchEvent(new Event('blur'))
        down(0, 0, 200)
        const hidden = vi
            .spyOn(document, 'hidden', 'get')
            .mockReturnValue(false)
        document.dispatchEvent(new Event('visibilitychange'))
        expect(gesture.active).toBe(true)
        hidden.mockReturnValue(true)
        document.dispatchEvent(new Event('visibilitychange'))
        expect(reasons()).toEqual(['blur', 'blur'])
        disconnect()
        down(0, 0, 300)
        window.dispatchEvent(new Event('blur'))
        expect(gesture.active).toBe(true)
    })

    it('disabled during a drag → disabled at the next event; a detached element → unmount', () => {
        down()
        gesture.update(handlers({ disabled: true }))
        move(10, 0, 116)
        expect(reasons()).toEqual(['disabled'])
        gesture.update(handlers())
        down(0, 0, 200)
        element.remove()
        up(10, 0, 216)
        expect(reasons()).toEqual(['disabled', 'unmount'])
        expect(log.moves).toHaveLength(0)
        expect(log.ends).toHaveLength(0)
    })

    it('cancel() defaults to cancel and takes a reason; it is a no-op when idle', () => {
        gesture.cancel()
        expect(log.cancels).toHaveLength(0)
        down()
        gesture.cancel()
        down(0, 0, 200)
        gesture.cancel('disabled')
        expect(reasons()).toEqual(['cancel', 'disabled'])
    })

    it('non-finite move or terminal coordinates cancel instead of committing stale input', () => {
        down()
        move(50, 0, 120)
        up(Number.NaN, 0, 140)
        expect(reasons()).toEqual(['cancel'])
        expect(log.ends).toHaveLength(0)
        down(0, 0, 200)
        move(0, Number.POSITIVE_INFINITY, 220)
        expect(reasons()).toEqual(['cancel', 'cancel'])
    })

    it('repeated terminal events end a gesture once', () => {
        down()
        up(10, 0, 120)
        up(10, 0, 121)
        gesture.pointerCancel(pointerEvent('pointercancel', 0, 0, 122))
        gesture.lostCapture(pointerEvent('lostpointercapture', 0, 0, 122))
        expect(log.ends).toHaveLength(1)
        expect(log.cancels).toHaveLength(0)
    })
})

describe('pointer gesture: touch axis intent and slop', () => {
    const touch = { kind: 'touch' }

    it('below the slop a move is undecided and an up is a tap', () => {
        gesture.update(handlers({ axis: 'x' }))
        down(100, 100, 100, touch)
        move(100 + TOUCH_SLOP - 1, 100, 116, touch)
        expect(log.moves).toHaveLength(0)
        up(100 + TOUCH_SLOP - 1, 100, 132, touch)
        expect(log.ends).toHaveLength(1)
    })

    it('along the axis past the slop claims the gesture for good', () => {
        gesture.update(handlers({ axis: 'x' }))
        down(100, 100, 100, touch)
        move(100 + TOUCH_SLOP, 101, 116, touch)
        expect(log.moves).toHaveLength(1)
        // decided: a later cross movement no longer cancels
        move(100 + TOUCH_SLOP, 140, 132, touch)
        expect(log.moves).toHaveLength(2)
        expect(log.cancels).toHaveLength(0)
    })

    it('across the axis first cancels with axis', () => {
        gesture.update(handlers({ axis: 'x' }))
        down(100, 100, 100, touch)
        move(101, 100 + TOUCH_SLOP, 116, touch)
        expect(log.cancels.map(([, r]) => r)).toEqual(['axis'])
        expect(log.moves).toHaveLength(0)
        gesture.update(handlers({ axis: 'y' }))
        down(100, 100, 200, touch)
        move(100 + TOUCH_SLOP, 101, 216, touch)
        expect(log.cancels.map(([, r]) => r)).toEqual(['axis', 'axis'])
    })

    it('a cross-axis release with no intervening move cancels with axis and never calls onEnd (README: moving across first cancels with axis)', () => {
        gesture.update(handlers({ axis: 'x' }))
        down(100, 100, 100, touch)
        up(100, 100 + TOUCH_SLOP * 5, 116, touch)
        expect(log.cancels.map(([, r]) => r)).toEqual(['axis'])
        expect(log.ends).toHaveLength(0)
        expect(log.moves).toHaveLength(0)
        expect(gesture.active).toBe(false)
        expect(captures.has(element)).toBe(false)
    })

    it('the axis applies to touch only', () => {
        gesture.update(handlers({ axis: 'x' }))
        down(100, 100, 100)
        move(100, 101, 116)
        expect(log.moves).toHaveLength(1)
    })
})

describe('pointer gesture: velocity and coalesced input', () => {
    for (const trace of TRACES) {
        it(`trace ${trace.name} through pointer events: onEnd carries the closed-form velocity`, () => {
            const [first, ...rest] = trace.samples
            const last = rest.pop()!
            down(first!.x, first!.y, first!.time)
            for (const s of rest) move(s.x, s.y, s.time)
            up(last.x, last.y, last.time)
            const v = log.ends[0]!.velocity
            expect(v.x).toBeCloseTo(trace.expected.x, 6)
            expect(v.y).toBeCloseTo(trace.expected.y, 6)
        })
    }

    it('coalesced samples count for velocity and for the largest distance', () => {
        down(50, 180, 100)
        up(50, 180, 140, { coalesced: [{ x: 50, y: 100, time: 120 }] })
        const end = log.ends[0]!
        expect(end.distance).toBe(80)
        expect(end.dy).toBe(0)
        // out and back within the window: no net speed
        expect(end.velocity).toEqual({ x: 0, y: 0 })
    })

    it('coalesced samples of another pointer, type, a later or earlier time, or non-finite are skipped', () => {
        down(0, 0, 100)
        move(10, 0, 120, {
            coalesced: [
                { x: 999, y: 0, time: 110, id: 2 },
                { x: 999, y: 0, time: 110, kind: 'pen' },
                { x: 999, y: 0, time: 130 },
                { x: 999, y: 0, time: 90 },
                { x: Number.NaN, y: 0, time: 110 },
            ],
        })
        expect(log.moves[0]!.distance).toBe(10)
        expect(log.moves[0]!.velocity).toEqual({ x: 500, y: 0 })
    })

    it('a failing or absent coalesced capability falls back to the dispatched event', () => {
        down(0, 0, 100, { failCoalesced: true })
        move(20, 0, 120, { failCoalesced: true })
        up(40, 0, 140, { noCoalesced: true })
        expect(log.ends[0]!.velocity).toEqual({ x: 1000, y: 0 })
    })

    it('a clock regression keeps the terminal position without an invented speed', () => {
        down(100, 50, 100)
        move(90, 50, 120)
        up(40, 50, 110)
        const end = log.ends[0]!
        expect(end.x).toBe(40)
        expect(end.velocity).toEqual({ x: 0, y: 0 })
    })
})

describe('pointer gesture: handler failures and re-entrancy', () => {
    for (const stage of ['start', 'move'] as const) {
        it(`an original ${stage} error survives a throwing cancellation`, () => {
            const original = new Error('original')
            gesture.update(
                handlers({
                    onStart() {
                        if (stage === 'start') throw original
                    },
                    onMove() {
                        throw original
                    },
                    onCancel() {
                        throw new Error('secondary')
                    },
                })
            )
            if (stage === 'move') down()
            expect(() =>
                stage === 'start' ? down() : move(10, 0, 120)
            ).toThrow(original)
            expect(gesture.active).toBe(false)
            expect(captures.has(element)).toBe(false)
        })
    }

    it('an onEnd error still releases capture and ends the gesture', () => {
        gesture.update(
            handlers({
                onEnd() {
                    throw new Error('end')
                },
            })
        )
        down()
        expect(() => up(10, 0, 120)).toThrow('end')
        expect(gesture.active).toBe(false)
        expect(captures.has(element)).toBe(false)
    })

    it('a handler that cancels from inside onMove ends the gesture once', () => {
        gesture.update(
            handlers({
                onMove: (frame) => {
                    log.moves.push(frame)
                    gesture.cancel()
                },
            })
        )
        down()
        move(10, 0, 116)
        move(20, 0, 132)
        expect(log.moves).toHaveLength(1)
        expect(log.cancels).toHaveLength(1)
    })

    it('a release that throws is contained', () => {
        down()
        vi.spyOn(element, 'hasPointerCapture').mockImplementation(() => {
            throw new Error('capture gone')
        })
        expect(() => up(10, 0, 120)).not.toThrow()
        expect(log.ends).toHaveLength(1)
    })
})
