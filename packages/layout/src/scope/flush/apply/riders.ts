import { knownTransformAnchoring } from '../../../feature'
import type { Box } from '../../../geometry'
import { moved, type PlanNode } from '../../../plan'
import type { BoxVelocity } from '../../../solve'
import type { Drive, DriveHold, Geometry, Participant } from '../../model'
import { isLiveHold, runs, translated } from '../../track_math'
import type { FlushEntry, FlushReadState } from '../pass'
import type { HoldDisplacement } from './holds'

export interface UpdateRidersPorts {
    readonly config: {
        readonly reducedMode: FlushReadState['reduced']
        readonly threshold: number
        readonly waapi: boolean
        readonly clock: { now(): number }
    }
    readonly settling: { settle(p: Participant): void }
    readonly starter: {
        ensure(
            p: Participant,
            kind: Drive['kind'],
            g: Geometry,
            properties: readonly string[],
            reduced: FlushReadState['reduced'],
            anchor: boolean
        ): Drive
    }
    readonly residualPlanner: {
        plan(
            p: Participant,
            drawn: Box | null,
            velocity: BoxVelocity | null,
            h: { x: number; y: number },
            dh: { x: number; y: number },
            reduced: FlushReadState['reduced'],
            anchorParent: Participant | null,
            parentVelocity: BoxVelocity | null,
            parentDrawn: { readonly w: number; readonly h: number } | null
        ): void
    }
}

function holdAncestor(p: Participant): DriveHold | null {
    for (let a = p.parent; a; a = a.parent) {
        const h = a.hold
        if (h !== null && isLiveHold(h)) {
            return h
        }
    }
    return null
}

export function updateRiders(
    entry: Pick<FlushEntry, 'fresh'> & {
        readonly topology: Pick<FlushEntry['topology'], 'list' | 'index'>
        readonly scratch: Pick<FlushEntry['scratch'], 'geometry'>
    },
    read: Pick<
        FlushReadState,
        'anyHold' | 'anyRide' | 'reduced' | 'engine' | 'velocity'
    > & {
        readonly nodes: readonly (Pick<
            PlanNode,
            'presented' | 'optionsChanged'
        > | null)[]
    },
    holdDisplacements: ReadonlyMap<DriveHold, HoldDisplacement>,
    ports: UpdateRidersPorts
): void {
    const { config, settling, starter: driveStarter, residualPlanner } = ports
    const { list, index } = entry.topology
    const { geometry } = entry.scratch
    if (read.anyHold || read.anyRide)
        for (const p of list) {
            const i = index.get(p)!
            const g = geometry[i]
            const hold = p.hold === null ? holdAncestor(p) : null
            if (!hold) {
                if (p.ride) {
                    p.ride = null
                    if (p.drive) settling.settle(p)
                }
                continue
            }
            if (!g) continue
            if (!p.drive) {
                driveStarter.ensure(
                    p,
                    'static',
                    g,
                    [],
                    config.reducedMode,
                    knownTransformAnchoring(p.element.ownerDocument) === true &&
                        !config.waapi
                )
            }
            if (p.drive?.kind === 'follow' || p.drive?.kind === 'held') continue
            p.ride = hold
            hold.rides.add(p)
            const { presented: presentedH, dh } = holdDisplacements.get(
                hold
            ) ?? {
                presented: { x: 0, y: 0 },
                dh: { x: 0, y: 0 },
            }
            const b = entry.fresh?.rects.get(p) ?? null
            // a rider's drawn velocity is its residual's plus ḣ (§5.10):
            // its pose is solved to ride h, so the product rule through
            // its parent's presented map does not describe it (5.A R12)
            const v = read.engine.rates.get(p) ?? read.velocity.get(p) ?? null
            if (!b || !v) {
                // H13-10R/S3: under jump a capture-less flush has no B/v, but
                // the stale residual must still settle at its own A
                const d = p.drive
                if (read.reduced === 'jump' && d) {
                    d.track = null
                    d.timeline = null
                    d.target = g.a
                    d.kind = 'static'
                    d.elapsed = 0
                    d.origin = config.clock.now()
                    d.mode = read.reduced
                }
                continue
            }
            const residualBefore = {
                x: b.x - presentedH.x,
                y: b.y - presentedH.y,
                w: b.w,
                h: b.h,
            }
            const distance = moved(residualBefore, g.a, {
                mode: p.options.layout ?? true,
                anchor: null,
                fx: g.fx,
                fy: g.fy,
            })
            const running = p.drive?.kind === 'track' && runs(p.drive)
            // §5.7 on the residual: its own A is unchanged and options are
            // equal, so keep the residual's remaining time; the new h still
            // carries the child with the parent's t = 0 write
            const lk = read.nodes[i]!.presented
            const residualKeeps =
                running &&
                read.reduced !== 'jump' &&
                !read.nodes[i]!.optionsChanged &&
                (lk === null ||
                    moved(lk, g.a, {
                        mode: p.options.layout ?? true,
                        anchor: null,
                        fx: g.fx,
                        fy: g.fy,
                    }) < config.threshold)
            if (residualKeeps) {
                // §5.7 path 2: a presented layout move translates the residual
                const target = p.drive!.target
                if (target && p.drive!.track) {
                    const dx = g.a.x - target.x
                    const dy = g.a.y - target.y
                    if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) {
                        p.drive!.track = translated(p.drive!.track, dx, dy)
                        p.drive!.target = g.a
                    }
                }
                continue
            }
            if (
                running ||
                distance >= config.threshold ||
                read.nodes[i]!.optionsChanged ||
                read.reduced === 'jump'
            ) {
                residualPlanner.plan(
                    p,
                    b,
                    v,
                    presentedH,
                    dh,
                    read.reduced,
                    p.parent,
                    p.parent ? (read.velocity.get(p.parent) ?? null) : null,
                    p.parent
                        ? (entry.fresh?.rects.get(p.parent) ??
                              (p.parent.hold
                                  ? {
                                        w: p.parent.hold.size.w,
                                        h: p.parent.hold.size.h,
                                    }
                                  : (p.parent.geometry?.a ?? null)))
                        : null
                )
            }
        }
}
