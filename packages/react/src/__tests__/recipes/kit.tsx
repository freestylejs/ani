// Shared helpers of the guide recipes (production-grade task 4.B): every
// example in packages/web/content/docs/guides/layout.mdx that a reader copies
// is run here, in jsdom with the layout package's rect model for geometry (the
// rect model draws boxes through the inline translate and scale of an element
// and its ancestors, so a stretched child is measurable).
import { layoutRuntime } from '@freestylejs/ani-layout/next'
import { useLayoutEffect } from 'react'
import { vi } from 'vitest'
import {
    createManualClock,
    type ManualClock,
} from '../../../../core/src/testing/index'
import {
    createRectModel,
    type RectModel,
} from '../../../../layout/src/__tests__/rect_model'
import { act, mount } from '../helpers'

export { act, mount }

/**
 * A browser reports a computed `transform` as a matrix; the rect model returns
 * the inline text. Presence writes `translateX/Y(..px)` on its element, so
 * the computed value is normalized the way a browser would (translations
 * only: all a presence pose in these recipes writes).
 */
function matrixOf(transform: string): string {
    if (transform === 'none' || transform.startsWith('matrix')) return transform
    let x = 0
    let y = 0
    for (const m of transform.matchAll(/translate(X|Y)?\(([^)]*)\)/g)) {
        const [first, second] = (m[2] ?? '')
            .split(',')
            .map((v) => Number.parseFloat(v) || 0)
        if (m[1] === 'X') x += first ?? 0
        else if (m[1] === 'Y') y += first ?? 0
        else {
            x += first ?? 0
            y += second ?? 0
        }
    }
    return `matrix(1, 0, 0, 1, ${x}, ${y})`
}

function normalizeComputedTransform(): void {
    const spy = vi.mocked(window.getComputedStyle)
    const base = spy.getMockImplementation()
    if (!base) throw new Error('the rect model has not mocked getComputedStyle')
    spy.mockImplementation((element: Element, pseudo?: string | null) => {
        const style = base(element, pseudo)
        return new Proxy(style, {
            get(target, prop) {
                if (prop === 'transform') {
                    return matrixOf(String(Reflect.get(target, prop)))
                }
                const value = Reflect.get(target, prop)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
    })
}

export interface Box {
    x: number
    y: number
    w: number
    h: number
}

export interface World {
    readonly model: RectModel
    readonly mc: ManualClock
    /** Every `[CODE] ...` line the development channel printed. */
    readonly warnings: () => string[]
    /** Every engine diagnostic code since the world began. */
    readonly diagnostics: string[]
    /** One frame of `ms`, then the microtasks and React's work it caused. */
    frame(ms?: number): Promise<void>
    frames(count: number, ms?: number): Promise<void>
    stop(): void
}

export function world(): World {
    const model = createRectModel()
    const mc = createManualClock()
    const spy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const diagnostics: string[] = []
    const off = layoutRuntime.onDiagnostic((event) => {
        diagnostics.push(event.code)
    })
    normalizeComputedTransform()
    layoutRuntime.setMode('animate')
    const frame = async (ms = 16): Promise<void> => {
        await act(async () => {
            mc.frame(ms)
        })
    }
    return {
        model,
        mc,
        warnings: () => spy.mock.calls.map((call) => String(call[0])),
        diagnostics,
        frame,
        async frames(count, ms = 16) {
            for (let i = 0; i < count; i++) await frame(ms)
        },
        stop() {
            off()
            spy.mockRestore()
            // the rect model mocks getComputedStyle: one model per world
            vi.restoreAllMocks()
        },
    }
}

/**
 * Places the element of `target` at `box` in the rect model, in the commit's
 * layout effects: after React mutated the DOM and before the scope's flush
 * reads it, which is how a browser's layout of the new commit appears to the
 * engine. Runs on every commit; a new element is placed in the commit that
 * attaches it.
 */
export function usePlaced(
    model: RectModel,
    target: { current: HTMLElement | null },
    box: Box
): void {
    useLayoutEffect(() => {
        if (target.current) model.place(target.current, box)
    })
}
