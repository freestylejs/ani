import { enteringStyle, layoutMotioned } from '@freestylejs/ani-layout/adapter'
import {
    createPresence,
    type LayoutOptions,
    type PresenceMotion,
    type PresenceOptions,
} from '@freestylejs/ani-layout/next'
import {
    type CSSProperties,
    createElement,
    type ReactNode,
    type RefCallback,
} from 'react'
import {
    LayoutGroup as Group,
    type LayoutGroupProps as GroupProps,
    type UseLayoutOptions as Options,
    type UsePresenceResult,
    useLayout as useLayoutOf,
} from '../../layout'
import {
    type ReactPresenceEngine,
    usePresenceOf,
} from '../../layout/presence/use_presence'

type Moving = Pick<LayoutOptions, 'transition' | 'delay'>

export interface LayoutGroupProps extends Omit<GroupProps, 'motion'>, Moving {}

/**
 * Elements inside move to where layout puts them. `transition` and `delay`
 * are what they all go by, where one does not say.
 */
export function LayoutGroup(props: LayoutGroupProps): ReactNode {
    return createElement(Group, layoutMotioned(props))
}

export interface UseLayoutOptions<E extends HTMLElement>
    extends Omit<Options<E>, 'motion'>,
        Moving {}

/** The element moves to where layout puts it, from where it was: `<li ref={useLayout()} />`. */
export function useLayout<E extends HTMLElement = HTMLElement>(
    options: UseLayoutOptions<E> = {}
): RefCallback<E> {
    return useLayoutOf<E>(layoutMotioned(options))
}

const ENGINE: ReactPresenceEngine<PresenceMotion, PresenceOptions> = {
    create: createPresence,
    entering: (motion, options) =>
        enteringStyle(motion, options) as CSSProperties,
    // it enters once by the motion it has then
    enteringOf: () => [null, null],
}

/**
 * How an element inside `AnimatePresence` enters and leaves.
 *
 * ```tsx
 * const toast = usePresence({ enter: { opacity: 1 }, exit: { opacity: 0 } })
 * return <div ref={toast.ref} style={toast.style} />
 * ```
 *
 * It comes in from where `exit` ends unless `initial` says. Once it is in, its
 * styles are the page's own again, so `enter` ends as the page has it. Both are
 * read when the element mounts.
 */
export function usePresence<G = any, E extends HTMLElement = HTMLElement>(
    motion: PresenceMotion<G>,
    options?: PresenceOptions<G>
): UsePresenceResult<E> {
    return usePresenceOf(ENGINE, motion as PresenceMotion, options)
}
