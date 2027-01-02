import { cornerOf, type PopStyle } from '../pop_geometry'

/** How a block draws what is set in it: the scale of both axes, and from where. */
export type Block = readonly [sx: number, sy: number, left: number, top: number]

/**
 * The browser's part, in a DOM without layout: `element` is drawn at `drawn`
 * in the flow, and lifted out of it from its `left` and `top` in `block`, by
 * its own transforms.
 */
export function standIn(
    element: HTMLElement,
    drawn: () => DOMRect,
    [sx, sy, left, top]: Block = [1, 1, 0, 0]
): void {
    element.getBoundingClientRect = () => {
        const { style } = element
        const rect = drawn()
        if (style.position !== 'absolute') return rect
        const px = (value: string) => Number.parseFloat(value) || 0
        const [x, y] = cornerOf(
            [sx, 0, 0, sy, 0, 0],
            getComputedStyle(element) as PopStyle,
            px(style.width),
            px(style.height)
        )
        const { width, height } = rect
        const at = {
            left: left + sx * px(style.left) + x,
            top: top + sy * px(style.top) + y,
        }
        return {
            ...at,
            x: at.left,
            y: at.top,
            right: at.left + width,
            bottom: at.top + height,
            width,
            height,
            toJSON: () => at,
        }
    }
}

/** What the DOM itself says of where `element` is in the flow. */
export function laidOut(element: HTMLElement, left: number, top: number): void {
    Object.defineProperties(element, {
        offsetLeft: { configurable: true, value: left },
        offsetTop: { configurable: true, value: top },
    })
}
