import type { PresenceEntry, PresenceKey } from '@freestylejs/ani-layout'
import {
    Fragment,
    isValidElement,
    type ReactElement,
    type ReactNode,
} from 'react'

function keyOf(child: ReactElement, index: number): string {
    return child.key === null ? String(index) : String(child.key)
}

export function childrenEntries(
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

export function retainForWait(
    entries: readonly PresenceEntry<ReactNode>[],
    rawPairs: Array<readonly [PresenceKey, ReactNode]>,
    mode: 'sync' | 'popLayout' | 'wait' | undefined
): Array<readonly [PresenceKey, ReactNode]> {
    const willExit =
        mode === 'wait' &&
        entries.some(
            (entry) =>
                entry.present && !rawPairs.some(([key]) => key === entry.key)
        )
    return willExit
        ? rawPairs.filter(([key]) => entries.some((entry) => entry.key === key))
        : rawPairs
}
