import type { DelayedSwiftSpring, SwiftSpring } from '../motion'

/**
 * The island's geometry and timing, in points and seconds.
 *
 * Reference data from islandcn `lib/island/metrics.ts` and `motion.ts` (MIT,
 * Copyright (c) 2026 Leo, https://github.com/opencoredev/islandcn), fitted
 * there frame by frame to iPhone simulator recordings (iOS 27). The subset
 * here is what this bed draws; the names keep theirs so a value can be traced
 * back. Springs are SwiftUI's (`response`, `dampingFraction`), which Ani's
 * `physics.spring` solves exactly (`spring_channel.ts`).
 */

export const ISLAND_METRICS = {
    /** The sensor capsule's top, from the top of the screen. */
    top: 13.91,
    idle: { width: 94.85, height: 36.84 },
    compact: {
        height: 36.85,
        sensorWidth: 94.85,
        edgePadding: 7.18,
        innerPadding: { leading: -0.18, trailing: 0.07 },
        maxSlotWidth: 72,
        maxWidth: 260,
        balance: 0.7475,
    },
    split: {
        height: 36.85,
        /** The detached capsule's distance from the sensor's trailing end. */
        gap: 7.82,
        attached: { outerPadding: 6.59, gap: 6.15, innerPadding: 8.18 },
        detached: {
            width: 62.18,
            outerPadding: 6.42,
            slotGap: 6.085,
            slotEnd: 7.175,
        },
    },
    corner: { smoothing: 0.72 },
    expanded: {
        sideInset: 13.83,
        top: 13.83,
        minHeight: 84,
        maxHeight: 180,
        radius: 47.9,
        padding: { top: 18.18, side: 18.5, trailing: 17.81, bottom: 18.35 },
        rowGap: 8,
        /** The gap between the leading, center and trailing regions of the top row. */
        regionGap: 12,
    },
    /** Content is clipped concentric with the outline, its corner capped here. */
    contentClip: { radius: 34.4 },
    press: { swell: 0.187 },
    bridge: { handleSize: 2.4, spread: 0.3, maxGap: 5 },
    content: { follow: 1, followMin: 0.2, followMax: 2.5 },
    shadow: {
        offsetY: 10.7,
        blur: 30.76,
        opacity: 0.3533,
        tail: { offsetY: 23.43, blur: 81.03, strength: 0.0922 },
    },
} as const

export type ShapeTransition =
    | 'appear'
    | 'expand'
    | 'pressExpand'
    | 'appearExpand'
    | 'swap'
    | 'collapse'
    | 'alertCollapse'
    | 'collapseSplit'
    | 'split'
    | 'unsplit'
    | 'dismiss'
    | 'resize'

/** How one transition's content layers come and go (islandcn `ContentMotion`, subset). */
export interface ContentMotion {
    readonly enter: DelayedSwiftSpring
    readonly exit: DelayedSwiftSpring
    /** The trailing slot of an incoming compact layer, when it comes later. */
    readonly trailingEnter?: DelayedSwiftSpring
    /** Extra delay of the detached capsule's incoming content. */
    readonly bubbleDelay?: number
    /** The leaving layer's peak blur (px) and the incoming layer's starting blur. */
    readonly blur: number
    readonly enterBlur: number
    /** The incoming layer's starting scale, and the leaving layer's final one. */
    readonly scale: number
    readonly exitScale?: number
    /** Opacity is presence ^ `fade` coming in, presence ^ `exitFade` going out. */
    readonly fade: number
    readonly exitFade: number
    /** The incoming blur resolves on (1 − presence) ^ `sharpen`. */
    readonly sharpen: number
}

const s = (response: number, dampingFraction: number): SwiftSpring => ({
    response,
    dampingFraction,
})
const d = (
    response: number,
    dampingFraction: number,
    delay: number
): DelayedSwiftSpring => ({ response, dampingFraction, delay })

type PerTransition<T> = { readonly [K in ShapeTransition]: T }

export const ISLAND_MOTION = {
    /** The left and right edges. */
    shape: {
        appear: s(0.483, 0.62),
        expand: s(0.517, 0.824),
        pressExpand: s(0.387, 0.792),
        appearExpand: s(0.54, 0.811),
        swap: s(0.498, 0.829),
        collapse: s(0.479, 0.894),
        alertCollapse: s(0.535, 0.84),
        collapseSplit: s(0.4, 0.9),
        split: s(0.505, 0.815),
        unsplit: s(0.487, 0.794),
        dismiss: s(0.432, 1.019),
        resize: s(0.5, 0.82),
    } satisfies PerTransition<SwiftSpring>,
    /** Height and top. */
    body: {
        appear: d(0.483, 0.62, 0),
        expand: d(0.497, 0.825, 0),
        pressExpand: d(0.388, 0.791, 0),
        appearExpand: d(0.523, 0.817, 0),
        swap: d(0.492, 0.832, 0.223),
        collapse: d(0.453, 0.928, 0),
        alertCollapse: d(0.481, 0.908, 0),
        collapseSplit: d(0.481, 0.884, 0),
        split: d(0.505, 0.815, 0),
        unsplit: d(0.5, 0.74, 0),
        dismiss: d(0.442, 0.97, 0),
        resize: d(0.5, 0.82, 0),
    } satisfies PerTransition<DelayedSwiftSpring>,
    corner: {
        appear: d(0.483, 0.62, 0),
        expand: d(0.448, 0.87, 0.018),
        pressExpand: d(0.32, 0.831, 0.019),
        appearExpand: d(0.452, 0.865, 0.02),
        swap: d(0.41, 0.888, 0.244),
        collapse: d(0.449, 0.94, 0.01),
        alertCollapse: d(0.47, 0.86, 0.009),
        collapseSplit: d(0.36, 0.865, 0),
        split: d(0.505, 0.815, 0),
        unsplit: d(0.5, 0.74, 0),
        dismiss: d(0.442, 0.97, 0),
        resize: d(0.5, 0.82, 0),
    } satisfies PerTransition<DelayedSwiftSpring>,
    /**
     * A change that shows another activity, or collapses, aims its edges at
     * the idle shape first and turns toward its target this long after it
     * starts: the island passes through the sensor's size.
     */
    viaIdle: {
        appear: 0,
        expand: 0,
        pressExpand: 0,
        appearExpand: 0,
        swap: 0.223,
        collapse: 0.311,
        alertCollapse: 0.29,
        collapseSplit: 0,
        split: 0.215,
        unsplit: 0.203,
        dismiss: 0,
        resize: 0,
    } satisfies PerTransition<number>,
    /** The edges' second leg after the turn of a collapse. */
    retarget: {
        collapse: s(0.447, 1),
        alertCollapse: s(0.527, 0.837),
    },
    /** A collapse lifts the top this much while it heads for idle. */
    collapseLift: 1.4,
    bubble: {
        /** Split: the capsule's left edge springs out of the pill. */
        split: d(0.376, 0.811, 0.345),
        /** Expanded to the split: the capsule comes out of the shrinking card. */
        collapseSplit: d(0.3, 0.8, 0.24),
        /** Unsplit: the capsule's left edge closes the gap, then it slides in as a lobe. */
        unsplit: s(0.25, 1),
        unsplitSlide: s(0.42, 1),
        unsplitAbsorb: 0.205,
    },
    contentTiming: {
        appear: {
            enter: d(0.45, 1, 0.07),
            exit: d(0.12, 1, 0),
            trailingEnter: d(0.37, 1, 0.17),
            blur: 5.5,
            enterBlur: 12,
            scale: 0.8,
            fade: 1,
            exitFade: 1,
            sharpen: 1.35,
        },
        expand: {
            enter: d(0.3, 1, 0.07),
            exit: d(0.24, 1, 0.01),
            blur: 9.5,
            enterBlur: 17,
            scale: 0.9,
            fade: 1.8,
            exitFade: 0.5,
            sharpen: 1,
        },
        pressExpand: {
            enter: d(0.36, 1, 0.056),
            exit: d(0.28, 1, 0.026),
            blur: 10.5,
            enterBlur: 12,
            scale: 0.9,
            fade: 1,
            exitFade: 0.65,
            sharpen: 1.2,
        },
        appearExpand: {
            enter: d(0.36, 1, 0.02),
            exit: d(0.06, 1, 0),
            blur: 8,
            enterBlur: 12,
            scale: 0.6,
            fade: 1.8,
            exitFade: 1,
            sharpen: 0.85,
        },
        swap: {
            enter: d(0.36, 1, 0.252),
            exit: d(0.33, 1, 0),
            blur: 8,
            enterBlur: 12,
            scale: 0.6,
            exitScale: 1,
            fade: 1,
            exitFade: 1.3,
            sharpen: 1,
        },
        collapse: {
            enter: d(0.5, 1, 0.36),
            exit: d(0.22, 1, 0.017),
            blur: 7.75,
            enterBlur: 8.3,
            scale: 0.9,
            fade: 2,
            exitFade: 0.7,
            sharpen: 1.1,
        },
        alertCollapse: {
            enter: d(0.42, 1, 0.39),
            exit: d(0.3, 0.8, 0.03),
            blur: 10,
            enterBlur: 6.5,
            scale: 0.9,
            fade: 1.9,
            exitFade: 0.8,
            sharpen: 1.1,
        },
        collapseSplit: {
            enter: d(0.45, 0.8, 0.145),
            exit: d(0.03, 1, 0),
            bubbleDelay: 0.08,
            blur: 7,
            enterBlur: 7,
            scale: 0.7,
            fade: 1,
            exitFade: 1,
            sharpen: 2,
        },
        split: {
            enter: d(0.36, 1, 0.31),
            exit: d(0.3, 1, 0),
            trailingEnter: d(0.25, 1, 0.36),
            bubbleDelay: 0.01,
            blur: 5.5,
            enterBlur: 8,
            scale: 0.8,
            exitScale: 0.5,
            fade: 0.8,
            exitFade: 0.8,
            sharpen: 1,
        },
        unsplit: {
            enter: d(0.3, 1, 0.26),
            exit: d(0.26, 1, 0),
            blur: 6.5,
            enterBlur: 9,
            scale: 0.8,
            fade: 1,
            exitFade: 0.8,
            sharpen: 0.75,
        },
        dismiss: {
            enter: d(0.2, 1, 0),
            exit: d(0.2, 1, 0),
            blur: 4.5,
            enterBlur: 6,
            scale: 0.8,
            exitScale: 1,
            fade: 0.8,
            exitFade: 0.6,
            sharpen: 1,
        },
        resize: {
            enter: d(0.3, 1, 0.08),
            exit: d(0.16, 1, 0),
            blur: 5.5,
            enterBlur: 8,
            scale: 0.85,
            fade: 1,
            exitFade: 1,
            sharpen: 1,
        },
    } satisfies PerTransition<ContentMotion>,
    press: {
        /** The swell toward ×(1 + `ISLAND_METRICS.press.swell`) from touch-down. */
        swell: s(0.803, 0.641),
        /** A press still held this long after touch-down is a long press. */
        decide: 0.1,
        /** The swell's return, overdamped. */
        release: s(0.3, 1.5),
        /** A tap's swell turns back this long after touch-down. */
        tapReturn: 0.22,
        /** An island with nothing to expand springs back this long after touch-down, held or not. */
        holdReturn: 0.236,
    },
    /** A long press expands this long after touch-down, even if the finger lifted. */
    longPress: 0.216,
    /** The expanded shadow eases in behind an opening shape. */
    shadowRamp: s(0.36, 1),
    shadowRampPress: s(0.507, 0.839),
    /** Reduced motion: the shape eases over this long, with no overshoot. */
    reduced: { duration: 0.2 },
} as const
