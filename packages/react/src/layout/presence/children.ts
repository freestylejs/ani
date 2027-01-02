import type { PresenceKey } from '@freestylejs/ani-layout'
import {
    Fragment,
    isValidElement,
    type ReactElement,
    type ReactNode,
} from 'react'

/** What stands between the key a child was given and where in the children it is. */
const AT = '\0'

/**
 * The children there are, each by a key of its own. A key is one of its list,
 * as in React: two lists may each have a `1`, so one in a list inside says
 * which. A child without one goes by its place, where what is not rendered
 * (`{a && <First />}`) counts too: the ones after it stay who they are.
 */
export function childrenEntries(
    children: ReactNode
): Array<readonly [PresenceKey, ReactNode]> {
    const result: Array<readonly [PresenceKey, ReactNode]> = []
    const visit = (node: ReactNode, path: string, at: number): void => {
        if (isValidElement(node)) {
            const key = node.key === null ? `${at}${AT}` : String(node.key)
            if (node.type !== Fragment) {
                result.push([path === '' ? key : key + AT + path, node])
                return
            }
            const { children } = (
                node as ReactElement<{ children?: ReactNode }>
            ).props
            visitAll(children, `${path}${AT}${key}`)
        } else if (typeof node === 'object' && node !== null)
            visitAll(node, `${path}${AT}${at}`)
    }
    const visitAll = (node: ReactNode, path: string): void => {
        if (
            typeof node === 'object' &&
            node !== null &&
            Symbol.iterator in node
        ) {
            let at = 0
            for (const child of node) visit(child, path, at++)
        } else if (isValidElement(node)) visit(node, path, 0)
    }
    visitAll(children, '')
    return result
}

/** The key a child was given: what stands for it, without where it is. */
export const keyGiven = (key: PresenceKey): string =>
    String(key).split(AT, 1)[0]!
