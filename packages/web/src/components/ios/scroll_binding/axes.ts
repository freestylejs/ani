/**
 * The two consumers of the sheet-plus-list binding, each one `ScrollModel`
 * and the one place it is written (ARCHITECTURE.md G-7.5):
 *
 * - {@link ListAxis}: a real `overflow: auto` scroller. Its offset becomes a
 *   clamped `scrollTop` plus an overscroll transform on its one content
 *   wrapper; external scrolls, wheel and scroll keys win over the model.
 * - {@link SheetAxis}: the sheet's position, a transform on the sheet (the
 *   recipe's default; a caller may bring its own sheet axis, such as a
 *   detented sheet held by a layout drive).
 *
 * Both write only when the written value changes, so nothing writes while
 * idle; neither reads layout per frame.
 */
import type { ScrollModelOptions } from '@freestylejs/ani-gesture'
import { type Consumer, type Lift, liftModel, type ScrollAxis } from './handoff'
import {
    isExternalScroll,
    isScrollKey,
    placeScroll,
    SCROLL_ECHO_PX,
} from './rules'

/** Which consumer a model is made for. */
export type AxisRole = 'sheet' | 'list'

export type ModelFactory = (
    options: ScrollModelOptions,
    role: AxisRole
) => ScrollAxis

/** What a consumer's frame loop and press need. */
export interface BoundAxis extends Consumer {
    /**
     * A finger lands: stop, and resync from the DOM (bounds, external
     * position). `false` declines the press (a sheet that cannot be held):
     * the binding then cancels its Pan before it recognizes (D-G42).
     */
    press(now: number): boolean
    /** Writes the model's current offset (only what changed). */
    render(): void
    /** The lift (G-7.2): a plain axis hands it to its model; a detented sheet lands on a detent. */
    lift(lift: Lift, now: number): void
    /** Restores everything it wrote and removes its listeners. */
    detach(): void
}

/** Why the list's motion stopped without a finger (diagnostics). */
export type ListInterruption = 'wheel' | 'key' | 'external'

export interface ListAxisOptions {
    readonly scroller: HTMLElement
    /** The scroller's one content wrapper: the overscroll transform goes here. */
    readonly content: HTMLElement
    readonly createModel: ModelFactory
    /** Motion may need frames again (a resize re-based a deceleration). */
    readonly wake: () => void
    /** Diagnostics: a scroll write, and an interruption. */
    readonly wrote?: ((scrollTop: number) => void) | undefined
    readonly interrupted?:
        | ((cause: ListInterruption, scrollTop: number) => void)
        | undefined
    /** The echo tolerance; only the (b′) mutation case passes anything else. */
    readonly echoPx?: number | undefined
}

/** The list: `scrollTop` within `[0, max]`, the rest an overscroll transform. */
export class ListAxis implements BoundAxis {
    readonly sign = -1
    readonly model: ScrollAxis
    private readonly scroller: HTMLElement
    private readonly content: HTMLElement
    private readonly echoPx: number
    private max: number
    private size: number
    private lastWrite: number | null = null
    private lastOverscroll = 0
    private readonly contentTransform: string
    private readonly resize: ResizeObserver | null

    constructor(private readonly options: ListAxisOptions) {
        const { scroller, content } = options
        this.scroller = scroller
        this.content = content
        this.echoPx = options.echoPx ?? SCROLL_ECHO_PX
        this.contentTransform = content.style.transform
        this.max = this.measure()
        this.size = this.viewport()
        this.model = options.createModel(
            { min: 0, max: this.max, size: this.size },
            'list'
        )
        this.model.set(scroller.scrollTop)
        scroller.addEventListener('scroll', this.onScroll, { passive: true })
        scroller.addEventListener('wheel', this.onWheel, { passive: true })
        scroller.addEventListener('keydown', this.onKey)
        const View = scroller.ownerDocument.defaultView?.ResizeObserver
        this.resize = View ? new View(this.onResize) : null
        this.resize?.observe(scroller)
        this.resize?.observe(content)
    }

    press(now: number): boolean {
        this.model.stop()
        // a touch never starts from a stale offset
        const read = this.scroller.scrollTop
        if (isExternalScroll(read, this.lastWrite, this.echoPx))
            this.model.set(read)
        this.follow(now)
        return true
    }

    render(): void {
        const { scrollTop, overscroll } = placeScroll(
            this.model.offset,
            this.max
        )
        if (scrollTop !== this.lastWrite) {
            this.scroller.scrollTop = scrollTop
            this.lastWrite = scrollTop
            this.options.wrote?.(scrollTop)
        }
        if (overscroll !== this.lastOverscroll) {
            this.lastOverscroll = overscroll
            this.content.style.transform =
                overscroll === 0
                    ? this.contentTransform
                    : `translateY(${-overscroll}px)`
        }
    }

    lift(lift: Lift, now: number): void {
        liftModel(this.model, lift, now)
    }

    detach(): void {
        this.scroller.removeEventListener('scroll', this.onScroll)
        this.scroller.removeEventListener('wheel', this.onWheel)
        this.scroller.removeEventListener('keydown', this.onKey)
        this.resize?.disconnect()
        this.content.style.transform = this.contentTransform
        this.lastOverscroll = 0
    }

    /** `scrollHeight − clientHeight`: read at attach, per press and on resize only. */
    private measure(): number {
        return Math.max(
            0,
            this.scroller.scrollHeight - this.scroller.clientHeight
        )
    }

    /** The rubber band's extent: the scroller's viewport, read with the bounds. */
    private viewport(): number {
        return Math.max(1, this.scroller.clientHeight)
    }

    private follow(now: number): void {
        const max = this.measure()
        const size = this.viewport()
        if (max === this.max && size === this.size) return
        this.max = max
        this.size = size
        this.model.setBounds(0, max, now, size)
        if (!this.model.settled) this.options.wake()
    }

    /** Wheel or a scroll key: native input wins at once, before any value comparison. */
    private interrupt(cause: ListInterruption): void {
        const moving = !this.model.settled
        this.model.stop()
        if (moving) this.options.interrupted?.(cause, this.scroller.scrollTop)
    }

    private readonly onWheel = (): void => this.interrupt('wheel')

    private readonly onKey = (event: KeyboardEvent): void => {
        if (isScrollKey(event.key)) this.interrupt('key')
    }

    private readonly onScroll = (): void => {
        const read = this.scroller.scrollTop
        if (!isExternalScroll(read, this.lastWrite, this.echoPx)) return
        // scrollbar, find-in-page, scrollIntoView, focus, assistive scrolling,
        // a resize not yet observed: the real position wins
        this.model.set(read) // set stops the model
        // the real position is inside the bounds: drop a shown overscroll,
        // but never write `scrollTop` back
        if (this.lastOverscroll !== 0) {
            this.lastOverscroll = 0
            this.content.style.transform = this.contentTransform
        }
        this.options.interrupted?.('external', read)
    }

    /**
     * New bounds re-base the model; motion that needs frames (a deceleration,
     * or an offset left past a shrunk bound) wakes the loop, which writes.
     * Nothing is written here, so native scrolling stays native.
     */
    private readonly onResize = (): void => {
        const now = this.scroller.ownerDocument.defaultView?.performance.now()
        this.follow(now ?? 0)
    }
}

export interface SheetAxisOptions {
    readonly sheet: HTMLElement
    /** The sheet's travel (px) from its top bound (0) down to its lowest position. */
    readonly travel: number
    /** The extent the rubber band scales with (the stage's height). */
    readonly size: number
    /** The starting offset (default 0, the top bound). */
    readonly offset?: number | undefined
    readonly createModel: ModelFactory
}

/** The sheet: its offset below the top bound, a `translateY` on the sheet. */
export class SheetAxis implements BoundAxis {
    readonly sign = 1
    readonly model: ScrollAxis
    private readonly sheet: HTMLElement
    private readonly transform: string
    private written: number | null = null

    constructor(options: SheetAxisOptions) {
        this.sheet = options.sheet
        this.transform = options.sheet.style.transform
        this.model = options.createModel(
            { min: 0, max: options.travel, size: options.size },
            'sheet'
        )
        this.model.set(options.offset ?? 0)
    }

    press(): boolean {
        this.model.stop()
        return true
    }

    render(): void {
        const offset = this.model.offset
        if (offset === this.written) return
        this.written = offset
        this.sheet.style.transform = `translateY(${offset}px)`
    }

    lift(lift: Lift, now: number): void {
        liftModel(this.model, lift, now)
    }

    detach(): void {
        this.sheet.style.transform = this.transform
        this.written = null
    }
}
