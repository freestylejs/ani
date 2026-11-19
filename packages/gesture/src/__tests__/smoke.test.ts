// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LongPress, Pan, Tap } from '../index'
import { captures, pointerEvent, stubPointerCapture } from './pointer'

stubPointerCapture()

function host(): HTMLElement {
    const el = document.createElement('div')
    document.body.appendChild(el)
    return el
}

afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
})

describe('smoke', () => {
    it('pan from the press, capture at began, end with velocity', () => {
        const el = host()
        const log: string[] = []
        const pan = new Pan({
            onPress: () => log.push('press'),
            onBegin: (e) => log.push(`begin ${e.translation.x}`),
            onChange: (e) => log.push(`change ${e.translation.x}`),
            onEnd: (e) =>
                log.push(`end ${e.translation.x} v${Math.round(e.velocity.x)}`),
        })
        pan.attach(el)
        el.dispatchEvent(
            pointerEvent('pointerdown', 100, 100, 1000, { kind: 'touch' })
        )
        expect(captures.get(el)).toBeUndefined()
        el.dispatchEvent(
            pointerEvent('pointermove', 102, 100, 1008, { kind: 'touch' })
        )
        el.dispatchEvent(
            pointerEvent('pointermove', 109, 100, 1016, { kind: 'touch' })
        )
        expect(captures.get(el)).toBe(1)
        el.dispatchEvent(
            pointerEvent('pointermove', 117, 100, 1024, { kind: 'touch' })
        )
        el.dispatchEvent(
            pointerEvent('pointerup', 125, 100, 1032, { kind: 'touch' })
        )
        // the lift moved the pointer: one change, then the end (G-3.2)
        expect(log).toEqual([
            'press',
            'begin 9',
            'change 17',
            'change 25',
            'end 25 v781',
        ])
        expect(pan.state).toBe('possible')
        expect(el.style.touchAction).toBe('none')
        pan.attach(null)
    })

    it('tap recognizes, pan fails lifted; exclusive', async () => {
        const el = host()
        const log: string[] = []
        const tap = new Tap({
            onRecognize: () => log.push('tap'),
            onFail: (r) => log.push(`tap-fail ${r}`),
        })
        const pan = new Pan({
            onFail: (r) => log.push(`pan-fail ${r}`),
            onBegin: () => log.push('pan'),
        })
        tap.attach(el)
        pan.attach(el)
        el.dispatchEvent(pointerEvent('pointerdown', 10, 10, 0))
        el.dispatchEvent(pointerEvent('pointermove', 12, 10, 10))
        el.dispatchEvent(pointerEvent('pointerup', 12, 10, 20))
        expect(log).toEqual(['pan-fail arbitration', 'tap'])
        log.length = 0
        el.dispatchEvent(pointerEvent('pointerdown', 10, 10, 100))
        el.dispatchEvent(pointerEvent('pointermove', 30, 10, 110))
        el.dispatchEvent(pointerEvent('pointerup', 30, 10, 120))
        expect(log).toEqual(['tap-fail slop', 'pan'])
    })

    it('long press begins after the hold and cancels contextmenu on touch', () => {
        vi.useFakeTimers()
        const el = host()
        const log: string[] = []
        const lp = new LongPress({
            onBegin: () => log.push('begin'),
            onEnd: () => log.push('end'),
        })
        lp.attach(el)
        el.dispatchEvent(
            pointerEvent('pointerdown', 10, 10, 0, { kind: 'touch' })
        )
        const menu = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        })
        el.dispatchEvent(menu)
        expect(menu.defaultPrevented).toBe(true)
        vi.advanceTimersByTime(499)
        expect(log).toEqual([])
        vi.advanceTimersByTime(1)
        expect(log).toEqual(['begin'])
        el.dispatchEvent(
            pointerEvent('pointerup', 12, 10, 600, { kind: 'touch' })
        )
        expect(log).toEqual(['begin', 'end'])
        const after = new MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
        })
        el.dispatchEvent(after)
        expect(after.defaultPrevented).toBe(false)
    })
})
