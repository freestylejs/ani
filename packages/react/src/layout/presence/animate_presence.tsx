import { devKey, devWarn } from '@freestylejs/ani-core/adapter'
import type { PresenceEntry, PresenceKey } from '@freestylejs/ani-layout'
import { reconcilePresence } from '@freestylejs/ani-layout/adapter'
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { useIsoLayoutEffect } from '../../ani/owned'
import {
    existingScopes,
    LayoutContext,
    PresenceContext,
    type PresenceContextValue,
} from '../context'
import { DEV } from '../env'
import { childrenEntries, retainForWait } from './children'
import { ExitRegistry } from './exit_registry'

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
    const willEnter = useRef(new Map<PresenceKey, boolean>())
    const initialRender = useRef(true)
    const committedKeys = useRef(new Set<PresenceKey>())
    const onExitComplete = useRef(props.onExitComplete)
    onExitComplete.current = props.onExitComplete

    const [registry] = useState(
        () =>
            new ExitRegistry<ReactNode>({
                entries: () => entriesRef.current,
                commit: (next) => {
                    entriesRef.current = next
                    setEntries(next)
                },
                forget: (key) => {
                    childMap.current.delete(key)
                    willEnter.current.delete(key)
                },
                onExitComplete: (key) => onExitComplete.current?.(String(key)),
            })
    )

    const rawPairs = childrenEntries(props.children)
    const pairs = retainForWait(entries, rawPairs, props.mode)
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
            registry.reenter(key)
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

    useIsoLayoutEffect(() => {
        for (const entry of nextEntries) {
            if (!entry.present && registry.registrantCount(entry.key) === 0) {
                if (DEV && committedKeys.current.has(entry.key)) {
                    // once per (AnimatePresence, departing key)
                    devWarn(
                        'ANI_DEV_PRESENCE_NO_REGISTRANT',
                        DEV
                            ? `AnimatePresence has no usePresence registrant for "${String(entry.key)}"; releasing it now.`
                            : '',
                        devKey(
                            registry,
                            `ANI_DEV_PRESENCE_NO_REGISTRANT:${String(entry.key)}`
                        )
                    )
                }
                registry.settle(entry.key, entry.token)
            }
        }
    }, [nextEntries, registry])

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
                    register: (document) => {
                        if (document) documents.current.add(document)
                        return registry.register(entry.key)
                    },
                    unregister: (id) => registry.unregister(entry.key, id),
                    settle: () => registry.settle(entry.key, entry.token),
                    reportExit: (id) =>
                        registry.reportExit(entry.key, id, entry.token),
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
