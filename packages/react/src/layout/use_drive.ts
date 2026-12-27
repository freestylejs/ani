import { layoutDrive } from '@freestylejs/ani-binding'
import type { LayoutDrive } from '@freestylejs/ani-layout'

const DRIVE = /*@__PURE__*/ layoutDrive('ani-react')

/**
 * The layout side of a gesture (§5.10): a dispatcher that routes `take(el)`
 * to the live scope that currently owns the registered element — the explicit
 * `LayoutGroup` when it owns the element, otherwise the implicit root of its
 * document. It never owns DOM or a scope itself.
 *
 * The gesture (`@freestylejs/ani-gesture`) owns pointer capture, `pointerId`,
 * velocity estimation and cancel reasons, and offers a keyboard hook; the
 * component owns `touch-action`, key bindings and announcements, and hands
 * layout only view-space offsets and the release velocity (`take`, `move`,
 * `release`, `cancel()`).
 */
export function useLayoutDrive(): LayoutDrive {
    return DRIVE
}
