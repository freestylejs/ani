/** An element that enters and leaves by the definitions of Ani 3. */
import type { RunResult } from '@freestylejs/ani-core'
import { defaultClock } from '@freestylejs/ani-core'
import { createAniError, endOf, styleOf } from '@freestylejs/ani-core/adapter'
import { value } from '@freestylejs/ani-core/ani'
import type {
    AniValue,
    Goal,
    Options,
    Style,
    Timeline,
} from '@freestylejs/ani-core/next'
import { DEV } from './env'
import { ExitWatchdog, resolveMaxExit } from './exit_watchdog'
import { linkPresence } from './presence_link'
import type { PresenceExitResult, PresenceHandle } from './types'

type Fields = Readonly<Record<string, unknown>>

/** `G`, without a say in what it is. */
type Known<G> = [G][G extends unknown ? 0 : never]

/** How an element enters and leaves. */
export interface PresenceMotion<G = any> {
    /**
     * How it comes in. It ends as the page has the element anyway: where
     * nothing else says, `{ opacity: 1, x: 0 }`.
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

/** The limit of an exit that never ends, in seconds. */
const ENDLESS_MAX_EXIT = 10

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
): Style {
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
export function createPresence<G = any>(
    element: HTMLElement,
    motion: PresenceMotion<G>,
    options: PresenceOptions<G> = {}
): PresenceHandle {
    const { maxExit: limit, render, ...rest } = options
    const maxExit = resolveMaxExit(limit, 'createPresence')
    const clock = rest.clock ?? defaultClock
    const ends = presenceEnds(motion as PresenceMotion, rest.transition)

    let moving: AniValue<any> | null = null
    let phase: PresenceHandle['phase'] = 'present'
    let disposed = false
    /** Counts the phases: what an earlier one still answers says nothing now. */
    let turn = 0
    const watchdog = new ExitWatchdog(clock)
    let leaving: {
        readonly promise: Promise<PresenceExitResult>
        readonly resolve: (result: PresenceExitResult) => void
    } | null = null
    // layout crossfades this exit must outlive (presence_link.ts)
    const holds = new Set<Promise<void>>()
    const unlink = linkPresence(element, {
        // an ended exit is still leaving: the element waits for its owner to
        // unmount it (a reduced-motion exit ends before the flush that pairs it)
        get exiting() {
            return phase === 'exiting' || phase === 'exited'
        },
        opacity: 'opacity' in ends.there,
        hold(until) {
            holds.add(until)
            void until.then(() => holds.delete(until))
        },
    })

    const go = (motionOf: unknown, from: Fields): Timeline => {
        if (moving === null) {
            const made = value(from as any, rest as object) as AniValue<any>
            made.bind(element, render as never)
            moving = made
        }
        return moving.to(motionOf as never)
    }

    const left = (result: PresenceExitResult): void => {
        if (result === 'exited' || result === 'timeout') phase = 'exited'
        watchdog.disarm()
        const ended = leaving
        leaving = null
        ended?.resolve(result)
    }

    return {
        get phase() {
            return phase
        },

        async enter(): Promise<RunResult> {
            if (disposed) return 'disposed'
            // a motion that is rejected changes nothing
            const run = go(motion.enter, ends.from)
            const mine = ++turn
            if (phase === 'exiting') left('interrupted')
            phase = 'entering'
            const result = await run.finished
            if (mine === turn && !disposed) phase = 'present'
            return result
        },

        exit(): Promise<PresenceExitResult> {
            if (disposed) return Promise.resolve('disposed')
            if (leaving !== null) return leaving.promise
            const run = go(motion.exit, ends.there)
            const mine = ++turn
            const current = () => mine === turn && !disposed
            phase = 'exiting'
            let resolve!: (result: PresenceExitResult) => void
            const promise = new Promise<PresenceExitResult>((done) => {
                resolve = done
            })
            leaving = { promise, resolve }
            void run.finished.then(async (result) => {
                // the release waits for every crossfade on this element
                while (result === 'ended' && holds.size > 0 && current())
                    await Promise.all(holds)
                if (current())
                    left(result === 'ended' ? 'exited' : 'interrupted')
            })
            const { duration } = run
            watchdog.arm(
                maxExit ??
                    (Number.isFinite(duration)
                        ? duration + 1
                        : ENDLESS_MAX_EXIT),
                () => {
                    if (!current()) return
                    turn++
                    moving?.stop()
                    left('timeout')
                }
            )
            return promise
        },

        get disposed() {
            return disposed
        },

        dispose(): void {
            if (disposed) return
            disposed = true
            left('disposed')
            phase = 'exited'
            unlink()
            moving?.dispose()
        },
    }
}
