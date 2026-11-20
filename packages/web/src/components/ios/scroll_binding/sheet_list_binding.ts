/**
 * The reference binding of the native scroller recipe (ARCHITECTURE.md G-7.5,
 * D-G33): a sheet that holds a real `overflow: auto` list, both driven by one
 * finger through `ScrollModel`.
 *
 * - **Shape.** The scroller carries `touch-action: none` as author CSS (the
 *   class {@link NATIVE_SCROLLER_CLASS}, from {@link NATIVE_SCROLLER_CSS});
 *   attach checks it. One Pan without an axis lives on the sheet, an ancestor
 *   of the scroller; no Pan with an `axis` is ever attached to the scroller.
 * - **Drive.** Per `onChange` the finger's increment is handed to the sheet
 *   and the list in the G-7.2 order (finger up: sheet, then list; finger
 *   down: list, then sheet); the last one takes the rest through its rubber
 *   band. The release goes to the consumer of the last non-zero part; the
 *   other stops. The sheet is a transform ({@link SheetAxis}) unless the
 *   caller brings its own axis (`sheetAxis`), such as a detented sheet that
 *   lands on a detent (G-7.2, D-G50). Motion is stepped from one frame loop that writes at most
 *   once per frame, and nothing is scheduled or written while idle.
 * - **Native paths stay native.** Wheel, keys, scrollbars, find-in-page,
 *   `scrollIntoView`, focus and assistive scrolling move the real
 *   `scrollTop`; the binding follows (see {@link ListAxis}).
 * - **Lifecycle.** `attach` and `detach` are symmetric: detach releases the
 *   Pan (and so its `touch-action` lease), stops the loop, removes every
 *   listener and restores every style the binding wrote.
 */
import { Pan, ScrollModel } from '@freestylejs/ani-gesture'
import {
    type BoundAxis,
    ListAxis,
    type ListInterruption,
    type ModelFactory,
    SheetAxis,
} from './axes'
import { animationFrames, FrameLoop, type FrameScheduler } from './frame_loop'
import { type Allocation, allocate, liftsOf } from './handoff'

/** The class that makes an element a native scroller of the recipe. */
export const NATIVE_SCROLLER_CLASS = 'ani-native-scroller'

/**
 * The binding's own stylesheet: the scroller's `touch-action: none` is author
 * CSS on the scroller itself, constant for the whole touch (G-7.5).
 */
export const NATIVE_SCROLLER_CSS = `.${NATIVE_SCROLLER_CLASS}{overflow-y:auto;touch-action:none;overscroll-behavior:contain}`

/** One finger increment and how it was shared (finger px, positive down). */
export interface HandoffRecord {
    readonly time: number
    /** The finger's travel since the Pan began. */
    readonly travel: number
    /** This event's increment. */
    readonly delta: number
    readonly sheet: number
    readonly list: number
    readonly overscroll: number
}

/** Diagnostics for tests and the lab; never needed to run the binding. */
export interface SheetListObserver {
    handoff?(record: HandoffRecord): void
    /** The list's `scrollTop` was written. */
    wrote?(scrollTop: number): void
    /** One frame of motion was stepped. */
    frame?(now: number): void
    /** The list's motion was stopped by native input or an external scroll. */
    interrupted?(cause: ListInterruption, scrollTop: number): void
}

/** What a caller's own sheet axis is made with. */
export interface SheetAxisContext {
    /** The stage's height (px), read at attach: the rubber band's extent. */
    readonly size: number
    readonly createModel: ModelFactory
}

/** The recipe's default sheet: a transform on the sheet ({@link SheetAxis}). */
export interface TransformSheetOptions {
    /** The sheet's travel (px) from its top bound down to its lowest position. */
    readonly travel: number
    /** The sheet's starting offset below its top bound (default 0). */
    readonly sheetOffset?: number
    /**
     * The non-drag path: a button whose click moves the sheet between its top
     * bound and its lowest position (keyboard and assistive technology click
     * it like any button).
     */
    readonly grabber?: HTMLElement
    readonly sheetAxis?: undefined
}

/**
 * A sheet axis of the caller's: the binding hands it the finger's share and
 * the lift (a detented sheet held by a layout drive lands on a detent).
 */
export interface CustomSheetOptions {
    readonly sheetAxis: (context: SheetAxisContext) => BoundAxis
    readonly travel?: undefined
    readonly sheetOffset?: undefined
    readonly grabber?: undefined
}

export type SheetListBindingOptions = (
    | TransformSheetOptions
    | CustomSheetOptions
) & {
    /** The sheet: the Pan's element. Contains the scroller. */
    readonly sheet: HTMLElement
    /** The list: `overflow: auto` with the {@link NATIVE_SCROLLER_CLASS}. */
    readonly scroller: HTMLElement
    /** The scroller's one content wrapper. */
    readonly content: HTMLElement
    /**
     * Whether a press on `target` may drive the sheet (the Pan's
     * `shouldReceive`, G-5.1): text entry keeps its own pointer.
     */
    readonly shouldReceive?: (target: Element) => boolean
    /** The frame source (default: the window's `requestAnimationFrame`). */
    readonly frames?: FrameScheduler
    /** The models (default `new ScrollModel(options)`); a test may script one. */
    readonly createModel?: ModelFactory
    readonly observer?: SheetListObserver
    /** The echo tolerance: only the (b′) mutation case passes anything else. */
    readonly echoPx?: number
    /**
     * Whether motion is reduced (default: the `prefers-reduced-motion: reduce`
     * media query, read at each release). Reduced, a release has no momentum
     * and a rubber band lands on its bound at once; the finger still drives
     * the drag directly.
     */
    readonly reducedMotion?: () => boolean
}

/** Far enough past a release for every closed-form motion to have rested. */
const AT_REST_MS = 60_000

function prefersReducedMotion(view: Window): boolean {
    return (
        view.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
    )
}

const createScrollModel: ModelFactory = (options) => new ScrollModel(options)

export class SheetListBinding {
    private readonly options: SheetListBindingOptions
    private axes: { sheet: BoundAxis; list: ListAxis } | null = null
    private pan: Pan | null = null
    private loop: FrameLoop | null = null
    /** The consumer that took the last non-zero part of the current drag. */
    private taker = -1
    /** The finger's translation when the Pan began, and its travel at the last event. */
    private origin = 0
    private travel = 0

    constructor(options: SheetListBindingOptions) {
        this.options = options
    }

    get attached(): boolean {
        return this.axes !== null
    }

    /** The sheet's offset below its top bound (px). */
    get sheetOffset(): number {
        return this.axes?.sheet.model.offset ?? 0
    }

    /** The list's model offset (overscroll included). */
    get listOffset(): number {
        return this.axes?.list.model.offset ?? 0
    }

    /** Whether a frame is scheduled (motion in progress). */
    get moving(): boolean {
        return this.loop?.running ?? false
    }

    attach(): void {
        if (this.axes) return
        const { sheet, scroller, content, observer } = this.options
        assertRecipe(sheet, scroller, content)
        const view = sheet.ownerDocument.defaultView!
        const createModel = this.options.createModel ?? createScrollModel
        const list = new ListAxis({
            scroller,
            content,
            createModel,
            wake: () => this.loop?.start(),
            wrote: observer?.wrote?.bind(observer),
            interrupted: observer?.interrupted?.bind(observer),
            echoPx: this.options.echoPx,
        })
        const stage = sheet.offsetParent ?? sheet.parentElement ?? sheet
        const size = Math.max(1, stage.clientHeight)
        const { options } = this
        const sheetAxis = options.sheetAxis
            ? options.sheetAxis({ size, createModel })
            : new SheetAxis({
                  sheet,
                  travel: options.travel,
                  size,
                  offset: options.sheetOffset,
                  createModel,
              })
        this.axes = { sheet: sheetAxis, list }
        this.loop = new FrameLoop(
            this.options.frames ?? animationFrames(view),
            this.tick
        )
        this.pan = new Pan({
            ...(options.shouldReceive && {
                shouldReceive: options.shouldReceive,
            }),
            onPress: (event) => this.press(event.time),
            onBegin: (event) => this.begin(event.translation.y),
            onChange: (event) => this.move(event.translation.y, event.time),
            onEnd: (event) => this.release(event.velocity.y, event.time),
            onCancel: (event) => this.release(0, event.time, false),
            onFail: () => this.release(0, view.performance.now(), false),
        })
        sheetAxis.render()
        this.pan.attach(sheet)
        this.options.grabber?.addEventListener('click', this.toggle)
    }

    detach(): void {
        if (!this.axes) return
        this.options.grabber?.removeEventListener('click', this.toggle)
        this.pan?.attach(null)
        this.pan = null
        this.loop?.stop()
        this.loop = null
        this.axes.list.detach()
        this.axes.sheet.detach()
        this.axes = null
        this.taker = -1
    }

    private reduced(): boolean {
        const { reducedMotion, sheet } = this.options
        return reducedMotion
            ? reducedMotion()
            : prefersReducedMotion(sheet.ownerDocument.defaultView!)
    }

    /** The grabber: the sheet to its other end, at once (no drag to continue). */
    private readonly toggle = (): void => {
        const sheet = this.axes?.sheet
        const { travel } = this.options
        if (!sheet || travel === undefined) return
        sheet.model.set(sheet.model.offset < travel / 2 ? travel : 0)
        sheet.render()
    }

    /** The consumers in their finger-up order: the sheet, then the list. */
    private get consumers(): readonly BoundAxis[] {
        const axes = this.axes
        return axes ? [axes.sheet, axes.list] : []
    }

    /**
     * A finger lands: motion stops, and the list resyncs from the DOM. A
     * consumer that declines (a sheet that cannot be held) declines the whole
     * press: the Pan fails with `'owner'` before it recognizes, so it never
     * captures nor arms the click canceller (D-G42).
     */
    private press(now: number): void {
        this.loop?.stop()
        let accepted = true
        for (const axis of this.consumers)
            if (!axis.press(now)) accepted = false
        this.taker = -1
        if (!accepted) this.pan?.cancel()
    }

    private begin(translation: number): void {
        this.origin = translation
        this.travel = 0
    }

    private move(translation: number, time: number): void {
        const travel = translation - this.origin
        const delta = travel - this.travel
        this.travel = travel
        const consumers = this.consumers
        const share: Allocation = allocate(consumers, delta)
        if (share.taker >= 0) this.taker = share.taker
        for (const axis of consumers) axis.render()
        this.options.observer?.handoff?.({
            time,
            travel,
            delta,
            sheet: share.taken[0] ?? 0,
            list: share.taken[1] ?? 0,
            overscroll: share.overscroll,
        })
    }

    /** The lift (with the Pan's velocity), or a press that ends without a drag. */
    private release(velocity: number, now: number, lifted = true): void {
        const consumers = this.consumers
        const reduced = this.reduced()
        const lifts = liftsOf(
            consumers,
            lifted ? this.taker : -1,
            reduced ? 0 : velocity
        )
        consumers.forEach((axis, index) => axis.lift(lifts[index]!, now))
        this.taker = -1
        // reduced motion: the return from past a bound lands at once
        if (reduced)
            for (const axis of consumers)
                if (!axis.model.settled) axis.model.step(now + AT_REST_MS)
        for (const axis of consumers) axis.render()
        if (consumers.some((axis) => !axis.model.settled)) this.loop?.start()
    }

    /** One frame: step what moves, write once, stop when everything rests. */
    private readonly tick = (now: number): boolean => {
        let moving = false
        for (const axis of this.consumers) {
            if (axis.model.settled) continue
            axis.model.step(now)
            axis.render()
            if (!axis.model.settled) moving = true
        }
        this.options.observer?.frame?.(now)
        return moving
    }
}

/** The recipe's shape (G-7.5), checked once at attach. */
function assertRecipe(
    sheet: HTMLElement,
    scroller: HTMLElement,
    content: HTMLElement
): void {
    if (!sheet.contains(scroller) || sheet === scroller)
        throw new Error('the sheet must be an ancestor of the scroller')
    if (content.parentElement !== scroller)
        throw new Error("the content wrapper must be the scroller's child")
    const style = sheet.ownerDocument.defaultView!.getComputedStyle(scroller)
    if (style.touchAction !== 'none')
        throw new Error(
            `the scroller needs touch-action: none as author CSS (${NATIVE_SCROLLER_CLASS}); it has ${style.touchAction || 'auto'}`
        )
    if (style.overflowY !== 'auto' && style.overflowY !== 'scroll')
        throw new Error('the scroller must stay a real overflow: auto element')
}
