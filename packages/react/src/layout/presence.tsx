import {
    type Animatable,
    type AnimationClockInterface,
    type Clock,
    defaultClock,
    type GroupableRecord,
} from '@freestylejs/ani-core'
import {
    createStyleSheet,
    devKey,
    devWarn,
    noteOwnedWrite,
} from '@freestylejs/ani-core/adapter'
import {
    createPresence,
    type PresenceEntry,
    type PresenceHandle,
    type PresenceKey,
    type PresenceMotion,
    type PresenceOptions,
} from '@freestylejs/ani-layout'
import {
    ExitWatchdog,
    reconcilePresence,
    resolveMaxExit,
    settlePresence,
} from '@freestylejs/ani-layout/adapter'
import {
    type CSSProperties,
    Fragment,
    isValidElement,
    type ReactElement,
    type ReactNode,
    type RefCallback,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react'
import { useIsoLayoutEffect } from '../ani/owned'
import {
    existingScopes,
    hasDOM,
    LayoutContext,
    PresenceContext,
    type PresenceContextValue,
} from './context'
import { DEV } from './env'
import { type PopReaders, popBox } from './presence/pop_geometry'

const POP_READERS: PopReaders<HTMLElement> = {
    parent: (node) => node.parentElement,
    style: (node) => getComputedStyle(node),
    rect: (node) => node.getBoundingClientRect(),
    scrollLeft: (node) => node.scrollLeft,
    scrollTop: (node) => node.scrollTop,
    view: (node) => node.ownerDocument.defaultView,
}

export interface AnimatePresenceProps {
    children?: ReactNode
    /** Default false: first-render children do not enter. */
    initial?: boolean
    mode?: 'sync' | 'popLayout' | 'wait'
    onExitComplete?: (key: string) => void
    /**
     * Value exposed to presence children via `usePresence().custom`.
     * This is data, not an exit-variant resolver.
     */
    custom?: unknown
}

function keyOf(child: ReactElement, index: number): string {
    return child.key === null ? String(index) : String(child.key)
}

function childrenEntries(
    children: ReactNode
): Array<readonly [PresenceKey, ReactNode]> {
    const result: Array<readonly [PresenceKey, ReactNode]> = []
    const visit = (node: ReactNode): void => {
        if (Array.isArray(node)) {
            for (const child of node) visit(child)
            return
        }
        if (!isValidElement(node)) return
        if (node.type === Fragment) {
            visit(
                (node as ReactElement<{ children?: ReactNode }>).props.children
            )
            return
        }
        result.push([keyOf(node, result.length), node])
    }
    visit(children)
    return result
}

/**
 * DOM-less presence boundary. It retains the last child for each key while it
 * exits; it never clones a child or creates a wrapper element.
 */
export function AnimatePresence(props: AnimatePresenceProps): ReactNode {
    const layout = useContext(LayoutContext)
    /** The documents its children's elements registered from. */
    const documents = useRef(new Set<Document>())
    // render: the before-boxes of the scopes its children live in (§4.1),
    // also in a render that only settles an exit and renders no participant
    const touched = existingScopes(layout, documents.current)
    for (const scope of touched) scope.touch()
    const touchedRef = useRef(touched)
    touchedRef.current = touched
    useIsoLayoutEffect(() => {
        for (const scope of touchedRef.current) scope.commit()
    })
    const [entries, setEntries] = useState<readonly PresenceEntry<ReactNode>[]>(
        []
    )
    const entriesRef = useRef(entries)
    const childMap = useRef(new Map<PresenceKey, ReactNode>())
    const registrants = useRef(new Map<PresenceKey, Set<number>>())
    const completed = useRef(
        new Map<PresenceKey, { token: number; ids: Set<number> }>()
    )
    const nextRegistrant = useRef(0)
    const willEnter = useRef(new Map<PresenceKey, boolean>())
    const initialRender = useRef(true)
    const committedKeys = useRef(new Set<PresenceKey>())
    const onExitComplete = useRef(props.onExitComplete)
    onExitComplete.current = props.onExitComplete

    const rawPairs = childrenEntries(props.children)
    const willExit =
        props.mode === 'wait' &&
        entries.some(
            (entry) =>
                entry.present && !rawPairs.some(([key]) => key === entry.key)
        )
    const pairs = willExit
        ? rawPairs.filter(([key]) => entries.some((entry) => entry.key === key))
        : rawPairs
    for (const [key, child] of pairs) childMap.current.set(key, child)
    const previousPresent = new Map(
        entries.map((entry) => [entry.key, entry.present] as const)
    )
    const nextEntries = reconcilePresence(entries, pairs)
    for (const [key] of pairs) {
        if (!willEnter.current.has(key)) {
            willEnter.current.set(
                key,
                !initialRender.current || props.initial === true
            )
        } else if (previousPresent.get(key) === false) {
            willEnter.current.set(key, true)
            completed.current.delete(key)
        }
    }
    if (nextEntries !== entries) setEntries(nextEntries)
    entriesRef.current = nextEntries
    const waiting =
        props.mode === 'wait' && nextEntries.some((entry) => !entry.present)
    const visibleEntries = waiting
        ? nextEntries.filter((entry) => committedKeys.current.has(entry.key))
        : nextEntries

    useEffect(() => {
        initialRender.current = false
    }, [])

    useEffect(() => {
        if (!waiting) {
            committedKeys.current = new Set(
                nextEntries
                    .filter((entry) => entry.present)
                    .map((entry) => entry.key)
            )
        }
    }, [nextEntries, waiting])

    const settle = useMemo(
        () => (key: PresenceKey, token: number) => {
            const next = settlePresence(entriesRef.current, key, token)
            if (next === entriesRef.current) return
            entriesRef.current = next
            childMap.current.delete(key)
            willEnter.current.delete(key)
            completed.current.delete(key)
            setEntries(next)
            onExitComplete.current?.(String(key))
        },
        []
    )

    const maybeSettle = useMemo(
        () => (key: PresenceKey) => {
            const entry = entriesRef.current.find(
                (candidate) => candidate.key === key
            )
            if (!entry || entry.present) return
            const ids = registrants.current.get(key)
            const done = completed.current.get(key)
            if (!ids || ids.size === 0) {
                settle(key, entry.token)
                return
            }
            if (
                done?.token === entry.token &&
                [...ids].every((id) => done.ids.has(id))
            ) {
                settle(key, entry.token)
            }
        },
        [settle]
    )

    const register = useMemo(
        () => (key: PresenceKey, document?: Document) => {
            if (document) documents.current.add(document)
            const id = ++nextRegistrant.current
            let ids = registrants.current.get(key)
            if (!ids) {
                ids = new Set()
                registrants.current.set(key, ids)
            }
            ids.add(id)
            return id
        },
        []
    )
    const unregister = useMemo(
        () => (key: PresenceKey, id: number) => {
            const ids = registrants.current.get(key)
            ids?.delete(id)
            if (ids?.size === 0) registrants.current.delete(key)
            const done = completed.current.get(key)
            done?.ids.delete(id)
            maybeSettle(key)
        },
        [maybeSettle]
    )
    const reportExit = useMemo(
        () => (key: PresenceKey, id: number, token: number) => {
            const entry = entriesRef.current.find(
                (candidate) => candidate.key === key
            )
            if (!entry || entry.present || entry.token !== token) return
            let done = completed.current.get(key)
            if (!done || done.token !== token) {
                done = { token, ids: new Set() }
                completed.current.set(key, done)
            }
            done.ids.add(id)
            maybeSettle(key)
        },
        [maybeSettle]
    )

    useIsoLayoutEffect(() => {
        for (const entry of nextEntries) {
            if (
                !entry.present &&
                (registrants.current.get(entry.key)?.size ?? 0) === 0
            ) {
                if (DEV && committedKeys.current.has(entry.key)) {
                    // once per (AnimatePresence, departing key)
                    devWarn(
                        'ANI_DEV_PRESENCE_NO_REGISTRANT',
                        DEV
                            ? `AnimatePresence has no usePresence registrant for "${String(entry.key)}"; releasing it now.`
                            : '',
                        devKey(
                            registrants,
                            `ANI_DEV_PRESENCE_NO_REGISTRANT:${String(entry.key)}`
                        )
                    )
                }
                settle(entry.key, entry.token)
            }
        }
    }, [nextEntries, settle])

    return (
        <>
            {visibleEntries.map((entry) => {
                const value: PresenceContextValue = {
                    key: String(entry.key),
                    token: entry.token,
                    present: entry.present,
                    willEnter: willEnter.current.get(entry.key) ?? true,
                    popLayout: props.mode === 'popLayout',
                    custom: props.custom,
                    register: (document) => register(entry.key, document),
                    unregister: (id) => unregister(entry.key, id),
                    settle: () => settle(entry.key, entry.token),
                    reportExit: (id) => reportExit(entry.key, id, entry.token),
                }
                return (
                    <PresenceContext.Provider
                        key={String(entry.key)}
                        value={value}
                    >
                        {entry.item}
                    </PresenceContext.Provider>
                )
            })}
        </>
    )
}

export interface UsePresenceResult<E extends HTMLElement> {
    ref: RefCallback<E>
    style: CSSProperties | undefined
    isPresent: boolean
    /** Custom value passed through AnimatePresence. */
    custom: unknown
}

/** `usePresenceControl`'s watchdog limit (s) without `maxExit` (§9.6). */
const CONTROL_MAX_EXIT = 10

/**
 * The presence clock by the one-clock rule (layout ARCHITECTURE §9.6): an
 * explicit `clock` wins, else the enclosing `LayoutGroup`'s, else
 * `defaultClock`. The exit and its watchdog run on it.
 */
function presenceClock(
    explicit: AnimationClockInterface | undefined,
    group: AnimationClockInterface | undefined
): AnimationClockInterface {
    return explicit ?? group ?? defaultClock
}

/**
 * New presence phases join the clock selected by their commit. A departing
 * timeline or watchdog still unsubscribes from the clock it joined.
 */
class PresencePhaseClock implements AnimationClockInterface {
    private readonly subscriptions = new Map<Animatable, Clock>()

    constructor(public current: Clock) {}

    get reducedMotion(): boolean {
        return this.current.reducedMotion
    }

    now(): number {
        return this.current.now()
    }

    startDelta(origin: number): number {
        return this.current.startDelta(origin)
    }

    subscribe(animatable: Animatable): void {
        const clock = this.subscriptions.get(animatable) ?? this.current
        clock.subscribe(animatable)
        this.subscriptions.set(animatable, clock)
    }

    unsubscribe(animatable: Animatable): void {
        this.subscriptions.get(animatable)?.unsubscribe(animatable)
        this.subscriptions.delete(animatable)
    }
}

/**
 * Creates a per-element presence handle bound to the surrounding
 * AnimatePresence. The returned style is undefined at rest; it carries
 * `motion.initial` for the first enter and popLayout positioning during exit.
 */
export function usePresence<
    G extends GroupableRecord,
    E extends HTMLElement = HTMLElement,
>(motion: PresenceMotion<G>, options?: PresenceOptions): UsePresenceResult<E> {
    resolveMaxExit(options?.maxExit, 'usePresence')
    const context = useContext(PresenceContext)
    const contextRef = useRef(context)
    contextRef.current = context
    const groupClock = useContext(LayoutContext)?.presenceClock
    const groupClockRef = useRef(groupClock)
    groupClockRef.current = groupClock
    const motionRef = useRef(motion)
    motionRef.current = motion
    const optionsRef = useRef(options)
    optionsRef.current = options
    const elementRef = useRef<E | null>(null)
    const binding = useRef<{
        element: E
        phaseClock: PresencePhaseClock | null
        handle: PresenceHandle
    } | null>(null)
    const registration = useRef<number | null>(null)
    /** The phase started on `handle` (`token:present:willEnter`). */
    const started = useRef<string | null>(null)
    /** A detach waiting for the end of the task. */
    const detaching = useRef(false)

    const release = useMemo(
        () => () => {
            binding.current?.handle.dispose()
            binding.current = null
            started.current = null
            const current = contextRef.current
            if (registration.current !== null) {
                current?.unregister(registration.current)
                registration.current = null
            }
        },
        []
    )

    // StrictMode replays the refs and effects of mounted and moved fibers
    // (K17): a detach waits until the end of the task, and a re-attach of the
    // same element in that task keeps the handle, its running enter or exit,
    // its registration and its holds.
    const detach = useMemo(
        () => () => {
            if (!binding.current || detaching.current) return
            detaching.current = true
            queueMicrotask(() => {
                if (!detaching.current) return
                detaching.current = false
                release()
            })
        },
        [release]
    )

    const attach = useMemo(
        () => (element: E) => {
            const current = contextRef.current
            if (!current) return
            detaching.current = false
            if (binding.current?.element === element) return
            release()
            const options = optionsRef.current
            const phaseClock =
                options?.clock === undefined
                    ? new PresencePhaseClock(
                          groupClockRef.current ?? defaultClock
                      )
                    : null
            const clock = phaseClock ?? options?.clock ?? defaultClock
            binding.current = {
                element,
                phaseClock,
                handle: createPresence(element, motionRef.current, {
                    ...options,
                    clock,
                }),
            }
            registration.current = current.register(element.ownerDocument)
        },
        [release]
    )

    const ref = useMemo<RefCallback<E>>(
        () => (element) => {
            if (!element) {
                elementRef.current = null
                detach()
                return
            }
            elementRef.current = element
            attach(element)
        },
        [attach, detach]
    )

    useIsoLayoutEffect(() => {
        if (!contextRef.current) return
        if (elementRef.current) attach(elementRef.current)
        return detach
    }, [attach, detach])

    const [applyInitial, setApplyInitial] = useState(true)
    useIsoLayoutEffect(() => {
        const current = contextRef.current
        const bound = binding.current
        if (!current || !bound) return
        const phase = `${current.token}:${current.present}:${current.willEnter}`
        // The same phase keeps its clock, including during a group change.
        if (started.current === phase) return
        started.current = phase
        // Keep the handle so an interruption carries its drawn value and
        // velocity across the clock change into the next phase.
        if (bound.phaseClock)
            bound.phaseClock.current = groupClockRef.current ?? defaultClock
        const active = bound.handle
        // a settled run of a replaced handle or of an earlier phase is stale
        const live = () =>
            binding.current?.handle === active && started.current === phase
        if (!current.present) {
            void active.exit().then((result) => {
                if (!live()) return
                if (result === 'exited' || result === 'timeout') {
                    const id = registration.current
                    if (id !== null) current.reportExit(id, current.token)
                }
            })
        } else if (current.willEnter) {
            // the initial style stays a prop until the enter is done: React
            // would otherwise clear the values the enter is writing
            void active.enter().then(() => {
                if (live() && contextRef.current?.present) {
                    setApplyInitial(false)
                }
            })
        }
    }, [context?.present, context?.willEnter, context?.token])

    // the same resolver the enter writes with, so the first painted frame
    // (and SSR markup) carries the declarations the enter animates from
    const resolver = options?.resolver
    const initialStyle = useMemo(
        () =>
            context?.willEnter && motion.initial
                ? (createStyleSheet(
                      motion.initial as Record<string, number>,
                      resolver
                  ) as CSSProperties)
                : undefined,
        [context?.willEnter, motion.initial, resolver]
    )
    // measured in the render that exits, before React mutates the DOM
    const popping = context !== null && !context.present && context.popLayout
    const popStyle = useMemo<CSSProperties | undefined>(() => {
        const element = elementRef.current
        if (!popping || !element || !hasDOM()) return undefined
        return {
            position: 'absolute',
            ...popBox(element, POP_READERS),
            margin: 0,
            boxSizing: 'border-box',
            pointerEvents: 'none',
        }
    }, [popping, context?.token])

    const style = popStyle ?? (applyInitial ? initialStyle : undefined)
    // The returned style is presence's own output, written through React's
    // `style` prop: in development its changed keys are noted in Ani's write
    // ledger right after the commit (layout's owned-write check, §7.6).
    const renderedStyle = useRef<CSSProperties | undefined>(undefined)
    useIsoLayoutEffect(() => {
        const previous = renderedStyle.current
        renderedStyle.current = style
        if (!DEV || previous === style) return
        const element = elementRef.current
        if (!element) return
        for (const key of new Set([
            ...Object.keys(previous ?? {}),
            ...Object.keys(style ?? {}),
        ])) {
            noteOwnedWrite(element, key)
        }
    })

    return {
        ref,
        style,
        isPresent: context?.present ?? true,
        custom: context?.custom,
    }
}

/**
 * A presence registrant without a presence handle (a custom exit). Its
 * watchdog (`maxExit` seconds, default 10) runs on the clock of the one-clock
 * rule and, at expiry, reports the exit exactly as `safeToRemove()` does.
 */
export function usePresenceControl(options?: { maxExit?: number }): {
    isPresent: boolean
    safeToRemove: () => void
} {
    const maxExit =
        resolveMaxExit(options?.maxExit, 'usePresenceControl') ??
        CONTROL_MAX_EXIT
    const context = useContext(PresenceContext)
    const contextRef = useRef(context)
    contextRef.current = context
    const groupClock = useContext(LayoutContext)?.presenceClock
    const groupClockRef = useRef(groupClock)
    groupClockRef.current = groupClock
    const exit = useRef<{ token: number; watchdog: ExitWatchdog } | null>(null)

    const registration = useRef<number | null>(null)
    useIsoLayoutEffect(() => {
        const current = contextRef.current
        if (!current) return
        const id = current.register()
        registration.current = id
        return () => {
            current.unregister(id)
            registration.current = null
        }
    }, [])

    useIsoLayoutEffect(() => {
        const current = contextRef.current
        if (!current || current.present) {
            exit.current = null
            return
        }
        const token = current.token
        const watchdog =
            exit.current?.token === token
                ? exit.current.watchdog
                : new ExitWatchdog(
                      presenceClock(undefined, groupClockRef.current)
                  )
        exit.current = { token, watchdog }
        watchdog.arm(maxExit, () => {
            const active = contextRef.current
            const id = registration.current
            if (active && id !== null && active.token === token) {
                active.reportExit(id, token)
            }
        })
        return () => watchdog.disarm()
    }, [context?.present, context?.token, maxExit])

    const token = context?.token
    return {
        isPresent: context?.present ?? true,
        safeToRemove: () => {
            const current = contextRef.current
            const id = registration.current
            if (!current || id === null || current.token !== token) return
            exit.current?.watchdog.disarm()
            current.reportExit(id, token)
        },
    }
}
