// @vitest-environment jsdom
/**
 * The hot path reads nothing (G-9.1 "allocation and read count", the unit part):
 * a live press costs no `getComputedStyle` and no layout read per event. An
 * allocation count is not practical in a unit test; the browser tier holds it.
 */
import { describe, expect, it, vi } from 'vitest'
import { LongPress, Pan, Tap } from '../index'
import { PointerTracker } from '../tracker/tracker'
import { Finger, installDomCleanup, ManualClock, mount, use } from './harness'
import { stubPointerCapture } from './pointer'

stubPointerCapture()
installDomCleanup(() => PointerTracker.for(document).setDiagnostic(null))

const LAYOUT_GETTERS = [
    'offsetTop',
    'offsetLeft',
    'offsetWidth',
    'offsetHeight',
    'offsetParent',
    'clientTop',
    'clientLeft',
    'clientWidth',
    'clientHeight',
    'scrollTop',
    'scrollLeft',
    'scrollWidth',
    'scrollHeight',
] as const
const LAYOUT_METHODS = ['getBoundingClientRect', 'getClientRects'] as const

/** The object on `element`'s prototype chain that defines `name`. */
function owner(name: string): object {
    for (
        let p: object | null = HTMLElement.prototype;
        p;
        p = Object.getPrototypeOf(p)
    )
        if (Object.getOwnPropertyDescriptor(p, name)) return p
    throw new Error(`${name} is not defined on elements`)
}

function spies() {
    const style = vi.spyOn(document.defaultView!, 'getComputedStyle')
    const layout = [
        ...LAYOUT_METHODS.map((name) => vi.spyOn(Element.prototype, name)),
        ...LAYOUT_GETTERS.map((name) =>
            vi.spyOn(
                owner(name) as Record<string, unknown>,
                name as never,
                'get' as never
            )
        ),
    ]
    const layoutCalls = () =>
        layout.reduce((n, s) => n + s.mock.calls.length, 0)
    const reset = () => {
        style.mockClear()
        for (const s of layout) s.mockClear()
    }
    return { style, layoutCalls, reset }
}

function setup() {
    const clock = new ManualClock()
    const el = mount()
    const child = mount(el)
    const log: string[] = []
    const pan = use(new Pan({ onChange: () => log.push('change') }))
    const tap = use(new Tap({ clock }))
    const press = use(new LongPress({ clock, track: true }))
    pan.attach(el)
    tap.attach(el)
    press.attach(el)
    return { el, child, log, clock }
}

describe('a live press reads no style and no layout (G-5.4, G-9.1)', () => {
    it('without a diagnostic sink, nothing at all from the down to the up', () => {
        const { child, log } = setup()
        const read = spies()
        read.reset()
        const f = new Finger('touch')
        f.down(child, 100, 100, 0)
        for (let i = 1; i <= 30; i++) f.move(child, 100 + i * 3, 100, i * 8)
        f.up(child, 200, 100, 248)
        expect(log.length).toBeGreaterThan(10) // the Pan did begin and change
        expect(read.style).not.toHaveBeenCalled()
        expect(read.layoutCalls()).toBe(0)
    })

    it('with a sink, style is read at the pointerdown only; layout never', () => {
        PointerTracker.for(document).setDiagnostic(() => undefined)
        const { child, log } = setup()
        const read = spies()
        read.reset()
        const f = new Finger('touch')
        f.down(child, 100, 100, 0)
        const afterDown = read.style.mock.calls.length
        expect(read.layoutCalls()).toBe(0)
        for (let i = 1; i <= 30; i++) f.move(child, 100 + i * 3, 100, i * 8)
        f.up(child, 200, 100, 248)
        expect(log.length).toBeGreaterThan(10)
        expect(read.style.mock.calls.length).toBe(afterDown)
        expect(read.layoutCalls()).toBe(0)
    })

    it('a pointercancel, a blur and a mouse press read nothing either', () => {
        const { child, el } = setup()
        const read = spies()
        read.reset()
        const touch = new Finger('touch', 1)
        touch.down(child, 0, 0, 0)
        touch.move(child, 30, 0, 8)
        touch.cancel(child, 16)
        const mouse = new Finger('mouse', 2)
        mouse.down(el, 0, 0, 100)
        mouse.move(el, 30, 0, 108)
        window.dispatchEvent(new Event('blur'))
        expect(read.style).not.toHaveBeenCalled()
        expect(read.layoutCalls()).toBe(0)
    })

    it('the spies see a read when there is one (control)', () => {
        const { el } = setup()
        const read = spies()
        read.reset()
        el.getBoundingClientRect()
        void el.offsetWidth
        document.defaultView!.getComputedStyle(el)
        expect(read.layoutCalls()).toBe(2)
        expect(read.style).toHaveBeenCalledTimes(1)
    })
})
