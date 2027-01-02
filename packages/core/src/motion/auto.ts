/**
 * Who draws a value that names no engine. Each time it is sent somewhere, the
 * browser is given what it moves at least as well as the clock would, and a
 * page that is busy cannot hold up: a transform, an opacity or a filter of an
 * element. Everything else is the clock's, as it is with `ani.frames`.
 *
 * What the application may see of a motion decides too. One it is told of
 * every frame (`onUpdate`), draws itself (`render`), drives (`scrub`), follows
 * with a pointer or runs on a time of its own stays with the clock, and one
 * the browser has comes back, from where it is, as soon as any of that begins.
 */
import type { Clock, Guest } from '~/loop'
import type { Chooser, Core, Engine, Stage, Staging } from './core'
import { ACCELERATED, BrowserStage, beforeFrame } from './native'
import type { Shape } from './shape'

/**
 * The most elements the browser is given in one frame. An animation of the
 * browser costs the page some 0.17 ms to start, a tenth of that by the clock:
 * a hundred at once would take the whole frame they start in, and be seen
 * (`pnpm bench:engine`). What does not fit starts with the clock, and is given
 * to the browser in the frames after, as many a frame, from where it is: a
 * motion the browser draws costs the page less in all, and a busy page does
 * not hold it up.
 */
export const CROWD = 30
/** One sent again sooner than this after it was drawn, in ms, follows a hand: each of its ways lives a frame or two. */
const CHASE = 50

const XHTML = 'http://www.w3.org/1999/xhtml'

/** A clock that tells when its time is no longer the page's. */
type Lender = Clock & {
    lend(guest: Guest): void
    unlend(guest: Guest): void
    readonly lastFrame: number
}

/** What was given to the browser since the last frame, and how many elements that is. */
const crowd = new Set<Core>()
let crowded = 0
/** It was too much: until the next frame what is sent starts with the clock. */
let full = false
/** What started with the clock for want of room, in the order it came: offered again at the next frame. */
let later: Set<Core> | null = null

function uncrowd(): void {
    crowd.clear()
    crowded = 0
    full = false
    const waiting = later
    later = null
    // the first to wait are the first to go, as many as there is room for
    if (waiting !== null) for (const core of waiting) core.offer()
}

/** Whether there is room for `count` more elements in this frame. One with none waits for the next. */
function joins(core: Core, count: number): boolean {
    if (crowd.has(core)) return true
    if (crowd.size === 0 && later === null) beforeFrame(uncrowd)
    if (crowded + count <= CROWD) {
        crowd.add(core)
        crowded += count
        return true
    }
    full = true
    wait(core)
    return false
}

function wait(core: Core): void {
    if (later === null) {
        later = new Set()
        if (crowd.size === 0) beforeFrame(uncrowd)
    }
    later.add(core)
}

/** Whether the browser's time is there, and has what it takes to be given a motion. */
const hasBrowser = (): boolean =>
    typeof document === 'object' &&
    typeof KeyframeEffect === 'function' &&
    typeof Animation === 'function' &&
    typeof requestAnimationFrame === 'function' &&
    document.timeline !== undefined

/** An element of this very page: another document has a time of its own, and a shape is drawn by the page in every browser. */
function isElement(target: unknown): boolean {
    const { ownerDocument, namespaceURI, animate } = target as Partial<Element>
    return (
        typeof animate === 'function' &&
        ownerDocument === document &&
        namespaceURI === XHTML
    )
}

/** For each number of a shape, whether it only moves a style the browser has a thread for. */
function lightOf(shape: Shape): readonly boolean[] {
    if (shape.light !== null) return shape.light
    const light = new Array<boolean>(shape.count).fill(false)
    const heavy = new Array<boolean>(shape.count).fill(false)
    // one number written into two styles is the browser's only where both are
    for (const { name, parts } of shape.declarations) {
        const fast = ACCELERATED.test(name)
        for (const { lane } of parts) (fast ? light : heavy)[lane] = true
    }
    for (let i = 0; i < light.length; i++) if (heavy[i]) light[i] = false
    return (shape.light = light)
}

/** How many elements it moves, where the browser can draw all of that; 0 where it cannot. */
function elementsOf({ items }: Core): number {
    if (items.length > CROWD) return 0
    let count = 0
    for (const { moving, painter: first, lanes, shape } of items) {
        if (moving === 0) continue
        for (let painter = first; painter !== null; painter = painter.next) {
            const { render, target, look } = painter
            if (render !== null || !isElement(target)) return 0
            // a style written with ani.style is a definition: the browser takes it as it does a key's
            const light = lightOf(look ?? shape)
            for (const lane of lanes)
                if (lane.moving && !light[lane.slot]) return 0
            count++
        }
    }
    return count <= CROWD ? count : 0
}

/** Whether it goes somewhere for longer than a moment. */
function isCalm(core: Core): boolean {
    const now = Math.floor(performance.now())
    const chased = core.shown && now - core.sent < CHASE
    core.sent = now
    core.shown = false
    return !chased
}

const NONE = /^(?:0s,\s*)*0s$/

/** The styles a shape writes, as the page names them. */
const namesOf = ({ declarations }: Shape): string[] =>
    declarations.map(({ name }) =>
        name === 'backdropFilter' ? 'backdrop-filter' : name
    )

/** Whether the page's own styles move one of `names` too: they would play again what the browser leaves behind. */
function hasTransition(element: Element, names: readonly string[]): boolean {
    const { transitionDuration, transitionDelay, transitionProperty } =
        getComputedStyle(element)
    if (!transitionDuration || !transitionProperty) return false
    if (NONE.test(transitionDuration) && NONE.test(transitionDelay))
        return false
    return transitionProperty
        .split(',')
        .some((one) => one.trim() === 'all' || names.includes(one.trim()))
}

class AutoStage extends BrowserStage {
    protected override readonly worn = true
    // one sent somewhere again and again goes to the clock (`isCalm`)
    protected override readonly rushed = false

    /** Read before anything of this frame is written. */
    override fits(): boolean {
        for (const { changed, moving, painter: first, shape } of this.core
            .items) {
            if (!changed || moving === 0) continue
            for (
                let painter = first;
                painter !== null;
                painter = painter.next
            ) {
                const { target, look } = painter
                if (
                    hasTransition(
                        target as unknown as Element,
                        namesOf(look ?? shape)
                    )
                ) {
                    // it is not asked again: its page is written so
                    this.core.pinned = true
                    return false
                }
            }
        }
        return true
    }

    /** Another look is the application's to draw. */
    override looksLike(): boolean {
        return false
    }
}

const chooser: Chooser = {
    takes(core, sent, again = false, still = false) {
        if (full && (sent || again)) {
            if (elementsOf(core) > 0) wait(core)
            return false
        }
        if (core.pinned || core.listeners.length > 0 || core.read !== undefined)
            return false
        const clock = core.clock as Partial<Lender>
        if (clock.onDocumentTimeline !== true || clock.lend === undefined)
            return false
        // after the clock: on a clock the browser cannot take, this walk is never paid
        if (core.chasing) return false
        // one that follows a hand is asked again and again: this first. One held and let go goes nowhere new
        if (sent && !still && !isCalm(core)) return false
        if (!hasBrowser()) return false
        const count = elementsOf(core)
        return count > 0 && ((!sent && !again) || joins(core, count))
    },
    stage(core): Stage {
        return new AutoStage(core)
    },
    lend(core) {
        const clock = core.clock as Lender
        clock.lend(core)
        return clock.lastFrame
    },
    unlend(core) {
        ;(core.clock as Lender).unlend(core)
    },
}

const byClock = (): null => null

const automatic: Staging = { stage: byClock, chooser }

/** What draws a value that names no engine. */
export const auto: Engine = automatic as unknown as Engine

declare const FRAMES: unique symbol
/** What `ani.frames` is: an engine that an input can still scrub. */
export interface ClockEngine extends Engine {
    readonly [FRAMES]: true
}

const always: Staging = { stage: byClock, chooser: null }

/** Every frame of the clock draws, whatever moves. */
export const frames: ClockEngine = always as unknown as ClockEngine
