import { OPACITY_PROPERTIES, RADIUS_PROPERTIES } from '../../../dom'
import type { TimeOrigin } from '../../../held_size'
import { ownsRadius } from '../../../motion'
import type { Action, PlanNode } from '../../../plan'
import { exitingPresence } from '../../../presence_link'
import { INSTANT_LAW, type RadiusBlend, type Track } from '../../../solve'
import type { Drive, Geometry, Participant, Run, Timeline } from '../../model'
import {
    fadeEnded,
    format,
    isLiveHold,
    rebased,
    translated,
} from '../../track_math'
import type { FlushDecision, FlushEntry, FlushReadState } from '../pass'

interface ApplyEntry extends Pick<FlushEntry, 'fresh'> {
    readonly topology: Pick<
        FlushEntry['topology'],
        'list' | 'parents' | 'index' | 'tree'
    >
    readonly scratch: Pick<FlushEntry['scratch'], 'geometry' | 'unmeasured'>
}

interface ApplyRead
    extends Pick<
        FlushReadState,
        'reduced' | 'anchorFallback' | 'reexpress' | 'frozen'
    > {
    readonly nodes: readonly (Pick<PlanNode, 'a' | 'exiting'> | null)[]
}

interface ApplySamples {
    readonly radiusBlendFrom: ReadonlyMap<
        number,
        Pick<RadiusBlend, 'from' | 'to'>
    >
    readonly fadeFrom: ReadonlyMap<
        number,
        { readonly lead: number; readonly follower: number }
    >
    readonly timelines: ReadonlyMap<number, Timeline>
    readonly replanned: readonly boolean[]
    readonly focusSettled: ReadonlySet<Participant>
}

export interface ApplierPorts {
    readonly config: {
        readonly threshold: number
        readonly waapi: boolean
        readonly clock: { now(): number }
    }
    readonly runs: {
        touch(p: Participant): void
        interrupt(run: Run): void
    }
    readonly settling: {
        invalidateHold(p: Participant): void
        settle(p: Participant): void
        finishRunNode(p: Participant): void
    }
    readonly frame: { release(p: Participant): void }
    readonly fades: {
        endFade(p: Participant): void
        restoreOpacity(element: HTMLElement, drive: Drive): void
    }
    readonly writes: {
        writeValue(
            element: HTMLElement,
            drive: Drive,
            property: string,
            value: string
        ): void
        releaseInert(element: HTMLElement, drive: Drive): void
        ownInert(p: Participant, drive: Drive): void
        assertInert(element: HTMLElement, drive: Drive): void
    }
    readonly native: {
        get(p: Participant): { readonly animation: Animation } | undefined
        adopt(p: Participant, animation: Animation, track: Track): void
    }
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
}

/** Realizes one flush's actions against the sampled pre-action state. */
export class ActionApplier {
    readonly #entry: ApplyEntry
    readonly #read: ApplyRead
    readonly #decision: Pick<FlushDecision, 'actions'>
    readonly #samples: ApplySamples
    readonly #run: Run | null
    readonly #ports: ApplierPorts

    /**
     * H18-B: a nested kept track whose participant ancestor is re-planned
     * in this flush must keep its own visual track, not its relative pose
     * timeline: the ancestor's own pose changes going forward (a height
     * retarget), so the child is counter-projected through the new parent
     * map. `visualKeeps` marks those nodes.
     */
    readonly #visualKeeps = new Set<number>()

    constructor(
        entry: ApplyEntry,
        read: ApplyRead,
        decision: Pick<FlushDecision, 'actions'>,
        samples: ApplySamples,
        run: Run | null,
        ports: ApplierPorts
    ) {
        this.#entry = entry
        this.#read = read
        this.#decision = decision
        this.#samples = samples
        this.#run = run
        this.#ports = ports
    }

    get visualKeeps(): ReadonlySet<number> {
        return this.#visualKeeps
    }

    #startDrive(
        p: Participant,
        kind: Drive['kind'],
        g: Geometry,
        properties: readonly string[]
    ): Drive {
        return this.#ports.starter.ensure(
            p,
            kind,
            g,
            properties,
            this.#read.reduced,
            this.#read.anchorFallback && !this.#ports.config.waapi
        )
    }

    /**
     * §9.4 `'jump'`: the follower's visible fade is already over, so its
     * corners are the lead's endpoint radii, expressed in the follower's
     * own box. The authored declarations stay owned until unmount.
     */
    #writeJumpRadius(
        p: Participant,
        target: readonly number[] | null,
        drive: Drive,
        g: Geometry
    ): void {
        if (!target || !ownsRadius(p.options) || !g.radius) return
        const presented = this.#entry.fresh?.rects.get(p) ?? null
        if (!presented) return
        const nx = presented.w > 0 ? g.a.w / presented.w : 1
        const ny = presented.h > 0 ? g.a.h / presented.h : 1
        for (let corner = 0; corner < 4; corner++) {
            this.#ports.writes.writeValue(
                p.element,
                drive,
                RADIUS_PROPERTIES[corner]!,
                `${format(target[corner * 2]! * nx)}px ${format(target[corner * 2 + 1]! * ny)}px`
            )
        }
    }

    /**
     * §5.8/§5.10: a held or landing node that departs under presence and
     * becomes a handoff's crossfade follower leaves its hold. The new lead
     * took its drawn box and analytic velocity (the release velocity of a
     * landing); the follower now draws at the lead's box and fades, so a
     * hold must not keep landing it on its own. The handle ends
     * `invalidated` (the node left, like a removal).
     */
    releaseFollowers(): void {
        const { list } = this.#entry.topology
        for (let i = 0; i < this.#decision.actions.length; i++) {
            const action = this.#decision.actions[i]!
            if (action.kind !== 'follow' || !action.start) continue
            const p = list[i]!
            if (!isLiveHold(p.hold)) continue
            this.#ports.settling.invalidateHold(p)
            this.#ports.frame.release(p)
        }
    }

    apply(): void {
        const { list } = this.#entry.topology
        const { geometry } = this.#entry.scratch
        for (let i = 0; i < this.#decision.actions.length; i++) {
            const action = this.#decision.actions[i]!
            const p = list[i]!
            const g = geometry[i]
            const d = p.drive
            // a quiescent node: no drive, no hold and no id (the plan left it
            // null); it can have no action, no report and no write
            if (
                this.#read.nodes[i] === null &&
                action.kind === 'none' &&
                d === null &&
                p.hold === null &&
                p.ride === null
            ) {
                continue
            }
            if (p.hold !== null) {
                // the hold owns this node's origin; its event rule already ran
                this.#ports.runs.touch(p)
                continue
            }
            if (p.ride !== null) {
                // a residual is drawn at its own box plus h; no normal action
                this.#ports.runs.touch(p)
                continue
            }
            if (this.#samples.focusSettled.has(p)) continue
            if (action.kind !== 'none' || d) this.#ports.runs.touch(p)
            switch (action.kind) {
                case 'none':
                    this.#none(p, g, d, i)
                    break
                case 'keep':
                    this.#keep(p, g, d, i)
                    break
                case 'static':
                    this.#static(p, g, d, i)
                    break
                case 'track':
                    this.#track(p, g, d, i, action)
                    break
                case 'follow':
                    this.#follow(p, g, d, action)
                    break
            }
        }
    }

    #none(
        p: Participant,
        g: Geometry | null | undefined,
        d: Drive | null,
        i: number
    ): void {
        const { index } = this.#entry.topology
        const { geometry } = this.#entry.scratch
        if (this.#read.reduced === 'jump' && d?.fade) {
            const follower = d.fade.role === 'follower'
            const target = follower
                ? (d.radiusBlend?.to ??
                  (d.lead ? geometry[index.get(d.lead)!]?.radius : null) ??
                  null)
                : null
            this.#ports.fades.endFade(p)
            // §9.4: jump ends the fade at once; the exiting
            // follower stays held invisible at its presented box
            if (follower) {
                d.kind = 'held'
                if (g) this.#writeJumpRadius(p, target, d, g)
            }
        }
        // a crossfade follower stays invisible until presence removes it
        if (d && (d.kind !== 'held' || !this.#read.nodes[i]?.exiting))
            this.#ports.settling.settle(p)
    }

    #keep(
        p: Participant,
        g: Geometry | null | undefined,
        d: Drive | null,
        i: number
    ): void {
        const { parents } = this.#entry.topology
        const { unmeasured } = this.#entry.scratch
        if (!d?.track || !d.target || !g) return
        const r = this.#read.reexpress[i]
        const was = this.#read.frozen.get(p)?.geometry
        const landsAtA =
            Math.abs(d.target.x - g.a.x) <= this.#ports.config.threshold &&
            Math.abs(d.target.y - g.a.y) <= this.#ports.config.threshold &&
            Math.abs(d.target.w - g.a.w) <= this.#ports.config.threshold &&
            Math.abs(d.target.h - g.a.h) <= this.#ports.config.threshold
        if (d.timeline) {
            if (!(this.#samples.replanned[i] === true && landsAtA)) {
                // its pose timeline goes on in this flush's geometry
                d.target = g.a
                return
            }
            // an ancestor re-planned under a prior timeline: fall
            // through and keep the visual track (H18-B)
            d.timeline = null
            d.target = g.a
            this.#visualKeeps.add(i)
        } else if (parents[i]! < 0 && was) {
            // top level: the same poses about the new origin
            // (§5.7 paths 1 and 2, §4.4)
            d.track = rebased(d.track, was, g)
            d.target = g.a
        } else if (r?.path === 'translate' && !unmeasured[i]) {
            // path 2: translated by δ, keeping the ancestor
            // matrices it was planned with (§3.2)
            d.track = translated(d.track, r.dx, r.dy)
            d.target = {
                ...d.target,
                x: d.target.x + r.dx,
                y: d.target.y + r.dy,
            }
        } else if (
            // H18-B: an ancestor's own track is re-planned in this
            // flush, so a relative pose timeline would draw the
            // child through the ancestor's new pose (a height
            // retarget would squash it). Its own visual track still
            // lands on the same A: keep the track and let solve
            // counter-project it through this flush's parent map.
            this.#samples.replanned[i] === true &&
            Math.abs(d.target.x - g.a.x) <= this.#ports.config.threshold &&
            Math.abs(d.target.y - g.a.y) <= this.#ports.config.threshold &&
            Math.abs(d.target.w - g.a.w) <= this.#ports.config.threshold &&
            Math.abs(d.target.h - g.a.h) <= this.#ports.config.threshold
        ) {
            d.timeline = null
            d.target = g.a
            this.#visualKeeps.add(i)
        } else {
            // path 1 or §4.4 under an ancestor: its pose timeline
            const timeline = this.#samples.timelines.get(i)
            if (!timeline) return
            d.timeline = timeline
            d.target = g.a
        }
        // the same animation draws it: the WAAPI pose is relative too
        const playing = this.#ports.native.get(p)
        if (playing) {
            this.#ports.native.adopt(p, playing.animation, d.track)
        }
    }

    #static(
        p: Participant,
        g: Geometry | null | undefined,
        d: Drive | null,
        i: number
    ): void {
        if (
            d?.kind === 'held' ||
            (d?.kind === 'follow' && (!d.fade || d.fade.finished))
        ) {
            // a held follower (or one whose fade ended) that is no
            // longer exiting was reversed into a lead: it belongs
            // at A, not at 0 (§5.8, §9.4)
            if (!this.#read.nodes[i]?.exiting) this.#ports.settling.settle(p)
            return
        }
        if (d?.run) {
            this.#ports.settling.finishRunNode(p)
            d.run = null
        }
        const drive = this.#startDrive(p, 'static', g!, [])
        drive.track = null
        drive.timeline = null
        drive.target = null
        drive.radiusBlend = null
    }

    #track(
        p: Participant,
        g: Geometry | null | undefined,
        d: Drive | null,
        i: number,
        action: Extract<Action, { kind: 'track' }>
    ): void {
        if (d?.run) {
            const old = d.run
            old.nodes.delete(p)
            d.run = null
            this.#ports.runs.interrupt(old)
        }
        const wasFollower = d?.kind === 'follow' || d?.kind === 'held'
        // a lead retargeted mid-crossfade keeps its fade: the pair
        // stays on the same asymmetric timeline and release (§5.6)
        const keptFade =
            !action.fadeLead && d?.fade?.role === 'lead' && !fadeEnded(d.fade)
                ? d.fade
                : null
        const drive = this.#startDrive(
            p,
            'track',
            g!,
            action.fadeLead ? OPACITY_PROPERTIES : []
        )
        if (wasFollower) {
            // a reversing follower keeps its current opacity as the
            // new lead's from (§5.8), but is interactive again
            if (!action.fadeLead)
                this.#ports.fades.restoreOpacity(p.element, drive)
            this.#ports.writes.releaseInert(p.element, drive)
        }
        // §4.5: a node painted moving continues from that frame's
        // time: B and its velocity are the drawn box and velocity
        // of the last painted frame; a drive no frame has drawn yet
        // keeps its origin; a node at rest starts from rest now
        const origin: TimeOrigin = action.track.moving
            ? d
                ? d.origin
                : null
            : this.#ports.config.clock.now()
        drive.release?.()
        drive.release = null
        drive.track = action.track
        drive.timeline = null
        drive.target = this.#read.nodes[i]!.a
        drive.elapsed = 0
        drive.origin = origin
        drive.mode = this.#read.reduced
        drive.lead = null
        drive.radiusBlend = this.#samples.radiusBlendFrom.get(i) ?? null
        drive.fade = action.fadeLead
            ? {
                  role: 'lead',
                  from: this.#samples.fadeFrom.get(i)?.lead ?? 0,
                  elapsed: -action.track.delay,
                  origin,
                  law: action.track.law,
              }
            : keptFade
        drive.run = this.#run
        const startedRun = this.#run as Run | null
        startedRun?.nodes.add(p)
        startedRun?.all.add(p)
        this.#ports.runs.touch(p)
    }

    #follow(
        p: Participant,
        g: Geometry | null | undefined,
        d: Drive | null,
        action: Extract<Action, { kind: 'follow' }>
    ): void {
        const { list, tree } = this.#entry.topology
        const { geometry } = this.#entry.scratch
        if (!action.start) {
            const blend = this.#samples.radiusBlendFrom.get(action.lead)
            if (blend && d) d.radiusBlend = blend
            // the follower is inert for its whole exit (§6, §8)
            if (d) {
                this.#ports.writes.ownInert(p, d)
                this.#ports.writes.assertInert(p.element, d)
            }
            return
        }
        if (d?.run) {
            const old = d.run
            old.nodes.delete(p)
            d.run = null
            this.#ports.runs.interrupt(old)
        }
        if (this.#read.reduced === 'jump') {
            // §9.4: jump ends the crossfade at once. The pair has
            // no track; the exiting follower is held at its
            // presented box, invisible, inert, drawing the lead's
            // endpoint radius, and presence releases immediately.
            const drive = this.#startDrive(p, 'held', g!, OPACITY_PROPERTIES)
            drive.track = null
            drive.timeline = null
            drive.target = null
            drive.elapsed = 0
            drive.origin = null
            drive.lead = null
            drive.radiusBlend = null
            drive.fade = null
            this.#ports.writes.writeValue(p.element, drive, 'opacity', '0')
            this.#writeJumpRadius(
                p,
                geometry[action.lead]?.radius ?? null,
                drive,
                g!
            )
            this.#ports.writes.ownInert(p, drive)
            drive.release?.()
            drive.release = null
            return
        }
        const lead = list[action.lead]!
        const leadAction = this.#decision.actions[action.lead]!
        const track = leadAction.kind === 'track' ? leadAction.track : null
        // in step with the lead's fade: its new drive's origin, or
        // (not planned yet) the lead's own rule from its previous one
        const origin: TimeOrigin =
            track === null
                ? this.#ports.config.clock.now()
                : lead.drive?.track === track
                  ? lead.drive.origin
                  : track.moving
                    ? lead.drive
                        ? lead.drive.origin
                        : null
                    : this.#ports.config.clock.now()
        const drive = this.#startDrive(p, 'follow', g!, OPACITY_PROPERTIES)
        drive.track = null
        drive.timeline = null
        drive.target = null
        drive.elapsed = 0
        drive.origin = this.#ports.config.clock.now()
        drive.lead = lead
        drive.radiusBlend =
            this.#samples.radiusBlendFrom.get(action.lead) ?? null
        drive.fade = {
            role: 'follower',
            from: this.#samples.fadeFrom.get(action.lead)?.follower ?? 1,
            elapsed: -(track?.delay ?? 0),
            origin,
            law: track?.law ?? INSTANT_LAW,
        }
        const presence = exitingPresence(p.element, tree)
        if (presence) {
            let release!: () => void
            presence.hold(
                new Promise<void>((done) => {
                    release = done
                })
            )
            drive.release = release
        }
        // §5.8/§8: no duplicate interactive target while the pair fades
        this.#ports.writes.ownInert(p, drive)
    }
}
