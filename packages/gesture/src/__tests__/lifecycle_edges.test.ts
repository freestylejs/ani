// @vitest-environment jsdom
// Lifecycle and recognition edges reproduced by the CP-G1 tribunal (N-001 to
// N-005) and the CP-G2 tribunal (T-001, T-002): a re-entrant end during
// admission or termination, criteria met by a coalesced sample, recognition at
// the up sample, a disconnected lift, wrong-type kinematic input, and the time
// of a two-pointer release.
import { describe, expect, it } from 'vitest'
import type { PinchEvent, RotationEvent } from '../index'
import { Pan, Pinch, Rotation, snapTarget, Tap } from '../index'
import { Finger, handlers, installDomCleanup, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

function click(target: EventTarget): MouseEvent {
    const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        detail: 1,
    })
    target.dispatchEvent(event)
    return event
}

describe('an end delivered during admission (G-2.1, G-3.2)', () => {
    it('a blur inside onPress still gives the press exactly one terminal', () => {
        const element = mount()
        const log: string[] = []
        use(
            new Pan({
                onPress: () => {
                    log.push('press')
                    window.dispatchEvent(new Event('blur'))
                },
                onFail: (reason) => void log.push(`fail ${reason}`),
                onEnd: () => void log.push('end'),
            })
        ).attach(element)
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        finger.move(element, 40, 0, 8)
        finger.up(element, 40, 0, 16)
        expect(log).toEqual(['press', 'fail blur'])
    })

    it('every member admitted before the blur ends; later members are not admitted', () => {
        const parent = mount()
        const child = mount(parent)
        const log: string[] = []
        // the path runs from the target outward: the child's Tap is admitted
        // first, and its onPress blurs before the parent's Pan is reached
        use(
            new Tap({
                onPress: () => {
                    log.push('tap.press')
                    window.dispatchEvent(new Event('blur'))
                },
                onFail: (reason) => void log.push(`tap.fail ${reason}`),
            })
        ).attach(child)
        const pan = use(new Pan(handlers(log, 'pan')))
        pan.attach(parent)
        const finger = new Finger()
        finger.down(child, 0, 0, 0)
        finger.move(child, 40, 0, 8)
        finger.up(child, 40, 0, 16)
        expect(log).toEqual(['tap.press', 'tap.fail blur'])
        expect(pan.state).toBe('possible')
    })

    it('the ended pointer is not resurrected, and the next press works', () => {
        const element = mount()
        const log: string[] = []
        let blurOnce = true
        const pan = use(
            new Pan({
                ...handlers(log),
                onPress: () => {
                    log.push('press')
                    if (blurOnce) window.dispatchEvent(new Event('blur'))
                    blurOnce = false
                },
            })
        )
        pan.attach(element)
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        // a move of the forgotten pointer reaches nobody
        finger.move(element, 40, 0, 8)
        finger.up(element, 40, 0, 16)
        expect(log).toEqual(['press', 'fail blur'])
        log.length = 0
        finger.down(element, 0, 0, 100)
        finger.move(element, 10, 0, 108)
        finger.up(element, 10, 0, 116)
        expect(log).toEqual(['press', 'begin 10,0', 'end 10,0'])
    })
})

describe('coalesced criteria (G-2.4, G-4.1)', () => {
    it('the along-axis crossing reached first in the coalesced samples wins', () => {
        const element = mount()
        const log: string[] = []
        use(new Pan({ axis: 'x', ...handlers(log) })).attach(element)
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        finger.move(element, 0, 20, 16, {
            coalesced: [{ x: 5, y: 0, time: 8 }],
        })
        // begins at the event's dispatched position
        expect(log).toEqual(['press', 'begin 0,20'])
    })

    it('criteria met in one press do not carry into the next press', () => {
        const element = mount()
        const log: string[] = []
        const pan = use(new Pan({ axis: 'x', ...handlers(log) }))
        pan.attach(element)
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        finger.move(element, 0, 20, 16, {
            coalesced: [{ x: 5, y: 0, time: 8 }],
        })
        finger.up(element, 0, 20, 24)
        log.length = 0
        finger.down(element, 0, 0, 32)
        finger.move(element, 1, 0, 40) // under the 4 px touch slop
        expect(log).toEqual(['press'])
        expect(pan.state).toBe('possible')
        finger.move(element, 4, 0, 48)
        expect(log).toEqual(['press', 'begin 4,0'])
    })
})

describe('recognition at the up sample arms the click canceller (G-4.1, G-5.6)', () => {
    it('a Pan that begins at the up sample cancels the following pointer click', () => {
        const element = mount()
        const log: string[] = []
        use(new Pan(handlers(log))).attach(element)
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        finger.up(element, 20, 0, 16)
        expect(log).toEqual(['press', 'begin 20,0', 'end 20,0'])
        expect(click(element).defaultPrevented).toBe(true)
        // one click only: the next one goes through
        expect(click(element).defaultPrevented).toBe(false)
    })

    it('a lift inside the slop recognizes nothing and leaves the click alone', () => {
        const element = mount()
        const log: string[] = []
        use(new Pan(handlers(log))).attach(element)
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        finger.up(element, 2, 0, 16)
        expect(log[0]).toBe('press')
        expect(log.some((entry) => entry.startsWith('begin'))).toBe(false)
        expect(click(element).defaultPrevented).toBe(false)
    })

    it('a Tap recognized at the lift does not arm the canceller', () => {
        const element = mount()
        const log: string[] = []
        use(new Tap({ onRecognize: () => void log.push('tap') })).attach(
            element
        )
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        finger.up(element, 2, 0, 16)
        expect(log).toEqual(['tap'])
        expect(click(element).defaultPrevented).toBe(false)
    })
})

describe('a disconnected participant at the lift (G-2.1)', () => {
    it('a live Pan whose element left the document ends with unmount, not a release', () => {
        const element = mount()
        const log: string[] = []
        use(new Pan(handlers(log))).attach(element)
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        finger.move(element, 20, 0, 8)
        element.remove()
        finger.up(document.body, 30, 0, 16)
        expect(log).toEqual(['press', 'begin 20,0', 'cancel unmount'])
        expect(click(document.body).defaultPrevented).toBe(false)
    })

    it('a pointercancel after the element left reports unmount as well', () => {
        const element = mount()
        const log: string[] = []
        use(new Pan(handlers(log))).attach(element)
        const finger = new Finger()
        finger.down(element, 0, 0, 0)
        element.remove()
        finger.cancel(document.body, 8)
        expect(log).toEqual(['press', 'fail unmount'])
    })

    it('one connected participant keeps the normal release', () => {
        const parent = mount()
        const child = mount(parent)
        const log: string[] = []
        use(new Pan(handlers(log, 'outer'))).attach(parent)
        use(new Tap({ onFail: (r) => void log.push(`tap.fail ${r}`) })).attach(
            child
        )
        const finger = new Finger()
        finger.down(child, 0, 0, 0)
        finger.move(child, 20, 0, 8)
        child.remove()
        finger.up(parent, 30, 0, 16)
        expect(log).toContain('outer.end 30,0')
        expect(log).not.toContain('outer.cancel unmount')
    })
})

describe('wrong-type kinematic input is a coded error (G-6.5)', () => {
    it.each([
        null,
        undefined,
        42,
        'points',
        { length: 1, 0: 1 },
    ])('snapTarget(0, 0, %o) throws ANI_GESTURE_INVALID_OPTIONS', (points) => {
        let error: unknown
        try {
            snapTarget(0, 0, points as unknown as number[])
        } catch (caught) {
            error = caught
        }
        expect(error).toBeInstanceOf(RangeError)
        expect(error).toHaveProperty('code', 'ANI_GESTURE_INVALID_OPTIONS')
    })
})

describe('a replacement press admitted by an end handler (G-2.1, G-3.2; T-002)', () => {
    it('survives the old press cleanup and receives exactly one terminal', () => {
        const first = mount()
        const second = mount()
        const log: string[] = []
        const finger = new Finger()
        use(new Pan(handlers(log, 'second'))).attach(second)
        use(
            new Pan({
                ...handlers(log, 'first'),
                onEnd: () => {
                    log.push('first.end')
                    finger.down(second, 0, 0, 32)
                },
            })
        ).attach(first)
        finger.down(first, 0, 0, 0)
        finger.move(first, 20, 0, 8)
        finger.up(first, 20, 0, 16)
        finger.move(second, 20, 0, 40)
        finger.up(second, 20, 0, 48)
        expect(log).toEqual([
            'first.press',
            'first.begin 20,0',
            'first.end',
            'second.press',
            'second.begin 20,0',
            'second.end 20,0',
        ])
    })

    it('the recognizer still delivering a terminal does not take a replacement; the next press works', () => {
        // one sequence at a time (G-3): during its own onRecognize the Tap still
        // holds the old pointer, so the replacement is not admitted, and no
        // stale terminal arrives for it later
        const element = mount()
        const log: string[] = []
        const finger = new Finger()
        let again = true
        use(
            new Tap({
                onRecognize: () => {
                    log.push('tap')
                    if (again) finger.down(element, 5, 5, 20)
                    again = false
                },
                onFail: (reason) => void log.push(`fail ${reason}`),
            })
        ).attach(element)
        finger.down(element, 0, 0, 0)
        finger.up(element, 0, 0, 10)
        finger.up(element, 5, 5, 30)
        expect(log).toEqual(['tap'])
        finger.down(element, 0, 0, 400)
        finger.up(element, 0, 0, 410)
        expect(log).toEqual(['tap', 'tap'])
    })
})

type TwoPointer = PinchEvent | RotationEvent
const scalarVelocity = (event: TwoPointer) =>
    'scaleVelocity' in event ? event.scaleVelocity : event.rotationVelocity

describe.each([
    [
        'Pinch',
        (on: (e: TwoPointer) => void) => new Pinch({ onEnd: on }),
        120,
        0,
    ],
    [
        'Rotation',
        (on: (e: TwoPointer) => void) => new Rotation({ onEnd: on }),
        100,
        20,
    ],
] as const)('%s: the release is the lift event (G-1.4, G-6.1; T-001)', (_name, make, bx, by) => {
    function press(liftAt: number): TwoPointer {
        const element = mount()
        const ends: TwoPointer[] = []
        use(make((event) => void ends.push(event))).attach(element)
        const a = new Finger('touch', 1, true)
        const b = new Finger('touch', 2, false)
        a.down(element, 0, 0, 0)
        b.down(element, 100, 0, 0)
        b.move(element, bx, by, 8)
        b.move(element, bx + 4, by + 4, 16)
        a.up(element, 0, 0, liftAt)
        b.up(element, bx + 4, by + 4, liftAt + 1)
        expect(ends).toHaveLength(1)
        return ends[0]!
    }

    it('reports the time of the lift that ends it', () => {
        expect(press(20).time).toBe(20)
        expect(press(1000).time).toBe(1000)
    })

    it('keeps its velocity at most 100 ms after the newest sample, and reads 0 after', () => {
        const fresh = press(16 + 100)
        const stale = press(16 + 101)
        expect(scalarVelocity(fresh)).not.toBe(0)
        expect(scalarVelocity(fresh)).toBe(scalarVelocity(press(20)))
        expect(scalarVelocity(stale)).toBe(0)
        expect(stale.velocity).toEqual({ x: 0, y: 0 })
    })

    it('the lift moves no value: scale, rotation and translation are those of the last move', () => {
        const early = press(20)
        const late = press(1000)
        expect(late.translation).toEqual(early.translation)
        if ('scale' in late && 'scale' in early)
            expect(late.scale).toBe(early.scale)
        if ('rotation' in late && 'rotation' in early)
            expect(late.rotation).toBe(early.rotation)
        expect(late.pointers).toBe(1)
    })
})
