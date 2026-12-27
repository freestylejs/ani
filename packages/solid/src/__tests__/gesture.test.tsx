// @vitest-environment jsdom

// The tests of React's gesture hooks (G-10.1), for what Solid does in their place.
import { Pan } from '@freestylejs/ani-gesture'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import { createSignal, Show } from 'solid-js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLongPress, usePan, usePinch, useRotation, useTap } from '../gesture'
import { act, hearsNothing, mount } from './helpers'

hearsNothing()

let restoreCapture: (() => void) | undefined
beforeEach(() => {
    restoreCapture = stubPointerCapture()
})
afterEach(() => restoreCapture?.())

type Handlers = {
    onBegin?: () => void
    onCancel?: (e: unknown, reason: string) => void
    onChange?: () => void
    slop?: number
    simultaneousWith?: readonly object[]
}

const CASES = [
    {
        name: 'usePinch',
        use: usePinch,
        meet: (b: Finger, el: Element, t: number) =>
            void b.move(el, 210, 100, t),
    },
    {
        name: 'useRotation',
        use: useRotation,
        meet: (b: Finger, el: Element, t: number) =>
            void b.move(el, 200, 110, t),
    },
] as const

describe.each(CASES)('$name', (c) => {
    let recognizer: { state: string }
    function Probe(props: { options: Handlers; shown?: boolean }) {
        const own = (c.use as typeof usePinch)(() => props.options as never)
        recognizer = own
        return (
            <Show when={props.shown !== false}>
                <div ref={own.attach} />
            </Show>
        )
    }
    const target = (container: HTMLElement) =>
        container.firstElementChild as HTMLElement
    const touch = (el: Element, t0 = 0) => {
        const A = new Finger({ kind: 'touch', id: 1, primary: true })
        const B = new Finger({ kind: 'touch', id: 2, primary: false })
        A.down(el, 100, 100, t0)
        B.down(el, 200, 100, t0)
        return { A, B }
    }

    it('binds the element through ref={x.attach}: the gesture runs, and touch-action none is derived', async () => {
        const onBegin = vi.fn()
        const view = await mount(Probe, { options: { onBegin } })
        const el = target(view.container)
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
        const { B } = touch(el)
        c.meet(B, el, 8)
        expect(onBegin).toHaveBeenCalledTimes(1)
        await view.unmount()
    })

    it('goes by the latest options: new handlers and a new slop apply at the next event', async () => {
        const first = vi.fn()
        const second = vi.fn()
        const view = await mount(Probe, {
            options: { onBegin: first, slop: 1000 } as Handlers,
        })
        const el = target(view.container)
        const { A, B } = touch(el)
        c.meet(B, el, 8) // under a slop of 1000: nothing
        expect(first).not.toHaveBeenCalled()
        await view.rerender({ options: { onBegin: second, slop: 4 } })
        c.meet(B, el, 16)
        c.meet(B, el, 24)
        expect(first).not.toHaveBeenCalled()
        expect(second).toHaveBeenCalledTimes(1)
        A.up(el, 100, 100, 32)
        B.up(el, 210, 100, 40)
        await view.unmount()
    })

    it('fresh handlers and a fresh relation array of the same members swap the handlers (G-3.2)', async () => {
        const partner = new Pan()
        const calls: string[] = []
        const options = (tag: string): Handlers => ({
            onBegin: () => void calls.push(tag),
            slop: 4,
            simultaneousWith: [partner],
        })
        const view = await mount(Probe, { options: options('first') })
        for (const tag of ['second', 'third', 'fourth'])
            await view.rerender({ options: options(tag) })
        const el = target(view.container)
        const { A, B } = touch(el)
        c.meet(B, el, 8)
        expect(calls).toEqual(['fourth'])
        A.up(el, 100, 100, 16)
        B.up(el, 210, 100, 24)
        await view.unmount()
    })

    it('the end of the component detaches: touch-action is restored; a live gesture is cancelled with unmount', async () => {
        const onCancel = vi.fn()
        const view = await mount(Probe, { options: { onCancel } })
        const el = target(view.container)
        const { B } = touch(el)
        c.meet(B, el, 8)
        await view.unmount()
        expect(onCancel).toHaveBeenCalledTimes(1)
        expect(onCancel.mock.calls[0]![1]).toBe('unmount')
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        expect(recognizer.state).toBe('possible')
    })

    it('so does the end of its element alone, and another element is bound', async () => {
        const onCancel = vi.fn()
        const onBegin = vi.fn()
        const options = { onCancel, onBegin }
        const view = await mount(Probe, { options, shown: true })
        const el = target(view.container)
        const { B } = touch(el)
        c.meet(B, el, 8)
        await view.rerender({ options, shown: false })
        expect(onCancel.mock.calls.map(([, why]) => why)).toEqual(['unmount'])
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        await view.rerender({ options, shown: true })
        const other = target(view.container)
        expect(other).not.toBe(el)
        const again = touch(other, 100)
        c.meet(again.B, other, 108)
        expect(onBegin).toHaveBeenCalledTimes(2)
        await view.unmount()
    })
})

it('a Pan moves a signal, and options that read one are followed', async () => {
    const [enabled, enable] = createSignal(true)
    const [x, setX] = createSignal(0)
    function Drag() {
        const pan = usePan(() => ({
            enabled: enabled(),
            threshold: 0,
            onChange: (e) => setX(e.translation.x),
        }))
        return <div ref={pan.attach}>{x()}</div>
    }
    const view = await mount(Drag)
    const el = view.container.firstElementChild as HTMLElement
    const finger = new Finger({ kind: 'touch', id: 1, primary: true })
    finger.down(el, 0, 0, 0)
    finger.move(el, 20, 0, 8)
    finger.move(el, 40, 0, 16)
    await act()
    expect(Number(el.textContent)).toBeGreaterThan(0)
    const before = el.textContent
    await act(() => enable(false))
    finger.move(el, 90, 0, 24)
    await act()
    expect(el.textContent).toBe(before)
    await view.unmount()
})

it('a Tap and a LongPress of one element, through an array of refs', async () => {
    const onTap = vi.fn()
    function Button() {
        const hold = useLongPress()
        const tap = useTap({ onRecognize: onTap })
        return <button type="button" ref={[hold.attach, tap.attach]} />
    }
    const view = await mount(Button)
    const el = view.container.firstElementChild as HTMLElement
    const finger = new Finger({ kind: 'touch', id: 1, primary: true })
    finger.down(el, 5, 5, 0)
    finger.up(el, 5, 5, 40)
    expect(onTap).toHaveBeenCalledTimes(1)
    await view.unmount()
})
