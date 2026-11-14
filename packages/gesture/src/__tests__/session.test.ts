// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GestureCancelReason, GestureFrame } from '../gesture'
import { createPointerSession, type PointerSessionHandlers } from '../session'
import { captures, pointerEvent, stubPointerCapture } from './pointer'

stubPointerCapture()

let element: HTMLElement
const ends: GestureFrame[] = []
const cancels: GestureCancelReason[] = []
const keys: [string, GestureFrame | null][] = []

const handlers = (
    extra: Partial<PointerSessionHandlers> = {}
): PointerSessionHandlers => ({
    onStart: () => undefined,
    onMove: () => undefined,
    onEnd: (frame) => void ends.push(frame),
    onCancel: (_, reason) => void cancels.push(reason),
    onKey: (event, frame) => void keys.push([event.key, frame]),
    ...extra,
})

const fire = (type: string, x: number, y: number, t: number, o = {}) =>
    element.dispatchEvent(pointerEvent(type, x, y, t, o))
const key = (name: string) =>
    element.dispatchEvent(new KeyboardEvent('keydown', { key: name }))

beforeEach(() => {
    element = document.createElement('div')
    document.body.append(element)
    ends.length = 0
    cancels.length = 0
    keys.length = 0
})
afterEach(() => {
    element.remove()
    vi.restoreAllMocks()
})

describe('createPointerSession', () => {
    it('binds the element: a press, moves and a release make one gesture', () => {
        const session = createPointerSession(element, handlers())
        fire('pointerdown', 0, 0, 100)
        expect(session.active).toBe(true)
        expect(captures.get(element)).toBe(1)
        fire('pointermove', 20, 0, 116)
        fire('pointerup', 40, 0, 132)
        expect(session.active).toBe(false)
        expect(ends).toHaveLength(1)
        expect(ends[0]).toMatchObject({ dx: 40, distance: 40 })
        expect(ends[0]!.velocity.x).toBeCloseTo(1250, 6)
        session.destroy()
    })

    it('pointercancel and lostpointercapture end the gesture with their reasons', () => {
        const session = createPointerSession(element, handlers())
        fire('pointerdown', 0, 0, 100)
        fire('pointercancel', 0, 0, 110)
        fire('pointerdown', 0, 0, 200)
        fire('lostpointercapture', 0, 0, 210)
        expect(cancels).toEqual(['cancel', 'lost-capture'])
        session.destroy()
    })

    it('keydown reaches onKey with the live frame, or null when idle; a key can cancel', () => {
        const session = createPointerSession(
            element,
            handlers({
                onKey(event, frame) {
                    keys.push([event.key, frame])
                    if (event.key === 'Escape') session.cancel()
                },
            })
        )
        key('ArrowUp')
        fire('pointerdown', 0, 0, 100)
        fire('pointermove', 12, 0, 116)
        key('Escape')
        expect(keys[0]).toEqual(['ArrowUp', null])
        expect(keys[1]![0]).toBe('Escape')
        expect(keys[1]![1]).toMatchObject({ dx: 12 })
        expect(cancels).toEqual(['cancel'])
        key('ArrowDown')
        expect(keys[2]).toEqual(['ArrowDown', null])
        session.destroy()
    })

    it('a declined start leaves no live frame for onKey', () => {
        const session = createPointerSession(
            element,
            handlers({ onStart: () => false })
        )
        fire('pointerdown', 0, 0, 100)
        key('a')
        expect(keys).toEqual([['a', null]])
        session.destroy()
    })

    it('window blur cancels with blur', () => {
        const session = createPointerSession(element, handlers())
        fire('pointerdown', 0, 0, 100)
        window.dispatchEvent(new Event('blur'))
        expect(cancels).toEqual(['blur'])
        session.destroy()
    })

    it('update swaps the handlers, including disabled and axis', () => {
        const session = createPointerSession(element, handlers())
        session.update(handlers({ disabled: true }))
        fire('pointerdown', 0, 0, 100)
        expect(session.active).toBe(false)
        session.update(handlers({ axis: 'x' }))
        fire('pointerdown', 0, 0, 200, { kind: 'touch' })
        fire('pointermove', 0, 10, 216, { kind: 'touch' })
        expect(cancels).toEqual(['axis'])
        session.destroy()
    })

    it('destroy cancels a live gesture with unmount, unbinds everything and is idempotent', () => {
        const remove = vi.spyOn(element, 'removeEventListener')
        const session = createPointerSession(element, handlers())
        fire('pointerdown', 0, 0, 100)
        session.destroy()
        session.destroy()
        expect(cancels).toEqual(['unmount'])
        expect(remove).toHaveBeenCalledTimes(6)
        fire('pointerdown', 0, 0, 200)
        window.dispatchEvent(new Event('blur'))
        key('a')
        expect(session.active).toBe(false)
        expect(cancels).toEqual(['unmount'])
        expect(keys).toEqual([])
    })

    it('an element without a window binds its own events only', () => {
        const doc = document.implementation.createHTMLDocument('')
        const orphan = doc.createElement('div')
        doc.body.append(orphan)
        const session = createPointerSession(orphan, handlers())
        expect(session.active).toBe(false)
        session.destroy()
    })
})
