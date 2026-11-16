/**
 * The gesture arena (G-5.1–G-5.3, G-5.7): which recognizers take a pointer,
 * which may begin, and who fails when another wins. One per document. It
 * implements the tracker's {@link ArenaSink} and declares {@link ArenaMember}
 * for the recognizers above it.
 */
import { Diagnostics, describeElement } from '../diagnostics'
import { Dispatch } from '../dispatch'
import type { PointerSample } from '../kinematics/velocity'
import {
    reservedAxes,
    satisfies,
    type TouchActionNeed,
} from '../lease/touch_action'
import type { PointerEnd, TrackedPointer } from '../tracker/pointer'
import {
    type ArenaSink,
    type TrackerCore,
    trackerCore,
} from '../tracker/tracker'
import type { PointerKind } from '../types'

/** The arena's view of one recognizer. */
export interface ArenaMember {
    /** The attached element, or `null` while detached. */
    readonly element: Element | null
    /** Whether the member takes pointers now (attached and enabled). */
    isEnabled(): boolean
    /** `shouldReceive` (it may throw: the arena treats a throw as a refusal). */
    receives(target: Element): boolean
    /** A dragging recognizer (Pan, Pinch, Rotation, LongPress with `track`): G-5.5, G-5.7. */
    isDragging(): boolean
    /** Whether the member holds `pointer`. */
    holds(pointer: TrackedPointer): boolean
    /** A pointer that reached the member: returns whether it joined. */
    pointerDown(pointer: TrackedPointer): boolean
    pointerMove(
        pointer: TrackedPointer,
        samples: readonly PointerSample[]
    ): void
    pointerEnd(
        pointer: TrackedPointer,
        reason: PointerEnd,
        sample: PointerSample | null
    ): void
    /** Whether a `pointerup` of `pointer` arms the click canceller (G-5.6). */
    armsClickFor(pointer: TrackedPointer): boolean
    /** A held request was granted. */
    granted(): void
    /** Another member won a shared pointer, or the awaited member succeeded. */
    excluded(): void
    /** In play and still undecided: it holds the members that wait for its failure. */
    isPending(): boolean
    /** Began and not yet ended (a live continuous recognizer). */
    isLive(): boolean
    /** Relations, resolved to members. */
    isSimultaneousWith(other: ArenaMember): boolean
    awaited(): readonly ArenaMember[]
    /** For the slop-order diagnostic: the member's role and slop for a pointer type. */
    slopFor(
        kind: PointerKind
    ): { readonly role: 'tap' | 'pan'; readonly slop: number } | null
    /** The `touch-action` this member needs (G-5.4), or `null`. */
    touchActionNeed(): TouchActionNeed | null
    /** The `touch-action` in force on the member's element. */
    touchActionInForce(): string
}

export type Grant = 'granted' | 'held' | 'denied'

const arenas = new WeakMap<Document, GestureArena>()

function isScrollContainer(style: CSSStyleDeclaration): boolean {
    const scrolls = (value: string) => value === 'auto' || value === 'scroll'
    return scrolls(style.overflowX) || scrolls(style.overflowY)
}

export class GestureArena implements ArenaSink {
    private readonly byElement = new WeakMap<Element, ArenaMember[]>()
    private readonly participants = new Map<number, ArenaMember[]>()
    private readonly live = new Set<ArenaMember>()
    private held: ArenaMember[] = []
    /** Depth of pointer dispatches in progress: grants made inside one wait for its end. */
    private dispatching = 0
    private readonly deferred: ArenaMember[] = []
    private readonly reported = new WeakMap<Element, Set<Element | null>>()

    private constructor(readonly tracker: TrackerCore) {
        tracker.connect(this)
    }

    /** The one arena of `document`. */
    static for(document: Document): GestureArena {
        let arena = arenas.get(document)
        if (!arena) {
            arena = new GestureArena(trackerCore(document))
            arenas.set(document, arena)
        }
        return arena
    }

    register(element: Element, member: ArenaMember): void {
        const list = this.byElement.get(element)
        if (list) list.push(member)
        else this.byElement.set(element, [member])
        this.tracker.retain()
    }

    unregister(element: Element, member: ArenaMember): void {
        const list = this.byElement.get(element)
        const index = list?.indexOf(member) ?? -1
        if (!list || index < 0) return
        list.splice(index, 1)
        this.live.delete(member)
        this.held = this.held.filter((held) => held !== member)
        for (const [id, members] of this.participants) {
            const at = members.indexOf(member)
            if (at >= 0) members.splice(at, 1)
            if (members.length === 0) this.participants.delete(id)
        }
        this.tracker.release()
        this.resolveHeld()
    }

    // ArenaSink ------------------------------------------------------------

    down(pointer: TrackedPointer): { preventDefault: boolean } | null {
        const joined: ArenaMember[] = []
        for (const element of pointer.path) {
            const members = this.byElement.get(element)
            if (!members) continue
            for (const member of members.slice()) {
                if (!member.isEnabled() || joined.includes(member)) continue
                let receives = false
                Dispatch.isolate(() => {
                    receives = member.receives(pointer.target)
                })
                if (receives && member.pointerDown(pointer)) joined.push(member)
            }
        }
        if (joined.length === 0) return null
        this.participants.set(pointer.id, joined)
        if (Diagnostics.active(this.tracker.document))
            this.validate(pointer, joined)
        return { preventDefault: joined.some((member) => member.isDragging()) }
    }

    move(pointer: TrackedPointer, samples: readonly PointerSample[]): void {
        const members = this.participants.get(pointer.id)
        if (!members) return
        this.dispatch(() => {
            for (const member of members.slice())
                member.pointerMove(pointer, samples)
        })
        if (
            !pointer.ended &&
            members.every((member) => !member.element?.isConnected)
        )
            this.tracker.endPointer(pointer, 'unmount')
    }

    end(
        pointer: TrackedPointer,
        reason: PointerEnd,
        sample: PointerSample | null
    ): readonly Element[] {
        const members = this.participants.get(pointer.id)
        if (!members) return []
        const armed: Element[] = []
        if (reason === 'up')
            for (const member of members)
                if (member.element && member.armsClickFor(pointer))
                    if (!armed.includes(member.element))
                        armed.push(member.element)
        if (reason === 'browser') this.reportBrowserCancel(pointer, members)
        // The pointer stays a shared pointer while its members end, so a grant
        // at this release (a Tap) still excludes the others (G-5.2).
        this.dispatch(() => {
            for (const member of members.slice())
                member.pointerEnd(pointer, reason, sample)
        })
        this.participants.delete(pointer.id)
        return armed
    }

    // Arbitration -----------------------------------------------------------

    /**
     * A member whose criteria are met asks to begin (or recognize). Granted
     * unless a live member shares a pointer and is not simultaneous; held while
     * an awaited member is pending; denied when an awaited member is live.
     */
    request(member: ArenaMember): Grant {
        if (this.blocked(member)) return 'denied'
        const awaited = member.awaited()
        if (awaited.some((other) => other.isLive())) return 'denied'
        if (awaited.some((other) => other.isPending())) {
            if (!this.held.includes(member)) this.held.push(member)
            return 'held'
        }
        this.grant(member)
        return 'granted'
    }

    /**
     * A member reached a terminal. A success excludes the members waiting for
     * it; a failure may release them.
     */
    settle(member: ArenaMember, succeeded: boolean): void {
        this.live.delete(member)
        this.held = this.held.filter((held) => held !== member)
        if (succeeded) this.excludeWaiters(member)
        this.resolveHeld()
    }

    /** Records a granted continuous member as live. */
    markLive(member: ArenaMember): void {
        this.live.add(member)
    }

    private blocked(member: ArenaMember): boolean {
        for (const other of this.live)
            if (
                other !== member &&
                !this.simultaneous(member, other) &&
                this.sharePointer(member, other)
            )
                return true
        return false
    }

    private grant(member: ArenaMember): void {
        this.held = this.held.filter((held) => held !== member)
        for (const [, members] of this.participants) {
            if (!members.some((m) => m === member)) continue
            for (const other of members.slice())
                if (other !== member && !this.simultaneous(member, other))
                    other.excluded()
        }
        this.excludeWaiters(member)
    }

    private excludeWaiters(member: ArenaMember): void {
        for (const waiter of this.held.slice())
            if (waiter.awaited().includes(member)) {
                this.held = this.held.filter((held) => held !== waiter)
                waiter.excluded()
            }
    }

    private resolveHeld(): void {
        for (const waiter of this.held.slice()) {
            if (!this.held.includes(waiter)) continue
            const awaited = waiter.awaited()
            if (awaited.some((other) => other.isPending())) continue
            this.held = this.held.filter((held) => held !== waiter)
            if (this.blocked(waiter) || awaited.some((other) => other.isLive()))
                waiter.excluded()
            else {
                this.grant(waiter)
                if (this.dispatching > 0) this.deferred.push(waiter)
                else waiter.granted()
            }
        }
    }

    /**
     * Runs one pointer event's delivery. A held member released during it
     * begins after every member has seen the event, so its `onBegin` carries
     * this event's position whatever the attach order (G-5.3).
     */
    private dispatch(deliver: () => void): void {
        this.dispatching += 1
        try {
            deliver()
        } finally {
            this.dispatching -= 1
        }
        if (this.dispatching > 0) return
        while (this.deferred.length > 0) this.deferred.shift()!.granted()
    }

    private simultaneous(a: ArenaMember, b: ArenaMember): boolean {
        return a.isSimultaneousWith(b) || b.isSimultaneousWith(a)
    }

    private sharePointer(a: ArenaMember, b: ArenaMember): boolean {
        for (const [, members] of this.participants)
            if (members.includes(a) && members.includes(b)) return true
        return false
    }

    // Development checks (only with a diagnostic sink) -----------------------

    private validate(
        pointer: TrackedPointer,
        members: readonly ArenaMember[]
    ): void {
        const document = this.tracker.document
        let tap: number | null = null
        let tapElement: Element | null = null
        let pan: number | null = null
        for (const member of members) {
            const slop = member.slopFor(pointer.kind)
            if (slop?.role === 'tap' && (tap === null || slop.slop < tap)) {
                tap = slop.slop
                tapElement = member.element
            }
            if (slop?.role === 'pan')
                pan = pan === null ? slop.slop : Math.max(pan, slop.slop)
        }
        if (tap !== null && pan !== null && tap < pan)
            Diagnostics.report(document, 'ANI_DEV_GESTURE_SLOP_ORDER', {
                participant: describeElement(tapElement),
                pointerType: pointer.kind,
                tap,
                pan,
            })
        const view = document.defaultView
        if (!view) return
        for (const member of members) {
            const needed = member.touchActionNeed()
            const element = member.element
            if (!needed || !element) continue
            for (const node of pointer.path) {
                if (node === element) break
                const style = view.getComputedStyle(node)
                if (!isScrollContainer(style)) continue
                if (satisfies(style.touchAction, needed)) continue
                if (this.reportedBefore(element, node)) continue
                Diagnostics.report(document, 'ANI_DEV_GESTURE_TOUCH_ACTION', {
                    participant: describeElement(element),
                    scroller: describeElement(node),
                    declared: style.touchAction,
                    needed,
                })
            }
        }
    }

    private reportBrowserCancel(
        pointer: TrackedPointer,
        members: readonly ArenaMember[]
    ): void {
        const document = this.tracker.document
        // a native pan takes touch and pen pointers only (G-5.7)
        if (!Diagnostics.active(document) || pointer.kind === 'mouse') return
        const dx = pointer.x - pointer.down.x
        const dy = pointer.y - pointer.down.y
        const axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
        for (const member of members) {
            if (!member.isDragging() || !member.element) continue
            const touchAction = member.touchActionInForce()
            if (!reservedAxes(touchAction)[axis]) continue
            Diagnostics.report(document, 'ANI_DEV_GESTURE_BROWSER_CANCEL', {
                participant: describeElement(member.element),
                touchAction,
                movedPx: Math.hypot(dx, dy),
            })
        }
    }

    private reportedBefore(participant: Element, scroller: Element): boolean {
        let seen = this.reported.get(participant)
        if (!seen) {
            seen = new Set()
            this.reported.set(participant, seen)
        }
        if (seen.has(scroller)) return true
        seen.add(scroller)
        return false
    }
}
