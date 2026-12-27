import { createAniError } from '@freestylejs/ani-core/adapter'
import type { LayoutDrive } from '@freestylejs/ani-layout'
import { DEV } from './env'
import { ownerOf } from './scopes'

/** Routes `take(el)` to the live scope that owns the registered element. */
export const layoutDrive = (adapter: string): LayoutDrive => ({
    take(element) {
        const scope = ownerOf(element)
        if (!scope) {
            throw createAniError(
                TypeError,
                'ANI_INVALID_OPTIONS',
                DEV
                    ? `[${adapter}/layout] take: no layout scope owns the element. Register it with useLayout first.`
                    : ''
            )
        }
        return scope.take(element)
    },
})
