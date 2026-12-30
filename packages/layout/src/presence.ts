/** An element that enters and leaves by definitions of `ani`. */

import {
    type AniValue,
    defaultClock,
    type Goal,
    type Options,
    type RunResult,
    type Style,
    type Timeline,
} from '@freestylejs/ani-core'
import {
    createAniError,
    type Drawable,
    type Drawing,
    drawnAgain,
    endOf,
    type OnlyStyles,
    styleOf,
} from '@freestylejs/ani-core/adapter'
import { value } from '@freestylejs/ani-core/ani'
import { DEV } from './env'
import { resolveMaxExit } from './exit_watchdog'
import { PresenceLife } from './presence_life'
import type { PresenceExitResult, PresenceHandle } from './types'

type Fields = Readonly<Record<string, unknown>>

/** `G`, without a say in what it is. */
type Known<G> = [G][G extends unknown ? 0 : never]

/** How an element enters and leaves. */
export interface PresenceMotion<G = any> {
    /**
     * How it comes in. It ends as the page has the element anyway: where
     * nothing else says, `{ opacity: 1, translateY: 0 }`.
     */
    readonly enter: Goal<G>
    /** How it goes. It may move only what `enter` brings back. */
    readonly exit: Goal<Known<G>>
    /** What it comes in from. Default: where `exit` ends. */
    readonly initial?: { readonly [K in keyof Known<G>]?: unknown }
}

export interface PresenceOptions<G = any> extends Options<G> {
    /** Draws the element; without it, each key is the style of its name. */
    readonly render?: ((value: G) => Style) | undefined
    /**
     * The longest an exit may take, in seconds of the clock; `Infinity`: any
     * time. Default: its own length and 1 second more, or 10 for one that
     * never ends.
     */
    readonly maxExit?: number | undefined
}

/** Options with a function that draws, held against the names of CSS: `R` is what it returns. */
export interface PresenceRender<G, R extends Style> {
    readonly render: ((value: G) => R & OnlyStyles<R>) | undefined
}

/** What the element starts an entrance with, and what it is like once it is there. */
export function presenceEnds(
    { initial = {}, enter, exit }: PresenceMotion,
    transition?: unknown
): { readonly from: Fields; readonly there: Fields } {
    const inside = endOf(enter, transition)
    const outside = endOf(exit, transition)
    for (const key in { ...outside, ...initial })
        if (!(key in inside))
            throw createAniError(
                TypeError,
                'ANI_INVALID_CONFIG',
                DEV
                    ? `[ani-layout] presence: enter has to say where "${key}" ends, since ${key in outside ? 'exit' : 'initial'} moves it.`
                    : ''
            )
    const from: Record<string, unknown> = {}
    const there: Record<string, unknown> = {}
    for (const key in inside) {
        const start = (initial as Fields)[key]
        const written = (to: unknown): unknown =>
            // a text is declared once, by `initial`
            typeof start === 'object' && start !== null && 'codec' in start
                ? { ...start, value: to }
                : to
        there[key] = written(inside[key])
        from[key] = start ?? written(outside[key] ?? inside[key])
    }
    return { from, there }
}

/** The style an element that is about to enter starts with. */
export function enteringStyle(
    motion: PresenceMotion,
    options: PresenceOptions = {}
): Drawing {
    return styleOf(
        presenceEnds(motion, options.transition).from,
        (options.render as never) ?? null,
        0
    )
}

/**
 * Lets one element enter and leave. The element is the caller's: nothing is
 * unmounted, and nothing written until it enters or leaves. An exit that is
 * turned back goes on from where it is, as fast as it moves.
 */
export function createPresence<G, R extends Style>(
    element: HTMLElement,
    motion: PresenceMotion<G>,
    options: PresenceOptions<G> & PresenceRender<G, R>
): PresenceHandle
/** Without a `render` each key is the style of its name, so each has to be one. */
export function createPresence<G = any>(
    element: HTMLElement,
    motion: PresenceMotion<G> & Drawable<G, unknown>,
    options?: PresenceOptions<G>
): PresenceHandle
export function createPresence(
    element: HTMLElement,
    motion: PresenceMotion,
    options: PresenceOptions = {}
): PresenceHandle {
    const { maxExit: limit, render, ...rest } = options
    const maxExit = resolveMaxExit(limit, 'createPresence')
    const clock = rest.clock ?? defaultClock
    const ends = presenceEnds(motion, rest.transition)

    let moving: AniValue<any> | null = null
    const life = new PresenceLife(
        element,
        'opacity' in ends.there,
        clock,
        maxExit
    )

    const go = (motionOf: unknown, from: Fields): Timeline => {
        if (moving === null) {
            const made = value(from as any, rest) as AniValue<any>
            made.bind(element, render as never)
            moving = made
        } else {
            // its owner may have rendered over the styles since the last one
            drawnAgain(moving)
        }
        return moving.to(motionOf as never)
    }

    return {
        get phase() {
            return life.phase
        },

        async enter(): Promise<RunResult> {
            if (life.disposed) return 'disposed'
            // a motion that is rejected changes nothing
            const run = go(motion.enter, ends.from)
            const current = life.enter()
            const result = await run.finished
            if (current()) life.phase = 'present'
            return result
        },

        exit(): Promise<PresenceExitResult> {
            if (life.disposed) return Promise.resolve('disposed')
            if (life.pending) return life.pending
            const { finished, duration } = go(motion.exit, ends.there)
            return life.exit(() => ({
                finished,
                duration,
                stop: () => moving?.stop(),
            }))
        },

        get disposed() {
            return life.disposed
        },

        dispose(): void {
            if (life.disposed) return
            life.dispose()
            moving?.dispose()
        },
    }
}
