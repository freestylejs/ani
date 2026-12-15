// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import type { GestureRangeError } from '../errors'
import { Pan, Tap } from '../index'
import { PressPromotion } from '../lease/promotion'
import { Finger, installDomCleanup, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

/**
 * The press promotion (G-5.9): `will-change` from the `pointerdown` that
 * starts a press to its terminal, ref-counted per element, never over an
 * inline value, restored byte for byte while the value is still the one
 * written.
 */

stubPointerCapture()
installDomCleanup()

const hint = (el: HTMLElement): [string, string] => [
    el.style.getPropertyValue('will-change'),
    el.style.getPropertyPriority('will-change'),
]

function panOn(options: ConstructorParameters<typeof Pan>[0], css = '') {
    const el = mount()
    el.style.cssText = css
    const seen: [string, string][] = []
    const pan = use(
        new Pan({
            onPress: () => void seen.push(hint(el)),
            // the touch-action lease has its own rows (G-5.4)
            touchAction: false,
            ...options,
        })
    )
    pan.attach(el)
    return { el, pan, seen }
}

describe('press promotion (G-5.9)', () => {
    it('is off by default: a whole press writes no will-change', () => {
        const { el } = panOn({}, 'color: red;')
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        f.move(el, 30, 0, 16)
        expect(hint(el)).toEqual(['', ''])
        f.up(el, 30, 0, 32)
        expect(el.style.cssText).toBe('color: red;')
    })

    it('is in place at pointerdown, before onPress, holds through the moves and is removed byte for byte at the end', () => {
        const css = 'color: red; margin-left: 2px;'
        const { el, seen } = panOn({ promote: 'transform' }, css)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        expect(seen).toEqual([['transform', '']])
        f.move(el, 30, 0, 16)
        f.move(el, 60, 0, 32)
        expect(hint(el)).toEqual(['transform', ''])
        f.up(el, 60, 0, 48)
        expect(el.style.cssText).toBe(css)
    })

    it('is removed at a cancel and at a failure', () => {
        const css = 'color: red;'
        const cancelled = panOn({ promote: 'transform' }, css)
        const a = new Finger('touch', 1)
        a.down(cancelled.el, 0, 0, 0)
        a.move(cancelled.el, 30, 0, 16)
        a.cancel(cancelled.el, 32)
        expect(cancelled.el.style.cssText).toBe(css)

        const failed = panOn({ promote: 'transform' }, css)
        const b = new Finger('touch', 2)
        b.down(failed.el, 0, 0, 100)
        expect(hint(failed.el)).toEqual(['transform', ''])
        // lifted inside the slop: the pan fails
        b.up(failed.el, 1, 0, 116)
        expect(failed.el.style.cssText).toBe(css)
    })

    it('never writes over an inline will-change, including an important one', () => {
        for (const css of [
            'will-change: opacity;',
            'will-change: translate, scale !important;',
        ]) {
            const { el } = panOn({ promote: 'transform' }, css)
            const f = new Finger('touch')
            f.down(el, 0, 0, 0)
            f.move(el, 30, 0, 16)
            f.up(el, 30, 0, 32)
            expect(el.style.cssText).toBe(css)
            el.remove()
        }
    })

    it('two recognizers on one element share one write, removed at the last terminal', () => {
        const el = mount()
        el.style.cssText = 'color: red;'
        const writes: string[] = []
        const set = el.style.setProperty.bind(el.style)
        el.style.setProperty = (p, v, priority) => {
            if (p === 'will-change') writes.push(String(v))
            set(p, v, priority)
        }
        const tap = use(new Tap({ promote: 'opacity', touchAction: false }))
        const pan = use(new Pan({ promote: 'transform', touchAction: false }))
        tap.attach(el)
        pan.attach(el)
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        // the first pressing member's value is the one in force
        expect(hint(el)[0]).not.toBe('')
        // the pan wins: the tap fails, the pan's press still holds the layer
        f.move(el, 40, 0, 16)
        expect(tap.state).toBe('failed')
        expect(hint(el)[0]).not.toBe('')
        f.up(el, 40, 0, 32)
        expect(writes).toHaveLength(1)
        expect(el.style.cssText).toBe('color: red;')
    })

    it('a value someone else wrote during the press is theirs: it is not removed', () => {
        const { el } = panOn({ promote: 'transform' })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        el.style.setProperty('will-change', 'translate, scale', 'important')
        f.move(el, 30, 0, 16)
        f.up(el, 30, 0, 32)
        expect(hint(el)).toEqual(['translate, scale', 'important'])
    })

    it('a plain value someone else wrote during the press is theirs too', () => {
        const { el } = panOn({ promote: 'transform' })
        const f = new Finger('touch')
        f.down(el, 0, 0, 0)
        el.style.setProperty('will-change', 'opacity')
        f.up(el, 0, 0, 16)
        expect(hint(el)).toEqual(['opacity', ''])
    })

    it('gives back the value as the declaration reads it, not as it was named', () => {
        // a browser serializes the list it keeps ('a,b' reads 'a, b') and
        // drops a value it rejects; jsdom does neither, so a style that does
        let value = ''
        const style = {
            getPropertyValue: () => value,
            getPropertyPriority: () => '',
            setProperty: (_: string, v: string) => {
                value =
                    v === 'auto, transform' ? '' : v.split(/\s*,\s*/).join(', ')
            },
            removeProperty: () => {
                value = ''
                return ''
            },
        }
        const el = { style } as unknown as Element
        const member = {}
        PressPromotion.press(el, member, 'transform,opacity')
        expect(value).toBe('transform, opacity')
        PressPromotion.release(el, member)
        expect(value).toBe('')
        // a rejected value wrote nothing, so nothing is given back
        PressPromotion.press(el, member, 'auto, transform')
        value = 'opacity'
        PressPromotion.release(el, member)
        expect(value).toBe('opacity')
    })

    it('a detach mid-press and turning promote off mid-press give it back', async () => {
        const detached = panOn({ promote: 'transform' }, 'color: red;')
        const a = new Finger('touch', 1)
        a.down(detached.el, 0, 0, 0)
        a.move(detached.el, 30, 0, 16)
        detached.pan.attach(null)
        await Promise.resolve()
        expect(detached.el.style.cssText).toBe('color: red;')

        const updated = panOn({ promote: 'transform' }, 'color: red;')
        const b = new Finger('touch', 2)
        b.down(updated.el, 0, 0, 100)
        updated.pan.update({ promote: undefined })
        expect(updated.el.style.cssText).toBe('color: red;')
        b.up(updated.el, 0, 0, 116)
    })

    it('rejects a promote that is not a non-empty string', () => {
        for (const promote of ['', '  ', 4, true]) {
            let error: GestureRangeError | null = null
            try {
                new Pan({ promote: promote as string })
            } catch (e) {
                error = e as GestureRangeError
            }
            expect(error?.code).toBe('ANI_GESTURE_INVALID_OPTIONS')
        }
    })
})
