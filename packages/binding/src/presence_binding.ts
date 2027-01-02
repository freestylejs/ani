import { type Clock, defaultClock } from '@freestylejs/ani-core'
import {
    createPresence,
    type PresenceHandle,
    type PresenceMotion,
    type PresenceOptions,
} from '@freestylejs/ani-layout'
import { PresencePhaseClock } from './phase_clock'
import { type Affine, type PopReaders, popBox } from './pop_geometry'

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

/** How far apart a frame is measured, in px: far, as rects are rounded. */
const SPAN = 1000

/** CSS animations an element runs by a rule, as the browser lists them. */
interface RuleAnimation extends Animation {
    readonly animationName?: string
}

/**
 * Runs `measure`, which sets an element among others for a moment. A rule that
 * counts children (`:last-child`) and animates has it start its animation anew
 * for that: each goes on from where it was, and one that was over stays over.
 */
function undisturbed<T>(node: HTMLElement, measure: () => T): T {
    const root = node.getRootNode() as Document | ShadowRoot
    const listed = () =>
        (root.getAnimations?.() ?? []).filter(
            (one: RuleAnimation) => one.animationName !== undefined
        ) as RuleAnimation[]
    const was = listed().map((one) => {
        const { target, pseudoElement } = one.effect as KeyframeEffect
        const { animationName, currentTime, playState } = one
        return {
            one,
            target,
            pseudoElement,
            animationName,
            currentTime,
            playState,
        }
    })
    const result = measure()
    const known = new Set<Animation>(was.map(({ one }) => one))
    for (const one of listed()) {
        if (known.has(one)) continue
        const { target, pseudoElement } = one.effect as KeyframeEffect
        const at = was.findIndex(
            (past) =>
                past.target === target &&
                past.pseudoElement === pseudoElement &&
                past.animationName === one.animationName
        )
        const [past] = at < 0 ? [] : was.splice(at, 1)
        if (past) {
            one.currentTime = past.currentTime
            if (past.playState === 'paused') one.pause()
        } else one.cancel()
    }
    return result
}

/**
 * The frames measured since the last change of the page, by parent and by what
 * of a child chooses its containing block. Many leave at once, and each measure
 * costs the browser a layout.
 */
let frames: Map<ParentNode, Map<string, Affine>> | null = null
const forget = () => {
    frames = null
}

/**
 * Where the browser draws an absolute box that stands beside `node`. What its
 * containing block is, where it starts and how it is scaled, zoomed, turned
 * and scrolled all show in the rects of three points set in it.
 */
function frameOf(node: HTMLElement): Affine {
    const parent = node.parentNode
    const { gridArea, zoom } = getComputedStyle(node)
    const own = `grid-area:${gridArea};zoom:${zoom}`
    // an inline box of several parts has a frame in each, so there the points
    // stand next to the element
    const inline =
        node.parentElement !== null &&
        getComputedStyle(node.parentElement).display === 'inline'
    if (!parent || inline)
        return undisturbed(node, () => measuredFrame(node, own, inline))
    if (!frames) {
        frames = new Map()
        queueMicrotask(forget)
    }
    const key = `${node.slot};${own}`
    let of = frames.get(parent)
    if (!of) {
        of = new Map()
        frames.set(parent, of)
    }
    let frame = of.get(key)
    if (!frame) {
        frame = undisturbed(node, () => measuredFrame(node, own, false))
        of.set(key, frame)
    }
    return frame
}

function measuredFrame(
    node: HTMLElement,
    own: string,
    inline: boolean
): Affine {
    const page = node.ownerDocument
    const point = (x: number, y: number, more: string) => {
        const at = page.createElement('ani-point')
        at.style.cssText = `all:initial;position:absolute;left:${x}px;top:${y}px;${more}`
        return at
    }
    // clipped, so that no scrolling container gets longer by it
    const origin = point(
        0,
        0,
        `width:0;height:0;overflow:hidden;visibility:hidden;${own}`
    )
    const across = point(SPAN, 0, '')
    const down = point(0, SPAN, '')
    origin.append(across, down)
    origin.slot = node.slot
    const { style } = node
    const position = style.getPropertyValue('position')
    const priority = style.getPropertyPriority('position')
    if (inline) {
        node.after(origin)
        // whether a block splits the inline box decides which part comes first
        style.setProperty('position', 'absolute', 'important')
    } else node.parentNode?.append(origin)
    const o = origin.getBoundingClientRect()
    const u = across.getBoundingClientRect()
    const v = down.getBoundingClientRect()
    origin.remove()
    if (inline) style.setProperty('position', position, priority)
    return [
        (u.left - o.left) / SPAN,
        (u.top - o.top) / SPAN,
        (v.left - o.left) / SPAN,
        (v.top - o.top) / SPAN,
        o.left,
        o.top,
    ]
}

/**
 * Reads of one moment. WebKit's rect of what its compositor moves is an old
 * one until the animation is set again, its computed style is always the
 * present one, and its time goes on between the two: each is read with the
 * running animations set to the time they had at the first.
 */
function popReaders(): PopReaders<HTMLElement> {
    const times = new Map<Animation, CSSNumberish>()
    const still = (node: HTMLElement): HTMLElement => {
        for (const one of node.getAnimations?.() ?? []) {
            const time = times.get(one) ?? one.currentTime
            if (one.playState !== 'running' || time === null) continue
            times.set(one, time)
            one.currentTime = time
        }
        return node
    }
    return {
        style: (node) => getComputedStyle(still(node)),
        rect: (node) => still(node).getBoundingClientRect(),
        frame: frameOf,
    }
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
 * The style that lifts an exiting element out of the flow where it is
 * (`popLayout`). One inside another that is lifted with it stays where it is
 * in there.
 */
export function popStyle(element: HTMLElement, context: PresenceContextValue) {
    if (carried(element, context)) return {}
    return {
        position: 'absolute',
        ...popBox(element, popReaders()),
        margin: 0,
        boxSizing: 'border-box',
        pointerEvents: 'none',
        // one on `all` would start all of the above from what it was
        transition: 'none',
    } as const
}

/**
 * An exit that was lifted out and turned back is in the flow again at once: a
 * CSS `transition` on `all` would take its margins and its size there slowly.
 */
function landed(element: HTMLElement): void {
    const { style } = element
    // by its own name, or as the page wrote it, which may hold a `var()`
    const name = style.getPropertyValue('transition')
        ? 'transition'
        : 'transition-property'
    const value = style.getPropertyValue(name)
    const priority = style.getPropertyPriority(name)
    style.setProperty('transition-property', 'none', 'important')
    void getComputedStyle(element).marginTop
    style.removeProperty('transition-property')
    if (value) style.setProperty(name, value, priority)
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
        if (this.#started === phase) return
        // the page changed
        forget()
        const { element } = this
        if (this.#lifted && context.present && element) {
            landed(element)
            // a framework that writes the style after this is done by then
            queueMicrotask(() => landed(element))
        }
        this.#lifted = !context.present && context.popLayout
        this.#started = phase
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
