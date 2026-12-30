// A stand-in for what jsdom lacks, layout (P8 phase E): an element is "placed" at a box (or at a
// function of the DOM, so that a reorder moves it), and its rect is that box drawn through its inline
// `translate` (layout's property) and the translation of its inline `transform` (an engine's), which
// compose as CSS composes them. It is test support for the layout engine; it imports no Ani code.
import { vi } from 'vitest'

export interface Box {
    x: number
    y: number
    w: number
    h: number
}

export type Placement = Box | (() => Box)

const numbers = (value: string): number[] =>
    [...value.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number.parseFloat(m[0]))

/** The translation of an inline `transform: translateX(..) translateY(..)`. */
export function transformShift(value: string): [number, number] {
    let x = 0
    let y = 0
    for (const m of value.matchAll(/translate(X|Y)?\(\s*(-?[\d.]+)px/g)) {
        if (m[1] === 'X') x += Number.parseFloat(m[2] as string)
        else if (m[1] === 'Y') y += Number.parseFloat(m[2] as string)
    }
    return [x, y]
}

export function place(element: HTMLElement, placement: Placement): void {
    const box = (): Box =>
        typeof placement === 'function' ? placement() : placement
    element.getBoundingClientRect = () => {
        const [tx = 0, ty = 0] = numbers(element.style.translate)
        const [ex, ey] = transformShift(element.style.transform)
        const b = box()
        const x = b.x + tx + ex
        const y = b.y + ty + ey
        return {
            x,
            y,
            left: x,
            top: y,
            right: x + b.w,
            bottom: y + b.h,
            width: b.w,
            height: b.h,
            toJSON: () => ({}),
        } as DOMRect
    }
    for (const key of ['offsetWidth', 'offsetHeight'] as const)
        Object.defineProperty(element, key, {
            configurable: true,
            get: () => Math.round(key === 'offsetWidth' ? box().w : box().h),
        })
}

/** The computed style a browser reports for the properties layout reads (restored by `vi.restoreAllMocks`). */
export function mockComputedStyle(): void {
    const real = window.getComputedStyle.bind(window)
    vi.spyOn(window, 'getComputedStyle').mockImplementation((elt: Element) => {
        const raw = real(elt)
        const html = elt as HTMLElement
        const width = html.offsetWidth || 100
        const height = html.offsetHeight || 40
        return new Proxy(raw, {
            get(target, prop) {
                if (prop === 'translate') return html.style.translate || 'none'
                if (prop === 'scale') return html.style.scale || 'none'
                if (prop === 'rotate') return html.style.rotate || 'none'
                // a browser reports a computed transform as a matrix
                if (prop === 'transform') {
                    const [x, y] = transformShift(html.style.transform)
                    return html.style.transform
                        ? `matrix(1, 0, 0, 1, ${x}, ${y})`
                        : 'none'
                }
                if (prop === 'transformOrigin')
                    return (
                        html.style.transformOrigin ||
                        `${width / 2}px ${height / 2}px`
                    )
                // jsdom says `auto` and nothing where a browser says px
                if (prop === 'width') return `${width}px`
                if (prop === 'height') return `${height}px`
                if (prop === 'boxSizing') return 'border-box'
                if (prop === 'getPropertyValue')
                    return (name: string) =>
                        target.getPropertyValue(name) ||
                        (name.endsWith('-radius') ? '0px' : '')
                if (prop === 'transitionDuration') return '0s'
                if (prop === 'transitionDelay') return '0s'
                if (prop === 'transitionProperty') return 'none'
                const value = Reflect.get(target, prop)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
    })
}

/**
 * Places every element of a class (present or created later by a framework): its layout box is
 * a function of its inline CSS `order`, so a row of slots (x = 20 + 100 * order) is moved by a state
 * change the way a browser's layout would move it. Restored by `vi.restoreAllMocks`.
 */
export function placeCardsByOrder(className = 'card'): void {
    const slot = (element: HTMLElement): Box => ({
        x: 20 + 100 * Number(element.style.order || 0),
        y: 20,
        w: 80,
        h: 80,
    })
    const isCard = (element: Element): boolean =>
        element.classList.contains(className)
    const original = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: HTMLElement) {
            if (!isCard(this)) return original.call(this)
            const [tx = 0, ty = 0] = numbers(this.style.translate)
            const [ex, ey] = transformShift(this.style.transform)
            const b = slot(this)
            const x = b.x + tx + ex
            const y = b.y + ty + ey
            return {
                x,
                y,
                left: x,
                top: y,
                right: x + b.w,
                bottom: y + b.h,
                width: b.w,
                height: b.h,
                toJSON: () => ({}),
            } as DOMRect
        }
    )
    for (const key of ['offsetWidth', 'offsetHeight'] as const) {
        const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)
        vi.spyOn(HTMLElement.prototype, key, 'get').mockImplementation(
            function (this: HTMLElement) {
                if (!isCard(this))
                    return (real?.get?.call(this) as number | undefined) ?? 0
                return key === 'offsetWidth' ? slot(this).w : slot(this).h
            }
        )
    }
}

const SQUARE: Box = { x: 20, y: 20, w: 80, h: 80 }

/** The box of an element drawn through the inline `transform`, `scale` and `translate` of it and all around it. */
function drawn(
    element: HTMLElement,
    boxOf: (element: HTMLElement) => Box
): Box {
    let { x, y, w, h } = boxOf(element)
    for (
        let node: HTMLElement | null = element;
        node;
        node = node.parentElement
    ) {
        const own = boxOf(node)
        const { style } = node
        const [ox = own.w / 2, oy = own.h / 2] = numbers(style.transformOrigin)
        const [tx = 0, ty = 0] = numbers(style.translate)
        const [ex, ey] = transformShift(style.transform)
        const [sx = 1, sy = sx] = numbers(style.scale)
        x = own.x + ox + tx + sx * (x + ex - own.x - ox)
        y = own.y + oy + ty + sy * (y + ey - own.y - oy)
        w *= sx
        h *= sy
    }
    return { x, y, w, h }
}

/**
 * Gives every element the box `boxOf` says (80 x 80 at 20, 20), and the rect it is drawn at, so a component a page
 * renders can be taken, measured and dragged. Restored by `vi.restoreAllMocks`.
 */
export function placeEveryElement(
    boxOf: (element: HTMLElement) => Box = () => SQUARE
): void {
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: HTMLElement) {
            const { x, y, w, h } = drawn(this, boxOf)
            return {
                x,
                y,
                left: x,
                top: y,
                right: x + w,
                bottom: y + h,
                width: w,
                height: h,
                toJSON: () => ({}),
            } as DOMRect
        }
    )
    for (const key of ['offsetWidth', 'offsetHeight'] as const)
        vi.spyOn(HTMLElement.prototype, key, 'get').mockImplementation(
            function (this: HTMLElement) {
                const box = boxOf(this)
                return key === 'offsetWidth' ? box.w : box.h
            }
        )
}

/**
 * Places every element of a class by its index among its parent's children: a list of rows, one every 100 px
 * from y = 20, so removing a row moves the rows below it, as a browser's layout would. Restored by `vi.restoreAllMocks`.
 */
export function placeRowsByIndex(className = 'row'): void {
    const isRow = (element: Element): boolean =>
        element.classList.contains(className)
    const box = (element: HTMLElement): Box => ({
        x: 20,
        y:
            20 +
            100 * [...(element.parentElement?.children ?? [])].indexOf(element),
        w: 200,
        h: 80,
    })
    const original = HTMLElement.prototype.getBoundingClientRect
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
        function (this: HTMLElement) {
            if (!isRow(this)) return original.call(this)
            const [tx = 0, ty = 0] = numbers(this.style.translate)
            const [ex, ey] = transformShift(this.style.transform)
            const b = box(this)
            const x = b.x + tx + ex
            const y = b.y + ty + ey
            return {
                x,
                y,
                left: x,
                top: y,
                right: x + b.w,
                bottom: y + b.h,
                width: b.w,
                height: b.h,
                toJSON: () => ({}),
            } as DOMRect
        }
    )
    for (const key of ['offsetWidth', 'offsetHeight'] as const) {
        const real = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)
        vi.spyOn(HTMLElement.prototype, key, 'get').mockImplementation(
            function (this: HTMLElement) {
                if (!isRow(this))
                    return (real?.get?.call(this) as number | undefined) ?? 0
                return key === 'offsetWidth' ? box(this).w : box(this).h
            }
        )
    }
}
