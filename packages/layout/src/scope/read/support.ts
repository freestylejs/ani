import { borderSize, readComputedStyle, readTransform } from '../../dom'
import type { Box, Pose } from '../../geometry'
import {
    type AxisScale,
    passesAxis,
    type SupportNode,
    supportCheck,
} from '../../measure'
import { IDENTITY_POSE, UNOWNED_MAP } from '../constants'
import type { ReadCounts } from '../ledger/read_stats'
import type { Capture, Participant, StyleReader } from '../model'

/**
 * Whether a clean support pass still describes this batch: the same
 * participants, parents, rect sizes, layout sizes and poses. Positions are
 * not inputs of the check (§4.2 compares each axis's size interval), so a
 * layout move does not invalidate it.
 */
export function supportMatches(
    support: NonNullable<Capture['support']>,
    list: readonly Participant[],
    parents: readonly number[],
    rects: readonly Box[],
    offsets: readonly (readonly [number, number])[],
    poses: ReadonlyMap<Participant, Pose>
): boolean {
    if (support.list.length !== list.length) return false
    for (let i = 0; i < list.length; i++) {
        const a = rects[i]!
        const b = support.rects[i]!
        const oa = offsets[i]!
        const ob = support.offsets[i]!
        const pose = poses.get(list[i]!) ?? IDENTITY_POSE
        const was = support.poses[i] ?? IDENTITY_POSE
        if (
            list[i] !== support.list[i] ||
            parents[i] !== support.parents[i] ||
            Math.abs(a.w - b.w) > 1e-4 ||
            Math.abs(a.h - b.h) > 1e-4 ||
            oa[0] !== ob[0] ||
            oa[1] !== ob[1] ||
            Math.abs(pose.sx - was.sx) > 1e-4 ||
            Math.abs(pose.sy - was.sy) > 1e-4
        ) {
            return false
        }
    }
    return true
}

/**
 * Whether every wanted node passes the check as it stands, with each inner
 * scale not read yet assumed 1: the common batch, judged without building
 * the check.
 */
function passesNow(
    list: readonly Participant[],
    parents: readonly number[],
    rects: readonly Box[],
    offsets: readonly (readonly [number, number])[],
    poses: ReadonlyMap<Participant, Pose>,
    styleOf: StyleReader,
    wanted: readonly boolean[] | undefined
): boolean {
    /** The expected total scale of each node, x then y. */
    const expected = new Float64Array(2 * list.length)
    for (let i = 0; i < list.length; i++) {
        if (wanted && !wanted[i]) continue
        const { sx, sy } = poses.get(list[i]!) ?? IDENTITY_POSE
        if (!(sx > 0) || !(sy > 0)) return false
        const parent = parents[i]!
        let x = parent >= 0 ? expected[2 * parent]! * sx : sx
        let y = parent >= 0 ? expected[2 * parent + 1]! * sy : sy
        if (styleOf.has(i)) {
            const q = innerScale(styleOf.transform(i), sx, sy)
            if (!q) return false
            x *= q.sx
            y *= q.sy
        }
        const { w, h } = rects[i]!
        const offset = offsets[i]!
        if (!passesAxis(x, w, offset[0]) || !passesAxis(y, h, offset[1]))
            return false
        expected[2 * i] = x
        expected[2 * i + 1] = y
    }
    return true
}

/** An inner map's scale: the computed one holds the pose the engine wrote. */
function innerScale(
    transform: ReturnType<StyleReader['transform']>,
    sx: number,
    sy: number
): AxisScale | null {
    if (typeof transform === 'string') return null
    return {
        sx: (transform.scale[0] * transform.matrix.a) / sx,
        sy: (transform.scale[1] * transform.matrix.d) / sy,
    }
}

/**
 * The support check (§4.2) over one batch of rects and layout sizes,
 * parents first: per node, why its box shows a map the engine does not
 * own (its own computed transform's cause when that is what failed, its
 * parent's for a subtree), or `null` when it passes. A node's computed
 * values are read at most once per batch (`styleOf`), and only when the
 * check needs them.
 */
export function supportOf(
    list: readonly Participant[],
    parents: readonly number[],
    rects: readonly Box[],
    offsets: readonly (readonly [number, number])[],
    poses: ReadonlyMap<Participant, Pose>,
    styleOf: StyleReader,
    wanted?: readonly boolean[]
): readonly (string | null)[] {
    if (passesNow(list, parents, rects, offsets, poses, styleOf, wanted)) {
        return new Array<string | null>(list.length).fill(null)
    }
    const poseOf = (i: number) => poses.get(list[i]!) ?? IDENTITY_POSE
    const indices: number[] = []
    const slot = new Map<number, number>()
    list.forEach((_, i) => {
        if (wanted && !wanted[i]) return
        slot.set(i, indices.length)
        indices.push(i)
    })
    // A wanted node's participant parent is wanted too (the caller marks
    // the driven subtree's ancestors), so the remap is total.
    const nodes: SupportNode[] = indices.map((i) => ({
        parent: parents[i]! >= 0 ? (slot.get(parents[i]!) ?? -1) : -1,
        rect: rects[i]!,
        offset: offsets[i]!,
        pose: poseOf(i),
    }))
    const causes: (string | null)[] = list.map(() => null)
    const innerOf = (k: number): AxisScale | 'unsupported' => {
        const i = indices[k]!
        const transform = styleOf.transform(i)
        const { sx, sy } = poseOf(i)
        const q = innerScale(transform, sx, sy)
        if (q) return q
        causes[i] = transform as string
        return 'unsupported'
    }
    const { supported } = supportCheck(
        nodes,
        innerOf,
        (k) => exactSize(styleOf(indices[k]!)),
        (k) => (styleOf.has(indices[k]!) ? innerOf(k) : null)
    )
    const reasons: (string | null)[] = list.map(() => null)
    indices.forEach((i, k) => {
        const parent = parents[i]!
        const parentSlot = parent >= 0 ? (slot.get(parent) ?? -1) : -1
        reasons[i] = supported[k]
            ? null
            : parentSlot >= 0 && !supported[parentSlot]
              ? reasons[parent]!
              : (causes[i] ?? UNOWNED_MAP)
    })
    return reasons
}

/**
 * Computed styles of one batch (one check: a capture, or a flush), each
 * element read at most once and counted; never reused across batches.
 * Every read of a batch precedes its writes, so a value classified once
 * is the value of the whole batch.
 */
export function styleReader(
    stats: Pick<ReadCounts, 'styles'>,
    list: readonly Participant[]
): StyleReader {
    const styles: (CSSStyleDeclaration | undefined)[] = new Array(list.length)
    const transforms: (ReturnType<typeof readTransform> | undefined)[] =
        new Array(list.length)
    const read = (i: number): CSSStyleDeclaration => {
        let style = styles[i]
        if (!style) {
            style = readComputedStyle(list[i]!.element)
            styles[i] = style
            stats.styles += 1
        }
        return style
    }
    return Object.assign(read, {
        has: (i: number) => styles[i] !== undefined,
        transform: (i: number) => {
            let transform = transforms[i]
            if (transform === undefined) {
                transform = readTransform(read(i))
                transforms[i] = transform
            }
            return transform
        },
    })
}

/** `borderSize` for the support check (§4.2): `NaN` when not computable. */
export function exactSize(style: CSSStyleDeclaration): {
    readonly w: number
    readonly h: number
} {
    const [w, h] = borderSize(style) ?? [Number.NaN, Number.NaN]
    return { w, h }
}
