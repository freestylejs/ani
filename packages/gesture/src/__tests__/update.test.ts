// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { GestureRangeError } from '../errors'
import { Pan, type PanOptions, Tap } from '../index'
import { TouchActionLease } from '../lease/lease'
import { Finger, installDomCleanup, ManualClock, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup()

/**
 * A binding calls `update()` after every render with the same options and
 * fresh closures (G-10.1). Such an update swaps the handlers; anything else
 * goes through validation, the cycle check and the touch-action lease.
 */
function bound() {
    const el = mount()
    const tap = use(new Tap({ timers: new ManualClock() }))
    const seen: string[] = []
    const options = (tag: string) => ({
        axis: 'x' as const,
        slop: 8,
        simultaneousWith: [tap],
        onChange: () => void seen.push(tag),
    })
    const pan = use(new Pan(options('first')))
    pan.attach(el)
    const refresh = vi.spyOn(TouchActionLease.prototype, 'refresh')
    return { el, options, pan, refresh, seen, tap }
}

const invalid = (call: () => unknown): GestureRangeError => {
    try {
        call()
    } catch (error) {
        return error as GestureRangeError
    }
    throw new Error('expected a throw')
}

describe('update() with only new handlers (G-3.2, G-10.1)', () => {
    it('swaps them without the lease refresh, though the relation array is fresh', () => {
        const { el, options, pan, refresh, seen } = bound()
        pan.update(options('second'))
        // a JavaScript caller clears a handler with undefined
        pan.update({
            ...options('third'),
            onEnd: undefined,
        } as unknown as PanOptions)
        expect(refresh).not.toHaveBeenCalled()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 9, 0, 8)
        f.move(el, 12, 0, 16)
        expect(seen).toEqual(['third'])
    })

    it("keeps the options it skipped: a later handler swap leaves an earlier change's effect", () => {
        const { el, pan, seen } = bound()
        pan.update({ slop: 40 })
        pan.update({ onChange: () => void seen.push('late') })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 12, 0, 8)
        expect(seen).toEqual([])
        f.move(el, 41, 0, 16)
        f.move(el, 44, 0, 24)
        expect(seen).toEqual(['late'])
    })

    it("swaps Tap's onRecognize too", () => {
        const el = mount()
        const seen: string[] = []
        const tap = use(
            new Tap({
                timers: new ManualClock(),
                onRecognize: () => void seen.push('first'),
            })
        )
        tap.attach(el)
        const refresh = vi.spyOn(TouchActionLease.prototype, 'refresh')
        tap.update({ onRecognize: () => void seen.push('second') })
        expect(refresh).not.toHaveBeenCalled()
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.up(el, 0, 0, 50)
        expect(seen).toEqual(['second'])
    })
})

describe('update() with any other change (G-6.5)', () => {
    it.each<[string, PanOptions]>([
        ['a scalar', { axis: 'y' }],
        ['an array member', { simultaneousWith: [] }],
        [
            'an option cleared to undefined',
            { axis: undefined } as unknown as PanOptions,
        ],
        ['a slop object, even of the same value', { slop: { touch: 8 } }],
        ['enabled', { enabled: false }],
    ])('%s goes through the lease refresh', (_name, change) => {
        const { options, pan, refresh } = bound()
        pan.update({ ...options('second'), ...change })
        expect(refresh).toHaveBeenCalledTimes(1)
    })

    it('is validated: a bad value or a handler that is not a function throws and changes nothing', () => {
        const { el, options, pan, seen } = bound()
        expect(
            invalid(() => pan.update({ ...options('bad'), slop: -1 })).code
        ).toBe('ANI_GESTURE_INVALID_OPTIONS')
        expect(
            invalid(() => pan.update({ onChange: 3 as unknown as () => void }))
                .code
        ).toBe('ANI_GESTURE_INVALID_OPTIONS')
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 9, 0, 8)
        f.move(el, 12, 0, 16)
        expect(seen).toEqual(['first'])
    })

    it('applies a slop object changed in place and given again: validation resolves a copy of it', () => {
        const el = mount()
        const seen: string[] = []
        const slop = { touch: 4 }
        const pan = use(
            new Pan({ slop, onBegin: () => void seen.push('begin') })
        )
        pan.attach(el)
        slop.touch = 40
        pan.update({ slop })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 12, 0, 8)
        expect(seen).toEqual([])
        f.move(el, 41, 0, 16)
        expect(seen).toEqual(['begin'])
        slop.touch = -1
        expect(invalid(() => pan.update({ slop })).code).toBe(
            'ANI_GESTURE_INVALID_OPTIONS'
        )
    })

    it('compares a later update with the options as last applied', () => {
        const { el, pan, seen } = bound()
        expect(el.style.touchAction).toBe('pan-y')
        pan.update({ axis: 'y' })
        expect(el.style.touchAction).toBe('pan-x')
        // back to the constructor's value: a change from the applied 'y'
        pan.update({ axis: 'x' })
        expect(el.style.touchAction).toBe('pan-y')
        pan.update({ slop: 40 })
        pan.update({ axis: 'y' })
        // the slop of the update before stays: a 12 px move along y begins nothing
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 0, 12, 8)
        expect(seen).toEqual([])
        f.move(el, 0, 41, 16)
        f.move(el, 0, 44, 24)
        expect(seen).toEqual(['first'])
    })

    it('is checked for a requireFailureOf cycle', () => {
        const a = use(new Tap({ timers: new ManualClock() }))
        const b = use(
            new Tap({ timers: new ManualClock(), requireFailureOf: [a] })
        )
        expect(() => a.update({ requireFailureOf: [b] })).toThrow(RangeError)
    })
})
