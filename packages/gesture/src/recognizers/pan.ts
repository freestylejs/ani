/**
 * Pan (G-4.1): a continuous drag of one or more pointers. Translation is
 * measured from the press, so the slop decides when a Pan begins, never where
 * from (D-G18).
 */
import { assertAtLeast, assertCount } from '../errors'
import type { TouchActionNeed } from '../lease/touch_action'
import type { TrackedPointer } from '../tracker/pointer'
import type { GestureEvent, PointerKind } from '../types'
import { RecognizerCore } from './core'
import type { PanOptions, Slop } from './options'
import { Recognizer } from './recognizer'

type ResolvedSlop = Readonly<Record<PointerKind, number>>

/** Every pointer type's slop: the defaults are measured (touch), provisional (mouse) and no data (pen). */
function resolveSlop(slop: Slop | undefined): ResolvedSlop {
    if (typeof slop === 'number') {
        assertAtLeast(slop, 0, 'slop')
        return { touch: slop, mouse: slop, pen: slop }
    }
    const out = { touch: 4, mouse: 6, pen: 4 }
    for (const kind of ['touch', 'mouse', 'pen'] as const) {
        const value = slop?.[kind]
        if (value === undefined) continue
        assertAtLeast(value, 0, `slop.${kind}`)
        out[kind] = value
    }
    return out
}

class PanCore extends RecognizerCore<GestureEvent, PanOptions> {
    protected readonly continuous = true

    protected validate(options: PanOptions): PanOptions {
        const { axis = null, maxPointers = Number.POSITIVE_INFINITY } = options
        if (maxPointers !== Number.POSITIVE_INFINITY)
            assertCount(maxPointers, 'maxPointers')
        return {
            ...options,
            axis,
            maxPointers,
            slop: resolveSlop(options.slop),
        }
    }

    private slopOf(kind: PointerKind): number {
        return (this.options.slop as ResolvedSlop)[kind]
    }

    protected accepts(): boolean {
        return this.pointers.length < (this.options.maxPointers as number)
    }

    protected evaluate(): boolean {
        const slop = this.slopOf(this.kind)
        const x = this.lastX - this.press.x
        const y = this.lastY - this.press.y
        // a press that has not moved is no drag, whatever the slop
        if (x === 0 && y === 0) return false
        const axis = this.options.axis
        if (!axis) return Math.hypot(x, y) >= slop
        const along = Math.abs(axis === 'x' ? x : y)
        const cross = Math.abs(axis === 'x' ? y : x)
        if (along >= slop && along >= cross) return true
        if (cross >= slop) this.fail('axis')
        return false
    }

    protected lifted(pointer: TrackedPointer): void {
        if (this.pointers.length > 1) this.removePointer(pointer)
        else if (this.isLive()) this.end()
        else this.fail('lifted')
    }

    isDragging(): boolean {
        return true
    }

    protected need(): TouchActionNeed {
        const { axis } = this.options
        return axis === 'x' ? 'pan-y' : axis === 'y' ? 'pan-x' : 'none'
    }

    override slopFor(kind: PointerKind): { role: 'pan'; slop: number } {
        return { role: 'pan', slop: this.slopOf(kind) }
    }
}

/** A continuous drag (G-4.1). */
export class Pan extends Recognizer<GestureEvent, PanOptions> {
    constructor(options: PanOptions = {}) {
        super(new PanCore(options))
    }
}
