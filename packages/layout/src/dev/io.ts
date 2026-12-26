/**
 * The development checks' DOM access (ARCHITECTURE §7.5), injected so unit
 * tests can run the checks' logic without real layout. None of these reads is
 * counted in `stats` (decision O2): production builds never construct them.
 */

/** A transform-free layout box: page position from offsets, layout size. */
export interface LayoutBox {
    readonly x: number
    readonly y: number
    readonly w: number
    readonly h: number
}

/** The computed values the geometry checks read. */
export interface DevStyle {
    readonly transform: string
    readonly scale: string
    readonly rotate: string
    readonly position: string
}

export interface DevIO {
    /** The observer constructor; `null` where the platform has none. */
    readonly Observer: typeof MutationObserver | null
    /**
     * The element's offset position summed along its `offsetParent` chain. A
     * sticky element contributes nothing: its offset follows scrolling, not
     * layout. `memo` is shared by one pass.
     */
    position(
        element: HTMLElement,
        memo: Map<Element, readonly [number, number]>
    ): readonly [number, number]
    /** `offsetWidth`, `offsetHeight`. */
    size(element: HTMLElement): readonly [number, number]
    style(element: Element): DevStyle
}

const ORIGIN: readonly [number, number] = [0, 0]

/*
 * The platform's own accessors, taken when this module loads: these reads are
 * not the engine's (O2), so instrumentation of the engine's reads (a spied
 * `getComputedStyle`, a counted `offsetWidth`) never sees them.
 */
const platformStyle =
    typeof window === 'undefined'
        ? null
        : /*@__PURE__*/ window.getComputedStyle.bind(window)
type Offset =
    | 'offsetLeft'
    | 'offsetTop'
    | 'offsetWidth'
    | 'offsetHeight'
    | 'offsetParent'
function platformGetter<K extends Offset>(name: K) {
    const get =
        typeof HTMLElement === 'undefined'
            ? undefined
            : Object.getOwnPropertyDescriptor(HTMLElement.prototype, name)?.get
    return (element: HTMLElement): HTMLElement[K] =>
        get ? get.call(element) : element[name]
}
const offsetLeft = /*@__PURE__*/ platformGetter('offsetLeft')
const offsetTop = /*@__PURE__*/ platformGetter('offsetTop')
const offsetWidth = /*@__PURE__*/ platformGetter('offsetWidth')
const offsetHeight = /*@__PURE__*/ platformGetter('offsetHeight')
const offsetParent = /*@__PURE__*/ platformGetter('offsetParent')

function computed(element: Element): CSSStyleDeclaration {
    const view = element.ownerDocument.defaultView
    return platformStyle !== null && (view === null || view === window)
        ? platformStyle(element)
        : (view ?? window).getComputedStyle(element)
}

function offsetElement(node: Element | null): HTMLElement | null {
    return node !== null && 'offsetLeft' in node ? (node as HTMLElement) : null
}

export function browserIO(): DevIO {
    const position = (
        element: HTMLElement,
        memo: Map<Element, readonly [number, number]>
    ): readonly [number, number] => {
        const known = memo.get(element)
        if (known !== undefined) return known
        const parent = offsetElement(offsetParent(element))
        const base = parent === null ? ORIGIN : position(parent, memo)
        const sticky = computed(element).position === 'sticky'
        const at: readonly [number, number] = sticky
            ? base
            : [base[0] + offsetLeft(element), base[1] + offsetTop(element)]
        memo.set(element, at)
        return at
    }
    return {
        Observer:
            typeof MutationObserver === 'undefined' ? null : MutationObserver,
        position,
        size: (element) => [offsetWidth(element), offsetHeight(element)],
        style: computed,
    }
}

/** `li#id.a.b`: an element as a warning names it. */
export function describe(element: Element): string {
    let text = element.localName
    if (element.id) text += `#${element.id}`
    const classes = element.classList
    for (let i = 0; i < classes.length && i < 2; i++) text += `.${classes[i]}`
    return text
}
