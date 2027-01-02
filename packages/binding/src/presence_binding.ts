import { type Clock, defaultClock } from '@freestylejs/ani-core'
import {
    createPresence,
    type PresenceHandle,
    type PresenceMotion,
    type PresenceOptions,
} from '@freestylejs/ani-layout'
import { PresencePhaseClock } from './phase_clock'
import {
    type Affine,
    borderBox,
    boxIn,
    cornerOf,
    type Drawn,
    IDENTITY,
    type PopRect,
    type PopStyle,
} from './pop_geometry'

/** What `AnimatePresence` tells an element inside. */
export interface PresenceContextValue {
    /** The `AnimatePresence` it is in. */
    readonly owner?: object
    readonly key: string
    readonly token: number
    readonly present: boolean
    readonly willEnter: boolean
    readonly popLayout: boolean
    readonly custom?: unknown
    /** Registers an exit to wait for, with its element's document if it has one. */
    readonly register: (document?: Document) => number
    readonly unregister: (id: number) => void
    readonly settle: () => void
    readonly reportExit: (id: number, token: number) => void
}

/** What `boxIn` reads of a style. */
const STYLES = [
    'transform',
    'translate',
    'scale',
    'rotate',
    'width',
    'height',
    'boxSizing',
    'paddingLeft',
    'paddingRight',
    'paddingTop',
    'paddingBottom',
    'borderLeftWidth',
    'borderRightWidth',
    'borderTopWidth',
    'borderBottomWidth',
    'transformOrigin',
] as const satisfies readonly (keyof PopStyle)[]

/**
 * How an element is drawn now. WebKit's rect of what its compositor moves is an
 * old one until the animation is set again, its computed style is always the
 * present one, and its time goes on between the two: both are read with the
 * running animations set to the time they had at the first.
 */
function drawnNow(node: HTMLElement): Drawn {
    const times = new Map<Animation, CSSNumberish>()
    const still = () => {
        for (const one of node.getAnimations?.() ?? []) {
            const time = times.get(one) ?? one.currentTime
            if (one.playState !== 'running' || time === null) continue
            times.set(one, time)
            one.currentTime = time
        }
    }
    still()
    const rect = node.getBoundingClientRect()
    still()
    const now = getComputedStyle(node)
    const style = {} as PopStyle
    for (const key of STYLES) style[key] = now[key]
    return { rect, style }
}

/** Where a box that is drawn as `drawn` starts, in a block as `frame` is turned. */
function startOf(
    frame: Affine,
    { rect, style }: Drawn,
    width: number,
    height: number
): readonly [number, number] {
    const [x, y] = cornerOf(
        [frame[0], frame[1], frame[2], frame[3], 0, 0],
        style,
        width,
        height
    )
    return [rect.left - x, rect.top - y]
}

/** What is around an element, and how far it was scrolled. */
type Scrolled = readonly (readonly [Element, number, number])[]

function scrollsOf(node: HTMLElement): Scrolled {
    const found: [Element, number, number][] = []
    // a fixed one is not scrolled with the page
    if (getComputedStyle(node).position === 'fixed') return found
    for (let at = node.parentElement; at; at = at.parentElement)
        found.push([at, at.scrollLeft, at.scrollTop])
    return found
}

/**
 * How far what was in there has been scrolled since, in px of the screen. One
 * that is empty now does not tell its scale: what was in it does, by `sx`, `sy`.
 */
function scrolledBy(
    scrolled: Scrolled,
    sx: number,
    sy: number
): readonly [number, number] {
    let x = 0
    let y = 0
    for (const [i, [at, left, top]] of scrolled.entries()) {
        const dx = at.scrollLeft - left
        const dy = at.scrollTop - top
        if (dx !== 0 || dy !== 0) {
            // what is fixed goes along with nothing around it
            const fixed = ([one]: Scrolled[number]) =>
                getComputedStyle(one).position === 'fixed'
            if (scrolled.slice(0, i).some(fixed)) break
            const { offsetWidth, offsetHeight } = at as HTMLElement
            const rect = at.getBoundingClientRect()
            // the page is scrolled in px of the screen
            const own = at.parentElement !== null
            x += own ? dx * (rect.width / offsetWidth || sx) : dx
            y += own ? dy * (rect.height / offsetHeight || sy) : dy
        }
    }
    return [x, y]
}

/** An element that was lifted out of the flow. */
interface Lifted {
    readonly drawn: Drawn
    readonly scrolled: Scrolled
    /** Where it is set, and how large. */
    left: number
    top: number
    width: number
    height: number
}

const lifts = /*@__PURE__*/ new WeakMap<Element, Lifted>()

/** How many times `own` is drawn: once where nothing tells. */
const ratio = (drawn: number, own: number) => (own && drawn / own) || 1

/** How far apart a frame is measured, in px: far, as rects are rounded. */
const SPAN = 1000

/** How near to where it was an element has to be, in px. */
const NEAR = 0.05

const SIDES = ['left', 'top', 'width', 'height'] as const

/** How large it is: the page may have a size of its own for it. */
function sizeOf({ width, height }: Lifted, { style }: Drawn) {
    const own = borderBox(style)
    return [own.width || width, own.height || height] as const
}

/** Sets where a lifted element is, at once. */
function put(element: HTMLElement, left: number, top: number): void {
    element.style.left = spelled(left)
    element.style.top = spelled(top)
    // a transition of the page would have it on its way there
    placed(element)
}

/**
 * The frame that the lifted `element` is placed in. What its containing block
 * is, where it starts and how it is scaled, zoomed and turned all show in the
 * rects of the element itself, set at three places in it.
 */
function frameOf(element: HTMLElement, lifted: Lifted): Affine {
    const { left, top } = lifted
    // the way things scroll, so that no scroller gets shorter by it
    const { direction, writingMode } = getComputedStyle(
        element.parentElement ?? element
    )
    const span =
        direction === 'rtl' || writingMode.endsWith('-rl') ? -SPAN : SPAN
    const at = (x: number, y: number) => {
        put(element, x, y)
        return element.getBoundingClientRect()
    }
    const u = at(left + span, top)
    const v = at(left, top + SPAN)
    at(left, top)
    const now = drawnNow(element)
    const o = now.rect
    const a = (u.left - o.left) / span
    const b = (u.top - o.top) / span
    const c = (v.left - o.left) / SPAN
    const d = (v.top - o.top) / SPAN
    const [x, y] = startOf([a, b, c, d, 0, 0], now, ...sizeOf(lifted, now))
    return [a, b, c, d, x - a * left - c * top, y - b * left - d * top]
}

/**
 * Puts a lifted element where it was drawn, if it is not there. Only the page
 * as the commit left it says where that is: what the element is placed in may
 * have moved without it, or may not, as another came in.
 */
export function land(element: HTMLElement): void {
    const lifted = lifts.get(element)
    const { style } = element
    const at = (value: string, x: number) =>
        Math.abs(Number.parseFloat(value) - x) < 1e-3
    if (
        !lifted ||
        style.position !== 'absolute' ||
        // the page has a place of its own for it
        !at(style.left, lifted.left) ||
        !at(style.top, lifted.top)
    )
        return
    const { rect, style: was } = lifted.drawn
    const set = (box: PopRect) => {
        if (box.width !== lifted.width) style.width = `${box.width}px`
        if (box.height !== lifted.height) style.height = `${box.height}px`
        Object.assign(lifted, box)
        put(element, box.left, box.top)
    }
    let least = Number.POSITIVE_INFINITY
    let best: PopRect = lifted
    for (let step = 0; ; step++) {
        const { left, top, width, height } = lifted
        const now = drawnNow(element)
        const size = now.rect
        // it has no box at all
        if (!size.width && !size.height && !element.getClientRects().length)
            return
        // in a block that is scaled, and no more, its size tells by how much
        const own = sizeOf(lifted, now)
        const [l, t] = cornerOf(IDENTITY, now.style, ...own)
        const [r, b] = cornerOf([-1, 0, 0, -1, 0, 0], now.style, ...own)
        const sx = ratio(size.width, -r - l)
        const sy = ratio(size.height, -b - t)
        // it goes along as things are scrolled, which a move of its own may do
        const [dx, dy] = scrolledBy(lifted.scrolled, sx, sy)
        const wanted: Drawn = {
            rect: {
                left: rect.left - dx,
                top: rect.top - dy,
                width: rect.width,
                height: rect.height,
            },
            style: was,
        }
        // it is drawn there, and a layout group may be what draws it there
        if (SIDES.every((i) => Math.abs(size[i] - wanted.rect[i]) < NEAR))
            return
        const scaled: Affine = [sx, 0, 0, sy, 0, 0]
        const [x0, y0] = startOf(scaled, wanted, width, height)
        const [x1, y1] = startOf(scaled, now, ...own)
        const off = Math.max(Math.abs(x0 - x1), Math.abs(y0 - y1))
        if (off < NEAR) return
        if (off < least) {
            least = off
            best = { left, top, width, height }
        } else set(best)
        if (step === 0)
            set({
                left: left + (x0 - x1) / sx,
                top: top + (y0 - y1) / sy,
                width,
                height,
            })
        else if (step === 1) {
            const box = boxIn(frameOf(element, lifted), wanted)
            if (!Object.values(box).every(Number.isFinite)) return
            set(box)
        } else return
    }
}

/**
 * Where the lifted element will be, as far as the page tells before it is: in
 * the block its offsets are counted from, if that is only scaled.
 */
function guessed(element: HTMLElement, drawn: Drawn) {
    const block = element.offsetParent
    let frame = IDENTITY
    const style = block && getComputedStyle(block)
    if (block && style && style.position !== 'static') {
        const { left, top, width, height } = block.getBoundingClientRect()
        const size = borderBox(style)
        const sx = ratio(width, size.width)
        const sy = ratio(height, size.height)
        const x = Number.parseFloat(style.borderLeftWidth) || 0
        const y = Number.parseFloat(style.borderTopWidth) || 0
        frame = [
            sx,
            0,
            0,
            sy,
            left + (x - block.scrollLeft) * sx,
            top + (y - block.scrollTop) * sy,
        ]
    } else {
        const view = element.ownerDocument.defaultView
        frame = [1, 0, 0, 1, -(view?.scrollX ?? 0), -(view?.scrollY ?? 0)]
    }
    const box = boxIn(frame, drawn)
    // those of the browser, in whole px: 0 where there is no layout at all
    const { offsetLeft, offsetTop, offsetWidth, offsetHeight } = element
    const near = (x: number, whole: number) => !(Math.abs(x - whole) > 1)
    const there = near(box.left, offsetLeft) && near(box.top, offsetTop)
    const own = borderBox(drawn.style)
    return {
        left: there ? box.left : offsetLeft,
        top: there ? box.top : offsetTop,
        width: own.width
            ? box.width + barOf(element, drawn.style, 'Width', 'Left', 'Right')
            : near(box.width, offsetWidth || box.width)
              ? box.width
              : offsetWidth,
        height: own.height
            ? box.height +
              barOf(element, drawn.style, 'Height', 'Top', 'Bottom')
            : near(box.height, offsetHeight || box.height)
              ? box.height
              : offsetHeight,
    }
}

/** The bar of one that scrolls, which its computed content size leaves out. */
function barOf(
    element: HTMLElement,
    style: PopStyle,
    size: 'Width' | 'Height',
    start: 'Left' | 'Top',
    end: 'Right' | 'Bottom'
): number {
    if (style.boxSizing === 'border-box') return 0
    const border = (side: 'Left' | 'Top' | 'Right' | 'Bottom') =>
        Number.parseFloat(style[`border${side}Width`]) || 0
    const bar =
        element[`offset${size}`] -
        element[`client${size}`] -
        border(start) -
        border(end)
    // of whole px all: less is how they were rounded
    return bar > 2 ? Math.round(bar) : 0
}

/** What enters and leaves by a binding, by its element. */
const bound = /*@__PURE__*/ new WeakMap<Element, PresenceBinding<HTMLElement>>()

/** Whether an element around `element` leaves with it, and takes it along. */
function carried(
    element: HTMLElement,
    { key, owner }: PresenceContextValue
): boolean {
    if (owner === undefined) return false
    for (let at = element.parentElement; at; at = at.parentElement) {
        const around = bound.get(at)?.context
        if (around?.owner === owner && around.key === key) return true
    }
    return false
}

/**
 * A length as no page writes it. A framework writes again only what changed: a
 * margin of the page that is the same here would be lost once this is gone.
 */
const spelled = (x: number) => `${x.toFixed(4)}px`
const NONE = /*@__PURE__*/ spelled(0)

/** The order of the sides in the `style` of what is lifted. */
const sides = /*@__PURE__*/ new WeakMap<Element, readonly string[]>()

/**
 * The style that lifts an exiting element out of the flow where it is
 * (`popLayout`). One inside another that is lifted with it stays where it is
 * in there. Where it is to the last bit, `land` finds out after the commit.
 * Margins and insets are given by both their names: whichever of them
 * the page has is written again as it comes back, after the other is taken away.
 */
export function popStyle(element: HTMLElement, context: PresenceContextValue) {
    if (carried(element, context)) return {}
    if (!sides.has(element)) sides.set(element, sidesOf(element))
    // nothing of the page is written before the commit: another child may come
    // in with it, and a render may come to nothing
    const drawn = drawnNow(element)
    const box = guessed(element, drawn)
    lifts.set(element, { drawn, scrolled: scrollsOf(element), ...box })
    return lifted(box)
}

/** The style of an element out of the flow, its border box at `left` and `top`. */
function lifted({ left, top, width, height }: PopRect) {
    const x = spelled(left)
    const y = spelled(top)
    return {
        position: 'absolute',
        inset: `${y} auto auto ${x}`,
        top: y,
        right: 'auto',
        bottom: 'auto',
        left: x,
        width,
        height,
        // those in percent count from another block now
        minWidth: NONE,
        minHeight: NONE,
        maxWidth: 'none',
        maxHeight: 'none',
        margin: NONE,
        marginTop: NONE,
        marginRight: NONE,
        marginBottom: NONE,
        marginLeft: NONE,
        boxSizing: 'border-box',
        pointerEvents: 'none',
    } as const
}

const PLACE =
    /^(?:margin|inset|top|right|bottom|left|(?:min-|max-)?(?:width|height)|position|box-sizing|pointer-events)/

/**
 * An element that was lifted out of the flow, or set back in it, is there at
 * once: a CSS `transition` on `all` would take it there slowly. Those of its
 * color and the like are the page's.
 */
function placed(element: HTMLElement): void {
    for (const one of element.getAnimations?.() ?? [])
        if (
            PLACE.test((one as Partial<CSSTransition>).transitionProperty ?? '')
        )
            one.cancel()
}

/** What the element's own `style` says of its margins and insets, in its order. */
function sidesOf({ style }: HTMLElement): string[] {
    return Array.from(style).filter((name) =>
        /^(?:margin|inset|top|right|bottom|left)/.test(name)
    )
}

/**
 * Of a margin and a `margin-inline` the later one counts. What was taken away
 * and written again came last.
 */
function inOrder({ style }: HTMLElement, names: readonly string[]): void {
    for (const name of names) {
        const value = style.getPropertyValue(name)
        const priority = style.getPropertyPriority(name)
        if (!value) continue
        style.removeProperty(name)
        style.setProperty(name, value, priority)
    }
}

/** The phase an element came in with: the one of now, or the one before an exit. */
export const entranceOf = ({ token, present }: PresenceContextValue): number =>
    present ? token : token - 1

/** One `usePresence`: what its last render said, and the handle of its element. */
export class PresenceBinding<E extends HTMLElement> {
    context: PresenceContextValue | null = null
    groupClock: Clock | undefined
    /** The attached element, whether it has a handle or not. */
    element: E | null = null
    #handle: PresenceHandle | null = null
    /** The element of `#handle`. */
    #bound: E | null = null
    #phaseClock: PresencePhaseClock | null = null
    #registration: number | null = null
    /** The phase started on `#handle` (`token:present:willEnter`). */
    #started: string | null = null
    /** Whether the phase lifted the element out of the flow. */
    #lifted = false
    /** The mode it was started in, which may change as an exit runs. */
    #popLayout = false
    /** A detach waiting for the end of the task. */
    #detaching = false

    constructor(
        public motion: PresenceMotion,
        public options: PresenceOptions | undefined,
        /** The enter that `token` began finished: the initial style may go. */
        readonly entered: (token: number) => void
    ) {}

    readonly ref = (element: E | null): void => {
        this.element = element
        if (element) this.attach()
        else this.detach()
    }

    attach(): void {
        const { context, element, options } = this
        if (!context || !element) return
        this.#detaching = false
        if (this.#bound === element) return
        this.#release()
        if (options?.clock === undefined)
            this.#phaseClock = new PresencePhaseClock(
                this.groupClock ?? defaultClock
            )
        this.#handle = createPresence(element, this.motion, {
            ...options,
            clock: this.#phaseClock ?? options?.clock,
        })
        this.#bound = element
        bound.set(element, this as unknown as PresenceBinding<HTMLElement>)
        this.#registration = context.register(element.ownerDocument)
        this.start()
    }

    // StrictMode replays the refs and effects of mounted and moved fibers
    // (K17): a detach waits until the end of the task, and a re-attach of the
    // same element in that task keeps the handle, its running enter or exit,
    // its registration and its holds.
    readonly detach = (): void => {
        if (!this.#handle || this.#detaching) return
        this.#detaching = true
        queueMicrotask(() => {
            if (!this.#detaching) return
            this.#detaching = false
            this.#release()
        })
    }

    #release(): void {
        this.#handle?.dispose()
        this.#handle = null
        if (this.#bound) bound.delete(this.#bound)
        this.#bound = null
        this.#phaseClock = null
        this.#started = null
        if (this.#registration === null) return
        this.context?.unregister(this.#registration)
        this.#registration = null
    }

    /** Enters or leaves as the commit says, once per handle and phase. */
    start(): void {
        const { context } = this
        const handle = this.#handle
        if (!context || !handle) return
        const phase = `${context.token}:${context.present}:${context.willEnter}`
        const again = this.#started === phase
        const { popLayout } = context
        if (again && this.#popLayout === popLayout) return
        this.#popLayout = popLayout
        const { element } = this
        const lifting =
            !context.present &&
            popLayout &&
            element !== null &&
            !carried(element, context)
        this.#started = phase
        if (element && (lifting || this.#lifted)) {
            const order = lifting ? undefined : sides.get(element)
            if (order) sides.delete(element)
            if (!lifting) lifts.delete(element)
            const settle = () => {
                if (order) inOrder(element, order)
                placed(element)
                if (lifting && this.#started === phase) land(element)
            }
            settle()
            queueMicrotask(() => {
                // a framework that writes the style after this is done by then
                settle()
                // and a layout group has what it is in where that starts from
                if (lifting) queueMicrotask(settle)
            })
        }
        this.#lifted = lifting
        // the exit under way goes on, whatever becomes of its place
        if (again) return
        if (this.#phaseClock)
            this.#phaseClock.current = this.groupClock ?? defaultClock
        const live = () => this.#handle === handle && this.#started === phase
        if (!context.present) {
            void handle.exit().then((result) => {
                if (!live() || this.#registration === null) return
                if (result === 'exited' || result === 'timeout')
                    context.reportExit(this.#registration, context.token)
            })
        } else if (context.willEnter) {
            // Keep the initial style until the enter has finished: React
            // would otherwise clear values the enter is writing.
            void handle.enter().then(() => {
                if (live() && this.context?.present) this.entered(context.token)
            })
        }
    }
}
