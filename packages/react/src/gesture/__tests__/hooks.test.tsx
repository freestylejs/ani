// @vitest-environment jsdom
/**
 * `usePinch` and `useRotation` (G-10.1): one stable instance per component, the
 * latest options passed to `update()` after every render, `ref={x.attach}` as a
 * stable callback ref, an unstable inline ref safe through its null-then-element
 * calls (G-3.5), StrictMode's double effects, and teardown on unmount.
 */
import { Pan } from '@freestylejs/ani-gesture'
import { Finger, stubPointerCapture } from '@freestylejs/ani-gesture/testing'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, mount } from '../../__tests__/helpers'
import { usePinch, useRotation } from '../index'

let restoreCapture: (() => void) | undefined
beforeEach(() => {
    restoreCapture = stubPointerCapture()
})
afterEach(() => restoreCapture?.())
afterEach(() => {
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

type Handlers = {
    onBegin?: () => void
    onCancel?: (e: unknown, reason: string) => void
    onChange?: () => void
}

interface Case {
    readonly name: 'usePinch' | 'useRotation'
    /** The hook, called with `options` (plus `slop`), rendering a div with `ref`. */
    readonly Probe: (props: {
        options: Handlers & {
            slop?: number
            simultaneousWith?: readonly object[]
        }
        seen: object[]
        inlineRef?: boolean
    }) => React.ReactElement
    /** B moves from (200, 100) so that the criteria are met by about 10 px. */
    meet(b: Finger, el: Element, t: number): void
}

function probe(use: typeof usePinch | typeof useRotation): Case['Probe'] {
    return function Probe({ options, seen, inlineRef }) {
        const recognizer = use(options as never)
        seen.push(recognizer)
        return inlineRef ? (
            <div data-testid="target" ref={(el) => recognizer.attach(el)} />
        ) : (
            <div data-testid="target" ref={recognizer.attach} />
        )
    }
}

const CASES: readonly Case[] = [
    {
        name: 'usePinch',
        Probe: probe(usePinch),
        meet: (b, el, t) => void b.move(el, 210, 100, t),
    },
    {
        name: 'useRotation',
        Probe: probe(useRotation),
        meet: (b, el, t) => void b.move(el, 200, 110, t),
    },
]

const target = (container: HTMLElement) =>
    container.querySelector('[data-testid="target"]') as HTMLElement
const flush = () =>
    act(async () => {
        // let the detach microtask and the effects settle
    })

describe.each(CASES)('$name', (c) => {
    const touch = (el: Element, t0 = 0) => {
        const A = new Finger({ kind: 'touch', id: 1, primary: true })
        const B = new Finger({ kind: 'touch', id: 2, primary: false })
        A.down(el, 100, 100, t0)
        B.down(el, 200, 100, t0)
        return { A, B }
    }

    it('creates one stable instance and returns it from every render', async () => {
        const seen: object[] = []
        const ui = (options: Handlers) => (
            <c.Probe options={options} seen={seen} />
        )
        const view = await mount(ui({}))
        await view.rerender(ui({}))
        await view.rerender(ui({}))
        expect(seen.length).toBeGreaterThanOrEqual(3)
        expect(new Set(seen).size).toBe(1)
        await view.unmount()
    })

    it('binds the element through ref={x.attach}: the gesture runs, and touch-action none is derived', async () => {
        const seen: object[] = []
        const onBegin = vi.fn()
        const view = await mount(<c.Probe options={{ onBegin }} seen={seen} />)
        const el = target(view.container)
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
        const { B } = touch(el)
        c.meet(B, el, 8)
        expect(onBegin).toHaveBeenCalledTimes(1)
        await view.unmount()
    })

    it('passes the latest options after every render: new handlers and a new slop apply at the next event', async () => {
        const seen: object[] = []
        const first = vi.fn()
        const second = vi.fn()
        const view = await mount(
            <c.Probe options={{ onBegin: first, slop: 1000 }} seen={seen} />
        )
        const el = target(view.container)
        const { A, B } = touch(el)
        c.meet(B, el, 8) // under a slop of 1000: nothing
        expect(first).not.toHaveBeenCalled()
        await view.rerender(
            <c.Probe options={{ onBegin: second, slop: 4 }} seen={seen} />
        )
        c.meet(B, el, 16)
        c.meet(B, el, 24)
        expect(first).not.toHaveBeenCalled()
        expect(second).toHaveBeenCalledTimes(1)
        A.up(el, 100, 100, 32)
        B.up(el, 210, 100, 40)
        await view.unmount()
    })

    it('a render with fresh handlers and a fresh relation array of the same members swaps the handlers (G-3.2)', async () => {
        const seen: object[] = []
        const partner = new Pan()
        const calls: string[] = []
        const ui = (tag: string) => (
            <c.Probe
                options={{
                    onBegin: () => void calls.push(tag),
                    slop: 4,
                    simultaneousWith: [partner],
                }}
                seen={seen}
            />
        )
        const view = await mount(ui('first'))
        for (const tag of ['second', 'third', 'fourth'])
            await view.rerender(ui(tag))
        const el = target(view.container)
        const { A, B } = touch(el)
        c.meet(B, el, 8)
        expect(calls).toEqual(['fourth'])
        A.up(el, 100, 100, 16)
        B.up(el, 210, 100, 24)
        await view.unmount()
    })

    it('an unmount detaches on a microtask: touch-action is restored; a live gesture is cancelled with unmount', async () => {
        const seen: object[] = []
        const onCancel = vi.fn()
        const view = await mount(<c.Probe options={{ onCancel }} seen={seen} />)
        const el = target(view.container)
        const { B } = touch(el)
        c.meet(B, el, 8)
        await view.unmount()
        await flush()
        expect(onCancel).toHaveBeenCalledTimes(1)
        expect(onCancel.mock.calls[0]![1]).toBe('unmount')
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        expect((seen[0] as { state: string }).state).toBe('possible')
    })

    it('an unstable inline ref (null, then the element, on every render) keeps a live gesture', async () => {
        const seen: object[] = []
        const onCancel = vi.fn()
        const onChange = vi.fn()
        const ui = (n: number) => (
            <c.Probe
                options={{ onCancel, onChange, slop: 4 + (n % 2) * 0 }}
                seen={seen}
                inlineRef={true}
            />
        )
        const view = await mount(ui(0))
        const el = target(view.container)
        const { A, B } = touch(el)
        c.meet(B, el, 8)
        for (let render = 1; render <= 3; render++) {
            await view.rerender(ui(render))
            await flush()
        }
        expect(onCancel).not.toHaveBeenCalled()
        // the recognizer is still live: the next move is a change
        const before = onChange.mock.calls.length
        B.move(
            el,
            c.name === 'usePinch' ? 220 : 200,
            c.name === 'usePinch' ? 100 : 120,
            16
        )
        expect(onChange.mock.calls.length).toBe(before + 1)
        A.up(el, 100, 100, 24)
        B.up(el, 200, 100, 32)
        await view.unmount()
    })

    it('StrictMode: one live instance, effects run twice and the gesture still works; teardown still detaches', async () => {
        const seen: object[] = []
        const onBegin = vi.fn()
        const onCancel = vi.fn()
        const view = await mount(
            <StrictMode>
                <c.Probe options={{ onBegin, onCancel }} seen={seen} />
            </StrictMode>
        )
        await flush()
        // render candidates may differ under StrictMode; the committed instance is the one that works
        const el = target(view.container)
        expect(el.style.getPropertyValue('touch-action')).toBe('none')
        const { A, B } = touch(el)
        c.meet(B, el, 8)
        expect(onBegin).toHaveBeenCalledTimes(1)
        A.up(el, 100, 100, 16)
        B.up(el, 210, 100, 24)
        await view.unmount()
        await flush()
        expect(el.style.getPropertyValue('touch-action')).toBe('')
        // every candidate that was ever attached is detached again
        for (const r of new Set(seen))
            expect((r as { state: string }).state).toBe('possible')
    })

    it('a second element is bound by a second component, each with its own instance', async () => {
        const seenA: object[] = []
        const seenB: object[] = []
        const onA = vi.fn()
        const onB = vi.fn()
        const view = await mount(
            <>
                <c.Probe options={{ onBegin: onA }} seen={seenA} />
                <c.Probe options={{ onBegin: onB }} seen={seenB} />
            </>
        )
        const [first, second] = [
            ...view.container.querySelectorAll('[data-testid="target"]'),
        ] as HTMLElement[]
        expect(seenA[0]).not.toBe(seenB[0])
        const { B } = touch(second!)
        c.meet(B, second!, 8)
        expect(onB).toHaveBeenCalledTimes(1)
        expect(onA).not.toHaveBeenCalled()
        void first
        await view.unmount()
    })
})
