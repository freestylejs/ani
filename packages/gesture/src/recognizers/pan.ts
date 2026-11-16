/**
 * Pan (G-4.1): a continuous drag of one or more pointers. Translation is
 * measured from the press, so the slop decides when a Pan begins, never where
 * from (D-G18).
 */
import { assertAtLeast, invalidOptions } from '../errors'
import type { TouchActionNeed } from '../lease/touch_action'
import type { TrackedPointer } from '../tracker/pointer'
import type { GestureEvent, PointerKind } from '../types'
import { RecognizerCore } from './core'
import type { PanOptions } from './options'
import { Recognizer } from './recognizer'
import { PAN_SLOP, type ResolvedSlop, resolveSlop } from './slop'
import { validateCommon } from './validate'

class PanCore extends RecognizerCore<GestureEvent, PanOptions> {
    protected readonly continuous = true

    protected validate(options: PanOptions): PanOptions {
        validateCommon(options)
        const axis = options.axis ?? null
        if (axis !== null && axis !== 'x' && axis !== 'y')
            throw invalidOptions("axis must be 'x', 'y' or null.")
        const maxPointers = options.maxPointers ?? Number.POSITIVE_INFINITY
        if (maxPointers !== Number.POSITIVE_INFINITY) {
            assertAtLeast(maxPointers, 1, 'maxPointers')
            if (!Number.isInteger(maxPointers))
                throw invalidOptions('maxPointers must be an integer.')
        }
        return {
            ...options,
            axis,
            maxPointers,
            slop: resolveSlop(options.slop, PAN_SLOP),
        }
    }

    private get slops(): ResolvedSlop {
        return this.options.slop as ResolvedSlop
    }

    protected accepts(_pointer: TrackedPointer): boolean {
        return this.pointers.size < (this.options.maxPointers as number)
    }

    protected evaluate(_pointer: TrackedPointer): void {
        const slop = this.slops[this.kind]
        const { x, y } = this.translation()
        const axis = this.options.axis
        if (!axis) {
            if (Math.hypot(x, y) >= slop) this.meet()
            return
        }
        const along = Math.abs(axis === 'x' ? x : y)
        const cross = Math.abs(axis === 'x' ? y : x)
        if (along >= slop && along >= cross) this.meet()
        else if (cross >= slop) this.fail('axis')
    }

    protected lifted(pointer: TrackedPointer): void {
        if (this.pointers.size > 1) {
            this.removePointer(pointer)
            return
        }
        if (this.isLive()) this.end()
        else this.fail('lifted')
    }

    protected event(time: number): GestureEvent {
        return this.baseEvent(time)
    }

    isDragging(): boolean {
        return true
    }

    touchActionNeed(): TouchActionNeed | null {
        if (this.options.touchAction === false) return null
        if (this.options.axis === 'x') return 'pan-y'
        if (this.options.axis === 'y') return 'pan-x'
        return 'none'
    }

    slopFor(kind: PointerKind): { role: 'pan'; slop: number } {
        return { role: 'pan', slop: this.slops[kind] }
    }
}

/** A continuous drag (G-4.1). */
export class Pan extends Recognizer<GestureEvent, PanOptions> {
    constructor(options: PanOptions = {}) {
        super(new PanCore(options))
    }
}
