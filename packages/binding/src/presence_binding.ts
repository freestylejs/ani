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

/** What an element runs by a rule: a CSS animation or a CSS transition. */
interface RuleAnimation extends Animation {
    readonly animationName?: string
    readonly transitionProperty?: string
}

const nameOf = ({ animationName, transitionProperty }: RuleAnimation) =>
    animationName ?? transitionProperty

/** One of them as it was before a measure, which may end it. */
function snapshot(one: RuleAnimation) {
    const { target, pseudoElement } = one.effect as KeyframeEffect
    const { currentTime, pending, playState, playbackRate } = one
    return {
        one,
        target,
        pseudoElement,
        currentTime,
        pending,
        playState,
        playbackRate,
    }
}

/** Where `node` is, and the open shadow trees beside it. */
function treesOf(node: HTMLElement): (Document | ShadowRoot)[] {
    const trees = [node.getRootNode() as Document | ShadowRoot]
    const into = ({ shadowRoot }: Element) => {
        if (!shadowRoot) return
        trees.push(shadowRoot)
        shadowRoot.querySelectorAll('*').forEach(into)
    }
    if (node.parentElement) into(node.parentElement)
    node.parentNode?.querySelectorAll('*').forEach(into)
    return trees
}

/**
 * Keeps the next event of each of `types` about `one` from the page, which was
 * told of it before.
 */
function hush(one: RuleAnimation, types: readonly string[]): void {
    const { target, pseudoElement } = one.effect as KeyframeEffect
    const view = target?.ownerDocument.defaultView
    if (!view) return
    const stop = (event: Event) => {
        const {
            animationName,
            propertyName,
            pseudoElement: part,
        } = event as AnimationEvent & TransitionEvent
        if (
            event.target !== target ||
            part !== (pseudoElement ?? '') ||
            (animationName ?? propertyName) !== nameOf(one)
        )
            return
        view.removeEventListener(event.type, stop, true)
        // the page itself ended one that runs no more
        const runs = target
            ?.getAnimations({ subtree: true })
            .some(
                (now) =>
                    nameOf(now) === nameOf(one) &&
                    (now.effect as KeyframeEffect).pseudoElement ===
                        pseudoElement
            )
        if (runs || !event.type.endsWith('cancel'))
            event.stopImmediatePropagation()
    }
    for (const type of types) view.addEventListener(type, stop, true)
    // they are sent as the next frame begins
    view.requestAnimationFrame(() =>
        view.requestAnimationFrame(() => {
            for (const type of types) view.removeEventListener(type, stop, true)
        })
    )
}

/**
 * Runs `measure`, which sets an element among others for a moment. A rule that
 * counts children (`:last-child`) and animates has it start its animation or
 * its transition anew for that: each goes on from where it was, and one that
 * was over stays over.
 */
function undisturbed<T>(node: HTMLElement, measure: () => T): T {
    const trees = treesOf(node)
    const listed = () =>
        trees
            .flatMap((tree): RuleAnimation[] => tree.getAnimations?.() ?? [])
            .filter((one) => nameOf(one) !== undefined)
    const was = listed().map(snapshot)
    const result = measure()
    const known = new Map(was.map((past) => [past.one, past]))
    for (const one of listed()) {
        const effect = one.effect as KeyframeEffect
        let past = known.get(one)
        // WebKit starts the same one anew where another rule had it for a moment
        if (past && past.currentTime === one.currentTime) continue
        if (!past) {
            const at = was.findIndex(
                ({ one: old, target, pseudoElement }) =>
                    target === effect.target &&
                    pseudoElement === effect.pseudoElement &&
                    old.animationName === one.animationName &&
                    old.transitionProperty === one.transitionProperty
            )
            if (at >= 0) [past] = was.splice(at, 1)
        }
        if (!past) {
            one.cancel()
            continue
        }
        // Chromium keeps one that a script has paused, beside the new one
        if (past.one !== one) past.one.cancel()
        const before = past.one.effect as KeyframeEffect
        const timing = before.getTiming()
        // where a transition came from no rule says
        if (one.transitionProperty) {
            effect.setKeyframes(before.getKeyframes() as unknown as Keyframe[])
            effect.updateTiming(timing as OptionalEffectTiming)
        }
        const time = past.currentTime
        one.currentTime = time
        if (one.playbackRate !== past.playbackRate)
            one.playbackRate = past.playbackRate
        // one that a rule pauses is, and goes on as soon as the rule says
        if (past.playState === 'paused' && one.playState !== 'paused')
            one.pause()
        // the page was told nothing of one that waits for its first frame, and
        // not that one began whose delay is not over
        if (past.pending && past.playState === 'running') continue
        const begun = typeof time !== 'number' || time > (timing.delay ?? 0)
        const over = past.playState === 'finished'
        const told = one.transitionProperty
            ? ['transitionrun', 'transitioncancel', begun && 'transitionstart']
            : [
                  over ? 'animationend' : 'animationcancel',
                  begun && 'animationstart',
              ]
        hush(
            one,
            told.filter((type) => typeof type === 'string')
        )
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
 * A length as no page writes it. A framework writes again only what changed: a
 * margin of the page that is the same here would be lost once this is gone.
 */
const spelled = (x: number) => `${x.toFixed(4)}px`
const NONE = /*@__PURE__*/ spelled(0)

/**
 * The style that lifts an exiting element out of the flow where it is
 * (`popLayout`). One inside another that is lifted with it stays where it is
 * in there. Margins and insets are given by both their names: whichever of them
 * the page has is written again as it comes back, after the other is taken away.
 */
export function popStyle(element: HTMLElement, context: PresenceContextValue) {
    if (carried(element, context)) return {}
    const { left, top, width, height } = popBox(element, popReaders())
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
    /^(?:margin|inset|top|right|bottom|left|width|height|position|box-sizing|pointer-events)/

/**
 * An element that was lifted out of the flow, or set back in it, is there at
 * once: a CSS `transition` on `all` would take it there slowly. Those of its
 * color and the like are the page's.
 */
function placed(element: HTMLElement): void {
    for (const one of element.getAnimations?.() ?? [])
        if (PLACE.test((one as RuleAnimation).transitionProperty ?? ''))
            one.cancel()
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
        if (element && (context.present ? this.#lifted : context.popLayout)) {
            placed(element)
            // a framework that writes the style after this is done by then
            queueMicrotask(() => placed(element))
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
