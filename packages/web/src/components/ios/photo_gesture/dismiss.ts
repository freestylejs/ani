/**
 * The drag that dismisses an unzoomed photo, as pure numbers (R2b).
 *
 * - **Travel.** The finger's travel since the Pan began (`translation −
 *   startTranslation` as increments), so the slop never steps the photo, and
 *   adding or lifting a finger moves nothing (G-2.5). Down shrinks and dims
 *   the photo; up resists (a rubber band continuous at 0); sideways is 1:1.
 * - **Grip.** The photo is held at one content point under an anchor: the
 *   press point plus the travel, or the pinch's focal while two fingers
 *   pinch. A pinch multiplies the dismiss scale by `scale / startScale`
 *   about its focal. Changing the grip re-derives the held point from the box
 *   drawn now, so the photo never jumps.
 */
import { finiteClamp, type Point, rubberBand } from '@freestylejs/ani-gesture'

/** The dismiss mapping's constants (px, px/s). */
export const DISMISS = Object.freeze({
    /** The scale lost at full progress. */
    shrink: 0.42,
    /** The downward travel of full progress, as a fraction of the stage's height. */
    reach: 0.55,
    /** The backdrop's opacity lost at full progress. */
    dim: 0.92,
    /** The rubber band's limit for an upward drag. */
    upLimit: 90,
    /** A flick down faster than this dismisses. */
    flick: 320,
    /** A drag down past this fraction of the stage's height dismisses... */
    distance: 0.16,
    /** ...unless it is lifted moving up faster than this. */
    against: -120,
})

export interface DismissBox {
    readonly left: number
    readonly top: number
    readonly width: number
    readonly height: number
}

/** One frame of the dismiss drag. */
export interface DismissFrame {
    /** The box centre's offset from where it was at the press (px). */
    readonly offset: Point
    /** The box's scale. */
    readonly scale: number
    /** 0 at the press, 1 at full downward travel. */
    readonly progress: number
}

export class DismissDrag {
    /** The raw travel (px), before the upward rubber band. */
    private travelX = 0
    private travelY = 0
    /** The pinch's factor on the scale; it stays after the pinch ends. */
    private pinch = 1
    private pinchFrom = 1
    private focal: Point | null = null
    /** The held content point, as a fraction of the box. */
    private holdX: number
    private holdY: number

    /**
     * @param box - The photo's box at the press (client px).
     * @param press - The press point (client px): the grip's origin.
     * @param stageHeight - The stage's height (px), read once per press.
     */
    constructor(
        private readonly box: DismissBox,
        private readonly press: Point,
        private readonly stageHeight: number
    ) {
        this.holdX = (press.x - box.left) / box.width
        this.holdY = (press.y - box.top) / box.height
    }

    /** The finger's increment while it holds the photo alone. */
    panBy(dx: number, dy: number): void {
        this.travelX += dx
        this.travelY += dy
    }

    /** Two fingers pinch: the content under `focal` is held from now on. */
    pinchStart(focal: Point): void {
        this.grip(focal, this.frame)
        this.focal = focal
        this.pinchFrom = this.pinch
    }

    /** `factor` is the pinch's `scale / startScale`. */
    pinchTo(focal: Point, factor: number): void {
        const last = this.focal
        if (!last) return
        this.travelX += focal.x - last.x
        this.travelY += focal.y - last.y
        this.focal = focal
        this.pinch = this.pinchFrom * factor
    }

    /** The pinch ended with a finger still down: the grip returns to the travel. */
    pinchEnd(): void {
        if (!this.focal) return
        const drawn = this.frame
        this.focal = null
        this.grip(this.anchor(), drawn)
    }

    get frame(): DismissFrame {
        const progress = finiteClamp(
            Math.max(0, this.travelY) / (this.stageHeight * DISMISS.reach),
            0,
            1
        )
        const scale = (1 - DISMISS.shrink * progress) * this.pinch
        const anchor = this.anchor()
        const { box } = this
        return {
            offset: {
                x:
                    anchor.x -
                    (this.holdX - 0.5) * box.width * scale -
                    (box.left + box.width / 2),
                y:
                    anchor.y -
                    (this.holdY - 0.5) * box.height * scale -
                    (box.top + box.height / 2),
            },
            scale,
            progress,
        }
    }

    /** Whether the lift dismisses: the bed's rule, and never with the photo pinched larger. */
    dismisses(velocity: Point): boolean {
        if (this.pinch > 1) return false
        return (
            velocity.y > DISMISS.flick ||
            (this.travelY > this.stageHeight * DISMISS.distance &&
                velocity.y > DISMISS.against)
        )
    }

    /** Where the held content point sits now (client px). */
    private anchor(): Point {
        if (this.focal) return this.focal
        const y =
            this.travelY >= 0
                ? this.travelY
                : rubberBand(this.travelY, DISMISS.upLimit)
        return { x: this.press.x + this.travelX, y: this.press.y + y }
    }

    /** Holds the content under `anchor` from now on, derived from the box `drawn`. */
    private grip(anchor: Point, drawn: DismissFrame): void {
        const { offset, scale } = drawn
        const { box } = this
        const centreX = box.left + box.width / 2 + offset.x
        const centreY = box.top + box.height / 2 + offset.y
        this.holdX = 0.5 + (anchor.x - centreX) / (box.width * scale)
        this.holdY = 0.5 + (anchor.y - centreY) / (box.height * scale)
    }
}
