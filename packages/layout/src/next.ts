/**
 * Layout and presence that take the definitions of Ani 3, beside the entry
 * they replace: `transition` and `delay` where that takes `motion`, and an
 * entrance and an exit written like any other motion.
 */
import type { Transition } from '@freestylejs/ani-core/next'
import { DEV } from './env'
import { invalidOptions } from './motion'
import { createLayoutGroup as createGroup } from './scope'
import { type Moving, motioned } from './transition'
import type {
    LayoutGroup as Group,
    LayoutGroupOptions as GroupOptions,
    LayoutOptions as Options,
    ViewTransitionOptions as ViewOptions,
    ViewTransitionMotion,
    ViewTransitionResult,
} from './types'
import {
    retimeViewTransition as retime,
    viewTransition as transitionView,
} from './view_transition'

export { supportsLinearEasing, supportsViewTransition } from './feature'
export {
    createPresence,
    type PresenceMotion,
    type PresenceOptions,
} from './presence_next'
export { layoutRuntime } from './runtime'
export type {
    LayoutAnchor,
    LayoutDiagnostic,
    LayoutDiagnosticAction,
    LayoutDiagnosticCode,
    LayoutDiagnosticMetrics,
    LayoutDrive,
    LayoutDriveHandle,
    LayoutDriveResult,
    LayoutDriveState,
    LayoutDriveVector,
    LayoutMode,
    LayoutReport,
    LayoutRuntime,
    LayoutStats,
    LayoutStatus,
    PresenceEntry,
    PresenceExitResult,
    PresenceHandle,
    PresenceKey,
    SnapReason,
    ViewTransitionResult,
} from './types'
export { shareElement } from './view_transition'

/** What an element says of its layout. */
export interface LayoutOptions extends Omit<Options, 'motion'>, Moving {}

/** What a group says for all its elements. */
export interface LayoutGroupOptions
    extends Omit<GroupOptions, 'motion'>,
        Moving {}

export interface LayoutGroup extends Omit<Group, 'add' | 'set'> {
    /** Registers a participant. Returns an idempotent remove that restores its owned styles. */
    add(element: HTMLElement, options?: LayoutOptions): () => void
    /** Replaces a participant's options. */
    set(element: HTMLElement, options: LayoutOptions): void
}

/** Elements that move to where layout puts them, from where they were. */
export function createLayoutGroup(
    options: LayoutGroupOptions = {}
): LayoutGroup {
    const group = createGroup(motioned(options))
    const { add, set } = group
    return Object.assign(group, {
        add: (element: HTMLElement, own: LayoutOptions = {}) =>
            add(element, motioned(own)),
        set: (element: HTMLElement, own: LayoutOptions) =>
            set(element, motioned(own)),
    })
}

export interface ViewTransitionOptions extends Omit<ViewOptions, 'motion'> {
    /** An `ani.curve(...)`, kept between 0.1 and 0.5 seconds. */
    readonly transition?: Transition | undefined
}

/** Changes the page inside a view transition of the browser, where it has them. `update` always runs once. */
export async function viewTransition(
    update: () => void | Promise<void>,
    options: ViewTransitionOptions = {}
): Promise<ViewTransitionResult> {
    const { motion, ...rest } = motioned(options)
    return transitionView(update, {
        ...rest,
        ...(motion !== undefined && { motion: curveOnly(motion) }),
    })
}

/** Gives the running view transition another curve. Returns how many of its animations took it. */
export function retimeViewTransition(
    transition: Transition,
    names?: readonly string[]
): number {
    return retime(curveOnly(motioned({ transition }).motion!), names)
}

function curveOnly(motion: { readonly type?: unknown }): ViewTransitionMotion {
    if (motion.type === 'spring')
        throw invalidOptions(
            'type',
            DEV
                ? 'a view transition moves by ani.curve(...): the browser plays it.'
                : ''
        )
    return motion as ViewTransitionMotion
}
