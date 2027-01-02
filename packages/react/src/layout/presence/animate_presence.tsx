import { existingScopes, PresenceList } from '@freestylejs/ani-binding'
import type { PresenceEntry } from '@freestylejs/ani-layout'
import { type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { useIsoInsertionEffect, useIsoLayoutEffect } from '../../owned'
import { LayoutContext, PresenceContext } from '../context'
import { childrenEntries, keyGiven } from './children'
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
 * Tells the list what the page is about to show. A component of its own, and
 * the first child: its effect comes before those of the children, which report
 * to the list, and only a commit runs it. An `AnimatePresence`'s own would
 * come after theirs.
 */
function Shown({
    list,
    entries,
}: {
    list: PresenceList<ReactNode>
    entries: readonly PresenceEntry<ReactNode>[]
}): null {
    useIsoInsertionEffect(() => {
        list.entries = entries
    }, [list, entries])
    return null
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
    useIsoInsertionEffect(() => {
        onExitComplete.current = props.onExitComplete
    })
    const [list] = useState(
        () =>
            new PresenceList<ReactNode>(setEntries, (key, shown) => {
                if (shown) onExitComplete.current?.(keyGiven(key))
            })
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
        enters,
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
            <Shown list={list} entries={nextEntries} />
            {visible.map((entry) => (
                <PresenceContext.Provider
                    key={String(entry.key)}
                    value={values.take(
                        entry,
                        enters.get(entry.key) ?? true,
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
