import { borderSize } from '../../dom'
import { type Box, invert, mapBox } from '../../geometry'
import {
    type ScreenBoundInput,
    screenBound,
    staleReported,
} from '../../measure'
import { moved } from '../../plan'
import { IDENTITY_POSE } from '../constants'
import type { Geometry } from '../model'
import { runs } from '../track_math'
import type { FlushDecision, FlushEntry, FlushReadState } from './pass'

export function staleReports(
    entry: Pick<FlushEntry, 'cap' | 'fresh'> & {
        readonly topology: Pick<FlushEntry['topology'], 'list' | 'parents'>
        readonly scratch: Pick<
            FlushEntry['scratch'],
            | 'rects'
            | 'offsets'
            | 'geometry'
            | 'unmeasured'
            | 'lastBoxes'
            | 'lastGeometry'
            | 'lastParent'
            | 'bounds'
        >
    },
    read: Pick<
        FlushReadState,
        'stale' | 'engine' | 'styleOf' | 'nodes' | 'reexpress' | 'result'
    >,
    snapped: FlushDecision['snapped'],
    staleReportedAt: number[],
    config: { readonly threshold: number }
): void {
    const { list, parents } = entry.topology
    const { rects, offsets, geometry, unmeasured } = entry.scratch
    const lastBoxes = read.stale ? entry.scratch.lastBoxes : null
    const lastGeometry = read.stale ? entry.scratch.lastGeometry : null
    const lastParent = read.stale ? entry.scratch.lastParent : null
    const bounds = entry.scratch.bounds
    /** The last known box of an undriven node (§4.4). */
    const lastKnownOf = (i: number): Box | null =>
        (entry.fresh ? null : entry.cap?.rects.get(list[i]!)) ??
        lastBoxes?.[i] ??
        null
    /**
     * `β_π` (§4.4): how far the parent participant's local frame moved
     * on screen. A driven parent's own `β`; an undriven parent's box
     * displacement on any edge between its last known box and its A
     * (Infinity with none); 0 at the top level.
     */
    const frameOf = (i: number): number => {
        const k = parents[i]!
        if (k < 0) return 0
        if (runs(list[k]!.drive)) return boundOf(k)
        const from = lastKnownOf(k)
        if (!from) return Number.POSITIVE_INFINITY
        const to = geometry[k]?.a ?? rects[k]!
        return Math.max(
            Math.abs(to.x - from.x),
            Math.abs(to.y - from.y),
            Math.abs(to.x + to.w - from.x - from.w),
            Math.abs(to.y + to.h - from.y - from.h)
        )
    }
    /**
     * `β` of a driven node (§4.4), top-down: `β_π` plus the bound from
     * the change of its layout box in its parent participant's local
     * frame since the previous flush, its own pose scale and origin, and
     * the parent's raw rect and layout sizes at this flush. Infinity when
     * an input is unknown (a new or reparented node, an unmeasured
     * parent).
     */
    const boundOf = (i: number): number => {
        const known = bounds[i]
        if (known !== undefined) return known
        const value = ownBound(i)
        bounds[i] = value
        return value
    }
    const ownBound = (i: number): number => {
        const p = list[i]!
        const parent = parents[i]!
        const was = lastGeometry?.[i]
        const g = geometry[i]
        const parentNow = parent >= 0 ? list[parent]! : null
        if (!g || !was || lastParent?.[i] !== parentNow) {
            return Number.POSITIVE_INFINITY
        }
        /** The node's CSS box relative to its parent's, in its parent's local frame. */
        const local = (own: Geometry, of: Geometry | null): Box => {
            const css = mapBox(invert(own.inner), own.box)
            if (!of) return css
            const base = mapBox(invert(of.inner), of.box)
            return {
                x: css.x - base.x,
                y: css.y - base.y,
                w: css.w,
                h: css.h,
            }
        }
        const gp = parent >= 0 ? geometry[parent] : null
        const wasParent = parent >= 0 ? lastGeometry![parent] : null
        if (parent >= 0 && (!gp || !wasParent)) {
            return Number.POSITIVE_INFINITY
        }
        const now = local(g, gp ?? null)
        const then = local(was, wasParent ?? null)
        const pose = read.engine.poses.get(p) ?? IDENTITY_POSE
        let parentInput: ScreenBoundInput['parent'] = null
        if (parent >= 0) {
            const [ow, oh] = offsets[parent]!
            const exact =
                ow > 1 && oh > 1 ? null : borderSize(read.styleOf(parent))
            parentInput = {
                rect: { w: rects[parent]!.w, h: rects[parent]!.h },
                size: {
                    w: ow > 1 ? ow - 1 : (exact?.[0] ?? 0),
                    h: oh > 1 ? oh - 1 : (exact?.[1] ?? 0),
                },
            }
        }
        return screenBound({
            change: {
                x: now.x - then.x,
                y: now.y - then.y,
                w: now.w - then.w,
                h: now.h - then.h,
            },
            pose: { sx: pose.sx, sy: pose.sy },
            origin: { fx: g.fx, fy: g.fy },
            parent: parentInput,
            frame: frameOf(i),
        })
    }

    if (read.stale) {
        // §4.4: every node without a valid B that may have jumped is
        // reported, once
        const reported = list.map(() => false)
        const already = new Set(snapped.map((s) => s.element))
        read.result.actions.forEach((action, i) => {
            const p = list[i]!
            const node = read.nodes[i]!
            if (!unmeasured[i] || already.has(p.element) || node.skip) return
            const r = read.reexpress[i]
            if (action.kind === 'keep') {
                reported[i] = staleReported(
                    {
                        driven: true,
                        a: node.a,
                        lastKnown: null,
                        bound: r ? boundOf(i) : Number.POSITIVE_INFINITY,
                        translationExact: r?.exact ?? false,
                    },
                    config.threshold,
                    () => 0
                )
            } else if (action.kind !== 'follow') {
                reported[i] = staleReported(
                    {
                        driven: false,
                        a: node.a,
                        // the aged capture's box; with a fresh capture
                        // this node is judged as if it had none
                        lastKnown: lastKnownOf(i),
                        bound: 0,
                        translationExact: true,
                    },
                    config.threshold,
                    (from, to) =>
                        moved(from, to, {
                            mode: node.mode,
                            anchor: null,
                            fx: node.fx,
                            fy: node.fy,
                        })
                )
            }
        })
        // a continuing crossfade follower is drawn at its lead
        read.result.actions.forEach((action, i) => {
            if (
                action.kind === 'follow' &&
                !already.has(list[i]!.element) &&
                reported[action.lead]
            ) {
                reported[i] = true
            }
        })
        list.forEach((p, i) => {
            if (!reported[i]) return
            staleReportedAt.push(i)
            snapped.push({ element: p.element, reason: 'stale' })
        })
    }
}
