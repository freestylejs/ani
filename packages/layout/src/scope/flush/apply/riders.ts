import { moved, type PlanNode } from '../../../plan'
import type { DriveStarter } from '../../drive/drive_starter'
import { startStatic } from '../../drive/drive_starter'
import type { ResidualPlanner } from '../../drive/residual'
import type { Settling } from '../../execution/settling'
import type { ConfigView } from '../../ledger/config'
import type { DriveHold, Participant } from '../../model'
import { isLiveHold, rest, restSize, runs, translated } from '../../track_math'
import type { FlushEntry, FlushReadState } from '../pass'
import type { HoldDisplacement } from './holds'

export interface UpdateRidersPorts {
    readonly config: ConfigView<'reducedMode' | 'threshold' | 'waapi'>
    readonly settling: Pick<Settling, 'settle'>
    readonly starter: Pick<DriveStarter, 'ensure'>
    readonly residualPlanner: Pick<ResidualPlanner, 'plan'>
}

function holdAncestor(p: Participant): DriveHold | null {
    for (let a = p.parent; a; a = a.parent) {
        if (isLiveHold(a.hold)) return a.hold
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
    if (read.anyHold || read.anyRide)
        updateRidersOf(entry, read, holdDisplacements, ports)
}

function updateRidersOf(
    ...[entry, read, holdDisplacements, ports]: Parameters<typeof updateRiders>
): ReturnType<typeof updateRiders> {
    const { config, settling, starter, residualPlanner } = ports
    const { list, index } = entry.topology
    const { geometry } = entry.scratch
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
        if (!p.drive) startStatic(starter, config, p, g)
        const d = p.drive!
        if (d.kind === 'follow' || d.kind === 'held') continue
        p.ride = hold
        hold.rides.add(p)
        const {
            presented: presentedH,
            dh,
            shifted,
        } = holdDisplacements.get(hold) ?? {
            presented: { x: 0, y: 0 },
            dh: { x: 0, y: 0 },
            shifted: false,
        }
        const b = entry.fresh?.rects.get(p) ?? null
        // a rider's drawn velocity is its residual's plus ḣ (§5.10):
        // its pose is solved to ride h, so the product rule through
        // its parent's presented map does not describe it (5.A R12)
        const v = read.engine.rates.get(p) ?? read.velocity.get(p) ?? null
        if (!b || !v) {
            // H13-10R/S3: under jump a capture-less flush has no B/v, but
            // the stale residual must still settle at its own A
            if (read.reduced === 'jump') {
                rest(d, g.a, config.clock.now())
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
        const channels = {
            mode: p.options.layout ?? true,
            anchor: null,
            fx: g.fx,
            fy: g.fy,
        }
        const running = runs(d)
        const { presented, optionsChanged } = read.nodes[i]!
        const jump = read.reduced === 'jump'
        // §5.7 on the residual: its own A is unchanged and options are
        // equal, so keep the residual's remaining time; the new h still
        // carries the child with the parent's t = 0 write. A held node whose
        // own origin at A moved (a commit resized it about its centre)
        // measures h from elsewhere: the residual re-plans from what is drawn.
        // So does one whose box was resized in place since it was planned: its
        // size channels end at the old size
        const resized =
            d.track !== null &&
            Math.max(
                Math.abs(d.track.a[2] - g.a.w),
                Math.abs(d.track.a[3] - g.a.h)
            ) >= config.threshold
        if (
            running &&
            !shifted &&
            !resized &&
            !jump &&
            !optionsChanged &&
            (presented === null ||
                moved(presented, g.a, channels) < config.threshold)
        ) {
            // §5.7 path 2: a presented layout move translates the residual
            if (d.target && d.track) {
                const dx = g.a.x - d.target.x
                const dy = g.a.y - d.target.y
                if (Math.abs(dx) > 1e-9 || Math.abs(dy) > 1e-9) {
                    d.track = translated(d.track, dx, dy)
                    d.target = g.a
                }
            }
            continue
        }
        if (
            running ||
            moved(residualBefore, g.a, channels) >= config.threshold ||
            optionsChanged ||
            jump
        ) {
            const { parent } = p
            residualPlanner.plan(
                p,
                b,
                v,
                presentedH,
                dh,
                read.reduced,
                parent,
                parent && (read.velocity.get(parent) ?? null),
                parent && (entry.fresh?.rects.get(parent) ?? restSize(parent))
            )
        }
    }
}
