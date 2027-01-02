import { ani, type Clock, defaultClock } from '@freestylejs/ani-core'
import { eased, engineOf, type SwiftSpring, swift } from '../motion'
import {
    type Box,
    fadesAt,
    type OpenLayout,
    openLayout,
    poseAt,
    type Size,
} from './folder_geometry'

/**
 * An iOS Home Screen folder. One number, the progress, draws the whole zoom:
 * the surface's transform and corner, the blur over the Home Screen, the
 * title, the labels and the folder's caption. So an open and a close are one
 * motion, and either one turns the other around with its velocity. A manual
 * clock replays it exactly. A command plays in the browser by itself (the
 * zoom, the fades and the blur on the compositor, apart from the corner), so
 * the zoom goes on while the main thread is busy; a clock that is not the
 * page's draws the same frame by frame. It reads no layout in a frame (the
 * owner measures the stage and the folder's cell on attach and on resize, and
 * the stage's viewport origin while the folder is a top-layer modal). Under
 * reduced motion the folder doesn't zoom: the open folder fades in where it
 * opens and fades out there.
 */

export interface FolderElements {
    /** The open folder's surface: its transform, corner and opacity. */
    readonly surface: HTMLElement
    /** The open folder's title above it. */
    readonly title: HTMLElement
    /** The apps' labels in the open folder. */
    readonly labels: readonly HTMLElement[]
    /** The blur and dim over the Home Screen. */
    readonly dim: HTMLElement
    /** The folder's name under its icon. */
    readonly caption: HTMLElement
}

export interface FolderMeasure {
    readonly stage: Size
    /** The folder icon's box on the Home Screen (stage coordinates). */
    readonly cell: Box
}

export interface FolderEngineOptions {
    /** Default `defaultClock`. */
    readonly clock?: Clock | undefined
}

/** The zoom open: quick, with a touch of overshoot. */
export const OPEN: SwiftSpring = { response: 0.42, dampingFraction: 0.84 }
/** The zoom closed: critically damped onto the icon (no bounce at the grid). */
export const CLOSE: SwiftSpring = { response: 0.36, dampingFraction: 1 }
/** Reduced motion: the open folder's fade. */
export const FADE = 0.2

const fading = eased(FADE)

export class FolderEngine {
    private readonly clock: Clock
    /** `progress`: 0 is the icon on the Home Screen, 1 the open folder. `shown`: the surface's own opacity, 1 but in a reduced-motion fade. */
    private readonly zoom
    private elements: FolderElements | null = null
    /** Undoes what was bound to the elements. */
    private bound: (() => void)[] = []
    private measure: FolderMeasure | null = null
    private layoutCache: OpenLayout | null = null
    private isOpen = false
    /** Where the stage's origin is drawn from (the viewport's, while the folder is a top-layer modal). */
    private origin = { x: 0, y: 0 }

    constructor(options: FolderEngineOptions) {
        this.clock = options.clock ?? defaultClock
        this.zoom = ani.value(
            { progress: 0, shown: 1 },
            {
                engine: engineOf(this.clock),
                clock: this.clock,
                // it fades then
                reducedMotion: 'ignore',
                tolerance: {
                    progress: { position: 0.0005, speed: 0.01 },
                    shown: { position: 0.002, speed: 0.02 },
                },
            }
        )
    }

    /** Whether the folder is open, or opening (the target, not the drawing). */
    get open(): boolean {
        return this.isOpen
    }

    /** How far the folder is open now, 0 to 1. */
    get progress(): number {
        return this.zoom.value.progress
    }

    /** How fast it opens now, per second. */
    get velocity(): number {
        return this.zoom.velocity.progress
    }

    /** The open layout for the measured stage (`null` before a measure). */
    get layout(): OpenLayout | null {
        return this.layoutCache
    }

    attach(elements: FolderElements) {
        this.detach()
        this.elements = elements
        this.bind()
    }

    /** Whether the engine has elements to draw. */
    get attached(): boolean {
        return this.elements !== null
    }

    detach() {
        for (const undo of this.bound) undo()
        this.bound = []
        this.elements = null
    }

    /** The stage and the folder's cell, read by the owner on attach and resize. */
    resize(measure: FolderMeasure) {
        if (!(measure.stage.width > 0 && measure.cell.size > 0)) return
        this.measure = measure
        this.layoutCache = openLayout(measure.stage)
        // the first measure is what there is to draw
        if (this.bound.length === 0) this.bind()
        else this.zoom.redraw()
    }

    /**
     * The stage's top-left in the surface's containing block: (0, 0) in the
     * stage, or the stage's viewport position while the surface is a
     * top-layer modal (the owner reads it at the change, on scroll and on
     * resize, never in a frame).
     */
    setOrigin(x: number, y: number) {
        if (x === this.origin.x && y === this.origin.y) return
        this.origin = { x, y }
        this.zoom.redraw()
    }

    /** Draws the folder at rest, open or closed, with no motion (its first presentation). */
    place(open: boolean) {
        this.isOpen = open
        this.zoom.set({ progress: open ? 1 : 0, shown: 1 })
    }

    /** Opens (or turns a closing folder around, with its velocity). */
    show() {
        if (this.isOpen) return
        this.isOpen = true
        if (this.clock.reducedMotion) {
            // the icon leaves the grid; the open folder fades in there
            // (a folder still fading out where it is open fades back)
            const { progress, shown } = this.zoom.value
            this.zoom.set({ progress: 1, shown: progress === 1 ? shown : 0 })
            this.zoom.to({ shown: 1 }, fading)
        } else this.go(1, OPEN)
    }

    /** Closes (or turns an opening folder around, with its velocity). */
    hide() {
        if (!this.isOpen) return
        this.isOpen = false
        if (this.clock.reducedMotion)
            // the open folder fades out where it is, then the icon is back
            this.zoom
                .to({ shown: 0 }, fading)
                .finished.then(
                    (how) =>
                        how === 'ended' && !this.isOpen && this.place(false)
                )
        else this.go(0, CLOSE)
    }

    private go(progress: 0 | 1, spring: SwiftSpring) {
        this.zoom.set({ shown: 1 })
        this.zoom.to({ progress }, swift(spring))
    }

    /** Nothing moves after it: the folder stays as it is drawn. */
    dispose() {
        this.zoom.dispose()
        this.bound = []
        this.elements = null
    }

    /* ───────────────────────── drawing ───────────────────────── */

    /** Draws the folder on its elements, once both they and its geometry are known. */
    private bind() {
        const { elements: el, zoom } = this
        if (!el || !this.measure) return
        this.bound = [
            zoom.bind(el.surface, ({ progress, shown }) => {
                const { x, y, scale, radius } = poseAt(
                    progress,
                    this.measure!.cell,
                    this.layoutCache!.box
                )
                return {
                    transform: `translate3d(${x + this.origin.x}px, ${y + this.origin.y}px, 0) scale(${scale})`,
                    borderRadius: `${radius}px`,
                    opacity: shown >= 0.999 ? undefined : shown.toFixed(3),
                    visibility: 'visible',
                }
            }),
            zoom.bind(el.title, ({ progress }) => ({
                opacity: fadesAt(progress).title.toFixed(3),
            })),
            ...el.labels.map((label) =>
                zoom.bind(label, ({ progress }) => ({
                    opacity: fadesAt(progress).labels.toFixed(3),
                }))
            ),
            zoom.bind(el.dim, ({ progress, shown }) => {
                const dim = fadesAt(progress).dim * shown
                return {
                    opacity: dim.toFixed(3),
                    visibility: dim > 0 ? 'visible' : 'hidden',
                }
            }),
            zoom.bind(el.caption, ({ progress }) => ({
                opacity: fadesAt(progress).caption.toFixed(3),
            })),
        ]
    }
}
