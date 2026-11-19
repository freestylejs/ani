import type { Clock } from '@freestylejs/ani-core'
import { type ChannelMotion, channel, FrameEngine } from '@freestylejs/ani-core'
import { type SwiftSpring, swiftSpring } from '../motion'
import {
    type Box,
    fadesAt,
    type OpenLayout,
    openLayout,
    poseAt,
    type Size,
} from './folder_geometry'

/**
 * An iOS Home Screen folder on Ani's clock. One closed-form spring channel,
 * the progress, draws the whole zoom: the surface's transform and corner,
 * the blur over the Home Screen, the title, the labels and the folder's
 * caption. So an open and a close are one motion, and either one retargets
 * the other with its velocity. A manual clock replays it exactly. The engine
 * is the only writer of what it moves. It writes in the clock's commit phase
 * and reads no layout in a frame (the owner measures the stage and the
 * folder's cell on attach and on resize, and the stage's viewport origin
 * while the folder is a top-layer modal). Under reduced motion the folder
 * doesn't zoom: the open folder fades in where it opens and fades out there.
 */

export interface FolderElements {
    /** The open folder's surface: its transform, radius, `--labels`, `--title`. */
    readonly surface: HTMLElement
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
    /** Default `defaultClock` (FrameEngine). */
    readonly clock?: Clock | undefined
}

/** The zoom open: quick, with a touch of overshoot. */
export const OPEN: SwiftSpring = { response: 0.42, dampingFraction: 0.84 }
/** The zoom closed: critically damped onto the icon (no bounce at the grid). */
export const CLOSE: SwiftSpring = { response: 0.36, dampingFraction: 1 }
/** Reduced motion: the open folder's fade. */
export const FADE = 0.2

export class FolderEngine extends FrameEngine {
    /** 0 is the icon on the Home Screen, 1 the open folder. */
    readonly progress = channel(0, { position: 0.0005, speed: 0.01 })
    /** The surface's own opacity: 1 but in a reduced-motion fade. */
    private readonly shown = channel(1, {
        position: 0.002,
        speed: 0.02,
    })
    private elements: FolderElements | null = null
    private measure: FolderMeasure | null = null
    private layoutCache: OpenLayout | null = null
    private isOpen = false
    private fadeTimer: number | null = null
    /** Where the stage's origin is drawn from (the viewport's, while the folder is a top-layer modal). */
    private origin = { x: 0, y: 0 }

    constructor(options: FolderEngineOptions) {
        super(options.clock)
    }

    /** Whether the folder is open, or opening (the target, not the drawing). */
    get open(): boolean {
        return this.isOpen
    }

    /** The open layout for the measured stage (`null` before a measure). */
    get layout(): OpenLayout | null {
        return this.layoutCache
    }

    attach(elements: FolderElements) {
        this.elements = elements
        this.draw(this.now)
    }

    detach() {
        this.elements = null
    }

    /** The stage and the folder's cell, read by the owner on attach and resize. */
    resize(measure: FolderMeasure) {
        if (!(measure.stage.width > 0 && measure.cell.size > 0)) return
        this.measure = measure
        this.layoutCache = openLayout(measure.stage)
        this.draw(this.now)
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
        this.draw(this.now)
    }

    /** Draws the folder at rest, open or closed, with no motion (its first presentation). */
    place(open: boolean) {
        if (this.fadeTimer !== null) {
            this.cancel(this.fadeTimer)
            this.fadeTimer = null
        }
        this.isOpen = open
        this.progress.jump(open ? 1 : 0)
        this.shown.jump(1)
        this.draw(this.now)
    }

    /** Opens (or turns a closing folder around, with its velocity). */
    show() {
        if (this.isOpen) return
        this.isOpen = true
        this.retarget(1)
    }

    /** Closes (or turns an opening folder around, with its velocity). */
    hide() {
        if (!this.isOpen) return
        this.isOpen = false
        this.retarget(0)
    }

    private retarget(to: 0 | 1) {
        const time = this.now
        if (this.fadeTimer !== null) {
            this.cancel(this.fadeTimer)
            this.fadeTimer = null
        }
        if (this.reduced) {
            const fade: ChannelMotion = { kind: 'tween', duration: FADE }
            if (to === 1) {
                // the icon leaves the grid; the open folder fades in there
                // (a folder still fading out where it is open fades back)
                const fadingOut = this.progress.valueAt(time) === 1
                const from = fadingOut ? this.shown.valueAt(time) : 0
                this.progress.jump(1)
                this.shown.jump(from)
                this.shown.retarget(1, time, fade)
            } else {
                // the open folder fades out where it is, then the icon is back
                this.shown.retarget(0, time, fade)
                const at = this.shown.settlesAt
                this.fadeTimer = this.schedule(at, () => {
                    this.fadeTimer = null
                    this.progress.jump(0)
                    this.shown.jump(1)
                })
            }
        } else {
            this.shown.jump(1)
            this.progress.launch(
                to,
                time,
                swiftSpring(to === 1 ? OPEN : CLOSE),
                {
                    value: this.progress.valueAt(time),
                    velocity: this.progress.velocityAt(time),
                }
            )
        }
        this.draw(time)
        this.wake()
    }

    override dispose() {
        super.dispose()
        this.elements = null
    }

    /* ───────────────────────── frame ───────────────────────── */

    protected step() {
        // every motion is a channel
    }

    protected moving(time: number): boolean {
        return !this.progress.settledAt(time) || !this.shown.settledAt(time)
    }

    protected draw(time: number) {
        const el = this.elements
        const measure = this.measure
        const layout = this.layoutCache
        if (!el || !measure || !layout) return
        const p = this.progress.valueAt(time)
        const pose = poseAt(p, measure.cell, layout.box)
        const fades = fadesAt(p)
        const shown = this.shown.valueAt(time)
        const s = el.surface.style
        s.transform = `translate3d(${pose.x + this.origin.x}px, ${pose.y + this.origin.y}px, 0) scale(${pose.scale})`
        s.borderRadius = `${pose.radius}px`
        s.opacity = shown >= 0.999 ? '' : shown.toFixed(3)
        s.visibility = 'visible'
        s.setProperty('--labels', fades.labels.toFixed(3))
        s.setProperty('--title', fades.title.toFixed(3))
        el.dim.style.opacity = (fades.dim * shown).toFixed(3)
        el.dim.style.visibility = fades.dim * shown > 0 ? 'visible' : 'hidden'
        el.caption.style.opacity = fades.caption.toFixed(3)
    }
}
