import { layoutDrive } from '@freestylejs/ani-binding'
import type { LayoutDrive } from '@freestylejs/ani-layout'

const DRIVE = /*@__PURE__*/ layoutDrive('ani-solid')

/**
 * The layout side of a gesture (§5.10): `take(el)` goes to the scope that
 * owns the element, the explicit `LayoutGroup`'s when it does, otherwise the
 * implicit root of its document. It owns no DOM and no scope itself.
 */
export function useLayoutDrive(): LayoutDrive {
    return DRIVE
}
