import { createContext } from 'react'
import type { SwipeRowEngine } from './swipe_engine'

/**
 * The rows of one list: as in a UIKit table, one row at a time shows its
 * actions. A touch on another row, or the list scrolling, closes it.
 */
export class SwipeGroup {
    private current: SwipeRowEngine | null = null

    /** `row` takes the touch or opens: any other open row closes. */
    claim(row: SwipeRowEngine) {
        if (this.current && this.current !== row) this.current.close()
        this.current = row
    }

    /** Closes the open row (the list scrolled). */
    closeAll() {
        this.current?.close()
        this.current = null
    }

    /** `row` left the list. */
    leave(row: SwipeRowEngine) {
        if (this.current === row) this.current = null
    }
}

export const SwipeGroupContext = createContext<SwipeGroup | null>(null)
