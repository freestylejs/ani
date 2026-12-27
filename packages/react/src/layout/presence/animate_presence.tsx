import { existingScopes, PresenceList } from '@freestylejs/ani-binding'
import type { PresenceEntry } from '@freestylejs/ani-layout'
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { useIsoLayoutEffect } from '../../ani/owned'
import { LayoutContext, PresenceContext } from '../context'
import { childrenEntries } from './children'
import { PresenceValues } from './presence_values'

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
    const [entries, setEntries] = useState<readonly PresenceEntry<ReactNode>[]>(
        []
    )
    const onExitComplete = useRef(props.onExitComplete)
    onExitComplete.current = props.onExitComplete
    const [list] = useState(
        () =>
            new PresenceList<ReactNode>(setEntries, (key) =>
                onExitComplete.current?.(String(key))
            )
    )
    const [values] = useState(() => new PresenceValues(list))
    // render: the before-boxes of the scopes its children live in (§4.1),
    // also in a render that only settles an exit and renders no participant
    const touched = existingScopes(layout, list.documents)
    for (const scope of touched) scope.touch()
    const touchedRef = useRef(touched)
    touchedRef.current = touched
    useIsoLayoutEffect(() => {
        for (const scope of touchedRef.current) scope.commit()
    })

    const {
        entries: nextEntries,
        visible,
        waiting,
    } = list.render(
        entries,
        childrenEntries(props.children),
        props.mode,
        props.initial
    )
    if (nextEntries !== entries) setEntries(nextEntries)

    useEffect(() => list.shown(), [list])

    useEffect(() => {
        if (!waiting) list.settled(nextEntries)
    }, [nextEntries, waiting, list])

    useIsoLayoutEffect(() => {
        list.commit(nextEntries)
    }, [nextEntries, list])

    values.begin()
    const popLayout = props.mode === 'popLayout'
    return (
        <>
            {visible.map((entry) => (
                <PresenceContext.Provider
                    key={String(entry.key)}
                    value={values.take(
                        entry,
                        list.enters(entry.key),
                        popLayout,
                        props.custom
                    )}
                >
                    {entry.item}
                </PresenceContext.Provider>
            ))}
        </>
    )
}
