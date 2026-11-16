/**
 * A detented sheet as the sheet consumer of {@link SheetListBinding}
 * (ARCHITECTURE.md G-7.2, D-G50): the finger drives a `ScrollModel` whose
 * bounds are the outer detents (a rubber band past them), and the caller's
 * hold (a layout drive in the Maps bed) draws it and lands it.
 *
 * - **Press.** The sheet is held where it is drawn (a sheet still landing is
 *   caught there): one layout read per press, and the model is `set` to it.
 * - **Lift.** The sheet never rests between detents. A drag lands on
 *   `snapTarget(offset, v, detents)`, with `v` the finger's velocity when the
 *   sheet took the last part of the drag and 0 when the list did (it was
 *   stopped). A press that ended without a drag gives it back to where it
 *   was heading.
 */
import { DECELERATION_NORMAL, snapTarget } from '@freestylejs/ani-gesture'
import type { BoundAxis, ModelFactory } from './axes'
import type { Lift, ScrollAxis } from './handoff'

/** The sheet held for one press by its drawing engine. */
export interface SheetHold {
    /** Draws the sheet `offset` px below its top detent. */
    move(offset: number): void
    /**
     * Lands the sheet on `detents[index]` with `velocity` (px/s, positive
     * down) and returns the offset it lands on (the caller may refuse a
     * detent, such as a dismissal without the speed for it).
     */
    land(index: number, velocity: number, from: number): number
    /** The press ended without a drag: it continues where it was heading. */
    cancel(): void
}

/** A press on the sheet, measured once. */
export interface SheetPress {
    readonly hold: SheetHold
    /** Where the sheet is drawn now, px below its top detent. */
    readonly offset: number
    /** The detents' offsets below the top detent, ascending (the first is 0). */
    readonly detents: readonly number[]
}

export interface DetentSheetAxisOptions {
    /** The rubber band's extent (the stage's height). */
    readonly size: number
    readonly createModel: ModelFactory
    /** Holds the sheet for a press; `null` when it cannot be held. */
    readonly press: () => SheetPress | null
}

export class DetentSheetAxis implements BoundAxis {
    readonly sign = 1
    readonly model: ScrollAxis
    private held: SheetHold | null = null
    private detents: readonly number[] = [0]
    /** The offset last drawn through the hold. */
    private drawn = 0
    private dragged = false

    constructor(private readonly options: DetentSheetAxisOptions) {
        this.model = options.createModel(
            { min: 0, max: 0, size: options.size },
            'sheet'
        )
    }

    press(now: number): void {
        this.held?.cancel()
        this.held = null
        this.dragged = false
        const press = this.options.press()
        if (!press) {
            // not held: the sheet takes nothing, the list still scrolls
            const offset = this.model.offset
            this.model.setBounds(offset, offset, now)
            this.model.set(offset)
            return
        }
        this.held = press.hold
        this.detents = press.detents
        this.drawn = press.offset
        this.model.setBounds(0, press.detents.at(-1) ?? 0, now)
        this.model.set(press.offset)
    }

    render(): void {
        const offset = this.model.offset
        if (!this.held || offset === this.drawn) return
        this.drawn = offset
        this.dragged = true
        this.held.move(offset)
    }

    lift(lift: Lift): void {
        const held = this.held
        this.held = null
        if (!held) return
        // a press that ended without a drag: back to where it was heading
        if (lift.kind === 'rest' && !this.dragged) {
            held.cancel()
            return
        }
        const velocity = lift.kind === 'fling' ? lift.velocity : 0
        const offset = this.model.offset
        const index = this.detents.indexOf(
            snapTarget(offset, velocity, this.detents, DECELERATION_NORMAL)
        )
        // the drive animates the landing: the model rests at the detent
        this.model.set(held.land(index, velocity, offset))
    }

    detach(): void {
        this.held?.cancel()
        this.held = null
    }
}
