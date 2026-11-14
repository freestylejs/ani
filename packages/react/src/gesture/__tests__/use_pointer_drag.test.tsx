// @vitest-environment jsdom

// usePointerDrag (`@freestylejs/ani-react/gesture`): a thin adapter over the
// package's pointer gesture. These tests cover what the adapter adds: React
// events in, the latest render's handlers, stable bindings, and the
// lifecycle cancels (disabled, blur, unmount). The gesture's own rules are
// proven in packages/gesture.
import type {
    GestureCancelReason,
    GestureFrame,
} from '@freestylejs/ani-gesture'
import {
    act,
    type ReactNode,
    type PointerEvent as ReactPointerEvent,
    StrictMode,
} from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
    pointerEvent,
    stubPointerCapture,
} from '../../../../gesture/src/__tests__/pointer'
import { type PointerDragBindings, usePointerDrag } from '..'

stubPointerCapture()

let host: HTMLDivElement
let root: Root
const ends: GestureFrame[] = []
const cancels: GestureCancelReason[] = []
const seen: { bindings: PointerDragBindings[] } = { bindings: [] }

beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    ends.length = 0
    cancels.length = 0
    seen.bindings.length = 0
})
afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
})

function Drag({
    disabled = false,
    tag = 'a',
}: {
    disabled?: boolean
    tag?: string
}) {
    const drag = usePointerDrag({
        disabled,
        onStart: () => undefined,
        onMove: () => undefined,
        onEnd: (frame) => void ends.push({ ...frame, tag } as GestureFrame),
        onCancel: (_, reason) => void cancels.push(reason),
    })
    seen.bindings.push(drag)
    return (
        <div
            data-drag=""
            onPointerDown={drag.onPointerDown}
            onPointerMove={drag.onPointerMove}
            onPointerUp={drag.onPointerUp}
            onPointerCancel={drag.onPointerCancel}
            onLostPointerCapture={drag.onLostPointerCapture}
        />
    )
}

const target = () => host.querySelector<HTMLElement>('[data-drag]')!
const fire = async (type: string, x: number, t: number) =>
    act(async () => {
        target().dispatchEvent(pointerEvent(type, x, 0, t))
    })
const render = async (node: ReactNode) => act(async () => root.render(node))

describe('usePointerDrag', () => {
    it('drives the gesture from React pointer events and reports the release velocity', async () => {
        await render(<Drag />)
        await fire('pointerdown', 0, 100)
        expect(seen.bindings.at(-1)!.active()).toBe(true)
        await fire('pointermove', 20, 116)
        await fire('pointerup', 40, 132)
        expect(ends).toHaveLength(1)
        expect(ends[0]!.velocity.x).toBeCloseTo(1250, 6)
        expect(seen.bindings.at(-1)!.active()).toBe(false)
    })

    it('reads the latest render’s handlers, through stable bindings', async () => {
        await render(<Drag tag="first" />)
        await fire('pointerdown', 0, 100)
        await render(<Drag tag="second" />)
        await fire('pointerup', 10, 120)
        expect((ends[0] as unknown as { tag: string }).tag).toBe('second')
        expect(new Set(seen.bindings).size).toBe(1)
    })

    it('cancel() ends a live drag with cancel; pointercancel and lost capture map to their reasons', async () => {
        await render(<Drag />)
        await fire('pointerdown', 0, 100)
        act(() => seen.bindings.at(-1)!.cancel())
        await fire('pointerdown', 0, 200)
        await fire('pointercancel', 0, 210)
        await fire('pointerdown', 0, 300)
        await fire('lostpointercapture', 0, 310)
        expect(cancels).toEqual(['cancel', 'cancel', 'lost-capture'])
    })

    it('disabled cancels a live drag with disabled', async () => {
        await render(<Drag />)
        await fire('pointerdown', 0, 100)
        await render(<Drag disabled={true} />)
        expect(cancels).toEqual(['disabled'])
        expect(target().hasPointerCapture(1)).toBe(false)
    })

    it('a window blur cancels with blur; unmount cancels with unmount and stops listening', async () => {
        await render(<Drag />)
        await fire('pointerdown', 0, 100)
        act(() => void window.dispatchEvent(new Event('blur')))
        await fire('pointerdown', 0, 200)
        const element = target()
        await render(null)
        expect(cancels).toEqual(['blur', 'unmount'])
        expect(element.hasPointerCapture(1)).toBe(false)
        act(() => void window.dispatchEvent(new Event('blur')))
        expect(cancels).toEqual(['blur', 'unmount'])
    })

    it('survives StrictMode’s effect replay: blur still cancels after the remount', async () => {
        await render(
            <StrictMode>
                <Drag />
            </StrictMode>
        )
        await fire('pointerdown', 0, 100)
        act(() => void window.dispatchEvent(new Event('blur')))
        expect(cancels).toEqual(['blur'])
    })

    for (const stage of ['start', 'move'] as const) {
        it(`an original ${stage} callback error survives a throwing cancellation callback`, async () => {
            const original = new Error('original gesture callback failure')
            const cleanup = new Error('secondary cancellation failure')
            const current: { drag: PointerDragBindings | null } = { drag: null }
            function View() {
                current.drag = usePointerDrag({
                    onStart() {
                        if (stage === 'start') throw original
                    },
                    onMove() {
                        throw original
                    },
                    onEnd() {
                        // This case ends only through its failing callback.
                    },
                    onCancel() {
                        throw cleanup
                    },
                })
                return <div data-drag-test="" />
            }
            await render(<View />)
            const element = host.querySelector<HTMLElement>('[data-drag-test]')!
            const event = (type: string) =>
                ({
                    currentTarget: element,
                    nativeEvent: pointerEvent(type, 0, 0, 100),
                }) as unknown as ReactPointerEvent<HTMLElement>
            const drag = current.drag!
            if (stage === 'move') drag.onPointerDown(event('pointerdown'))
            expect(() =>
                stage === 'start'
                    ? drag.onPointerDown(event('pointerdown'))
                    : drag.onPointerMove(event('pointermove'))
            ).toThrow(original)
            expect(drag.active()).toBe(false)
            expect(element.hasPointerCapture(1)).toBe(false)
        })
    }
})
