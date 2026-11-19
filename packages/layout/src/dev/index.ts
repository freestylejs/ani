/**
 * The layout engine's development checks (ARCHITECTURE §7.5, decisions D1,
 * Q-C, O2). The scope constructs them only when `DEV`, through
 * {@link createLayoutDevChecks}, and calls them from its read phases; a
 * production build never constructs them, so it observes and reads nothing.
 */
import type { AniDevWarningCode } from '@freestylejs/ani-core'
import { GeometryChecks } from './geometry'
import { browserIO, type DevIO } from './io'
import { OwnedWriteCheck } from './owned_write'
import { UncapturedChangeCheck } from './uncaptured'

/** A participant with a live track (running or held), as the owned-write check sees it (§7.6). */
export interface LiveTrack {
    readonly element: HTMLElement
    /** The declarations layout is the active writer of, as last queued. */
    readonly written: ReadonlyMap<string, string>
    /** Layout holds this follower's `inert` attribute. */
    readonly inertHeld: boolean
}

/** What the checks may know of their scope: read-only views and the warning channel. */
export interface DevScopeView {
    /** Registered, connected participants. */
    participants(): readonly { element: HTMLElement }[]
    isParticipant(element: Element): boolean
    /** Elements under a live hold: the hold owns their re-layout (§5.10). */
    heldElements(): readonly HTMLElement[]
    /** A capture is taken and not yet consumed by a flush. */
    captureOpen(): boolean
    /** The scope's `devWarn` channel, keyed per (code, subject). */
    warn(code: AniDevWarningCode, subject: object, message: string): void
    /** Participants with a live track (§7.6); none when omitted. */
    liveTracks?(): readonly LiveTrack[]
}

export interface LayoutDevChecks {
    /** A participant registered: its Q-C checks run in the next read phase. */
    added(element: HTMLElement): void
    removed(element: HTMLElement): void
    /** After the capture's reads (layout is clean). */
    captureRead(list: readonly { element: HTMLElement }[]): void
    /** The flush has consumed its capture (or has none). */
    flushStart(): void
    /** After the flush's reads (layout is clean). */
    flushRead(list: readonly { element: HTMLElement }[]): void
    dispose(): void
}

export type { DevIO } from './io'

export function createLayoutDevChecks(
    view: DevScopeView,
    io: DevIO = browserIO()
): LayoutDevChecks {
    const uncaptured = new UncapturedChangeCheck(
        view,
        io,
        new OwnedWriteCheck(view)
    )
    const geometry = new GeometryChecks(view, io)
    return {
        added: (element) => geometry.added(element),
        removed(element) {
            geometry.removed(element)
            uncaptured.removed(element)
        },
        captureRead(list) {
            uncaptured.captureRead(list)
            geometry.captureRead(list)
        },
        flushStart: () => uncaptured.flushStart(),
        flushRead(list) {
            uncaptured.flushRead(list)
            geometry.flushRead(list)
        },
        dispose: () => uncaptured.dispose(),
    }
}
