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
import { resolveMaxExit } from './exit_watchdog'
import { PresenceLife } from './presence_life'
import type {
    PresenceExitResult,
    PresenceHandle,
    PresenceMotion,
    PresenceOptions,
} from './types'

const SNAP_DURATION = 0.01

function jumpNode<G extends GroupableRecord>(present: G): AnimationNode<G> {
    const node = ani<GroupableRecord>({
        to: present,
        duration: SNAP_DURATION,
        timing: timing.linear(),
    })
    return node as unknown as AnimationNode<G>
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

    let transitioned = false
    let unbind: (() => void) | null = null
    const offTransition = machine.onTransition((_state, timeline) => {
        transitioned = true
        unbind?.()
        unbind = timeline.bind(
            element,
            options.resolver ? { resolver: options.resolver } : undefined
        )
    })
    const life = new PresenceLife(
        element,
        'opacity' in motion.present,
        clock,
        maxExit
    )

    return {
        get phase() {
            return life.phase
        },

        enter(): Promise<RunResult> {
            if (life.disposed) return Promise.resolve('disposed')
            const current = life.enter()
            const run = transitioned
                ? machine.transitionTo('enter')
                : machine.transitionTo('enter', {
                      from: motion.initial ?? motion.present,
                  })
            return run.then((result) => {
                // a machine the watchdog disposed ran no enter (§9.6)
                if (current())
                    life.phase = result === 'disposed' ? 'exited' : 'present'
                return result
            })
        },

        exit(): Promise<PresenceExitResult> {
            if (life.disposed) return Promise.resolve('disposed')
            return (
                life.pending ??
                life.exit(() => ({
                    finished: machine.transitionTo('exit'),
                    duration: machine.timeline().duration,
                    stop: () => machine.dispose(),
                }))
            )
        },

        get disposed() {
            return life.disposed
        },

        dispose(): void {
            if (life.disposed) return
            life.dispose()
            offTransition()
            unbind?.()
            machine.dispose()
        },
    }
}
