import {
    type AnimationNode,
    type AnimationStateShape,
    ani,
    createStates,
    defaultClock,
    type GroupableRecord,
    type RunResult,
    type StateProps,
    timing,
} from '@freestylejs/ani-core'
import { ExitWatchdog, resolveMaxExit } from './exit_watchdog'
import { linkPresence } from './presence_link'
import type {
    PresenceExitResult,
    PresenceHandle,
    PresenceMotion,
    PresenceOptions,
} from './types'

/** The watchdog's limit (s) when the exit has no finite duration (§9.6). */
const ENDLESS_MAX_EXIT = 10
const SNAP_DURATION = 0.01

function jumpNode<G extends GroupableRecord>(present: G): AnimationNode<G> {
    const node = ani<GroupableRecord>({
        to: present,
        duration: SNAP_DURATION,
        timing: timing.linear(),
    })
    return node as unknown as AnimationNode<G>
}

function exitResult(result: RunResult): PresenceExitResult {
    switch (result) {
        case 'ended':
            return 'exited'
        case 'disposed':
            return 'disposed'
        case 'interrupted':
        case 'reset':
        case 'skipped':
            return 'interrupted'
    }
}

/**
 * Per-element presence handle.
 *
 * The element is owned by the caller. `createPresence` owns the state machine,
 * the exit/enter timelines and the watchdog. It never unmounts anything.
 * The exit and its watchdog run on one clock: `options.clock`, else
 * `defaultClock` (ARCHITECTURE §9.6).
 */
export function createPresence<G extends GroupableRecord>(
    element: HTMLElement,
    motion: PresenceMotion<G>,
    options: PresenceOptions = {}
): PresenceHandle {
    const maxExit = resolveMaxExit(options.maxExit, 'createPresence')
    const clock = options.clock ?? defaultClock
    const present = jumpNode(motion.present)
    const enter = motion.enter ?? present
    const machine = createStates({
        initial: 'present',
        states: {
            present,
            enter,
            exit: motion.exit,
        },
        initialValue: motion.present,
        clock,
        reducedMotion: options.reducedMotion,
    } as unknown as StateProps<AnimationStateShape>)

    let unbind: (() => void) | null = null
    const offTransition = machine.onTransition((_state, timeline) => {
        transitioned = true
        unbind?.()
        unbind = timeline.bind(
            element,
            options.resolver ? { resolver: options.resolver } : undefined
        )
    })

    let phase: PresenceHandle['phase'] = 'present'
    let disposed = false
    let transitioned = false
    let exitGeneration = 0
    let enterGeneration = 0
    const watchdog = new ExitWatchdog(clock)
    let resolveExit: ((result: PresenceExitResult) => void) | null = null
    let exitPromise: Promise<PresenceExitResult> | null = null
    // layout crossfades this exit must outlive (presence_link.ts)
    const holds = new Set<Promise<void>>()
    const unlink = linkPresence(element, {
        // an ended exit is still leaving: the element waits for its owner to
        // unmount it (a reduced-motion exit ends before the flush that pairs it)
        get exiting() {
            return phase === 'exiting' || phase === 'exited'
        },
        opacity: 'opacity' in motion.present,
        hold(until) {
            holds.add(until)
            void until.then(() => holds.delete(until))
        },
    })

    const finishExit = (result: PresenceExitResult): void => {
        if (result === 'exited' || result === 'timeout') phase = 'exited'
        watchdog.disarm()
        const resolve = resolveExit
        resolveExit = null
        exitPromise = null
        resolve?.(result)
    }

    const armWatchdog = (generation: number): void => {
        const duration = machine.timeline().duration
        const limit =
            maxExit ??
            (Number.isFinite(duration) ? duration + 1 : ENDLESS_MAX_EXIT)
        watchdog.arm(limit, () => {
            if (
                disposed ||
                phase !== 'exiting' ||
                generation !== exitGeneration
            ) {
                return
            }
            machine.dispose()
            finishExit('timeout')
        })
    }

    const handle: PresenceHandle = {
        get phase() {
            return phase
        },

        enter(): Promise<RunResult> {
            if (disposed) return Promise.resolve('disposed')
            if (phase === 'exiting') {
                exitGeneration++
                finishExit('interrupted')
            }
            phase = 'entering'
            const generation = ++enterGeneration
            const run = transitioned
                ? machine.transitionTo('enter')
                : machine.transitionTo('enter', {
                      from: motion.initial ?? motion.present,
                  })
            return run.then((result) => {
                if (
                    !disposed &&
                    phase === 'entering' &&
                    generation === enterGeneration
                ) {
                    // a machine the watchdog disposed ran no enter (§9.6)
                    phase = result === 'disposed' ? 'exited' : 'present'
                }
                return result
            })
        },

        exit(): Promise<PresenceExitResult> {
            if (disposed) return Promise.resolve('disposed')
            if (exitPromise) return exitPromise
            enterGeneration++
            const generation = ++exitGeneration
            phase = 'exiting'
            let resolve!: (result: PresenceExitResult) => void
            const promise = new Promise<PresenceExitResult>((done) => {
                resolve = done
            })
            exitPromise = promise
            resolveExit = resolve
            const current = () =>
                !disposed &&
                phase === 'exiting' &&
                generation === exitGeneration
            void machine.transitionTo('exit').then(async (result) => {
                if (!current()) return
                const exit = exitResult(result)
                // the release waits for every crossfade on this element
                while (exit === 'exited' && holds.size > 0 && current()) {
                    await Promise.all(holds)
                }
                if (current()) finishExit(exit)
            })
            armWatchdog(generation)
            return promise
        },

        get disposed() {
            return disposed
        },

        dispose(): void {
            if (disposed) return
            disposed = true
            exitGeneration++
            enterGeneration++
            watchdog.disarm()
            finishExit('disposed')
            phase = 'exited'
            offTransition()
            unlink()
            unbind?.()
            unbind = null
            machine.dispose()
        },
    }

    return handle
}
