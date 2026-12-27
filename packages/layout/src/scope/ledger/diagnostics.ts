import type { AniDevWarningCode } from '@freestylejs/ani-core'
import { devKey, devWarn } from '@freestylejs/ani-core/adapter'
import type { SnapReason } from '../../plan'
import {
    settleMs,
    type TrackRefusal,
    type TrackRefusalDetail,
} from '../../solve'
import type {
    LayoutDiagnostic,
    LayoutDiagnosticAction,
    LayoutDiagnosticCode,
    LayoutDiagnosticMetrics,
    LayoutGroupOptions,
    LayoutReport,
} from '../../types'

interface DiagnosticDetail {
    readonly element?: HTMLElement
    readonly reason?: SnapReason
    readonly error?: unknown
    readonly springSettleMs?: number | null
}

/** A reporter whose detail always holds `K`. */
interface DetailedDiagnostics<K extends keyof DiagnosticDetail> {
    diagnose(
        code: LayoutDiagnosticCode,
        action: LayoutDiagnosticAction,
        detail: DiagnosticDetail & Required<Pick<DiagnosticDetail, K>>
    ): void
}

interface RuntimeSink {
    hasListeners(): boolean
    noteBuilt(): void
    emit(event: LayoutDiagnostic): void
    reportCallbackError(
        error: unknown,
        base: {
            readonly scope: number
            readonly run: number | null
            readonly engine: 'raf' | 'waapi'
            readonly metrics: LayoutDiagnosticMetrics
            readonly element?: HTMLElement
        }
    ): void
}

interface ReadAccounting {
    sinceMark(): { rectReads: number; styleReads: number }
}

interface FaultPoint {
    at(point: 'onSnap'): void
}

interface ScopeFacts {
    isClosed(): boolean
    readonly onSnap: LayoutGroupOptions['onSnap']
    readonly maxNodes: number
    readonly waapi: boolean
}

export class Diagnostics {
    readonly #runtime: RuntimeSink
    readonly #reads: ReadAccounting
    readonly #fault: FaultPoint
    readonly #scope: ScopeFacts
    readonly #scopeId: number
    /** This scope's identity in development-warning keys (§7.5). */
    readonly #subject: object = {}
    /** Flush events wait here until the engine's state is consistent. */
    #buffered: LayoutDiagnostic[] | null = null
    #inTransaction = false
    /** The id of the flush or frame being executed, for its diagnostics. */
    #runId: number | null = null
    /** The connected participants of the last pass. */
    #participants = 0
    /** The visible movers this flush counted against `maxNodes`; 0 outside a flush. */
    #flushMovers = 0
    /** The snaps of the flush, delivered after its diagnostics (§9.2). */
    #flushSnaps: LayoutReport['snapped'] = []

    constructor(
        scopeId: number,
        runtime: RuntimeSink,
        reads: ReadAccounting,
        fault: FaultPoint,
        scope: ScopeFacts
    ) {
        this.#scopeId = scopeId
        this.#runtime = runtime
        this.#reads = reads
        this.#fault = fault
        this.#scope = scope
    }

    #metricsNow(springSettleMs: number | null = null): LayoutDiagnosticMetrics {
        const { rectReads, styleReads } = this.#reads.sinceMark()
        return {
            participants: this.#participants,
            rectReads,
            styleReads,
            springSettleMs,
            movers: this.#inTransaction ? this.#flushMovers : 0,
            maxNodes: this.#scope.maxNodes,
        }
    }

    /**
     * Emits one diagnostic, when anyone listens (§7.2 Cost). During a flush
     * it is buffered, so no user callback runs while the engine mutates; the
     * buffer is delivered once the state is consistent.
     */
    diagnose(
        code: LayoutDiagnosticCode,
        action: LayoutDiagnosticAction,
        detail: DiagnosticDetail = {}
    ): void {
        if (!this.#runtime.hasListeners()) return
        this.#runtime.noteBuilt()
        const event: LayoutDiagnostic = {
            version: 1,
            code,
            scope: this.#scopeId,
            run: this.#runId,
            engine: this.#scope.waapi ? 'waapi' : 'raf',
            action,
            ...(detail.element !== undefined && { element: detail.element }),
            ...(detail.reason !== undefined && { reason: detail.reason }),
            metrics: this.#metricsNow(detail.springSettleMs ?? null),
            ...('error' in detail && { error: detail.error }),
        }
        if (this.#inTransaction) {
            ;(this.#buffered ??= []).push(event)
            return
        }
        this.#runtime.emit(event)
    }

    open(id: number): void {
        this.#runId = id
        this.#flushMovers = 0
        this.#buffered = []
        this.#inTransaction = true
        this.#flushSnaps = []
    }

    /** Delivers a flush's buffered diagnostics after its state is consistent. */
    deliver(): void {
        const events = this.#buffered
        this.#buffered = null
        this.#inTransaction = false
        if (!events) return
        for (const event of events) this.#runtime.emit(event)
    }

    discard(): void {
        this.#buffered = null
        this.#inTransaction = false
    }

    close(): void {
        this.#inTransaction = false
        this.#flushMovers = 0
        this.#runId = null
    }

    get buffering(): boolean {
        return this.#inTransaction
    }

    enterRun(id: number | null): number | null {
        const previous = this.#runId
        this.#runId = id
        return previous
    }

    restoreRun(previous: number | null): void {
        this.#runId = previous
    }

    get runId(): number | null {
        return this.#runId
    }

    setParticipants(count: number): void {
        this.#participants = count
    }

    countMovers(count: number): void {
        this.#flushMovers = count
    }

    get movers(): number {
        return this.#flushMovers
    }

    stageSnaps(snapped: LayoutReport['snapped']): void {
        this.#flushSnaps = snapped
    }

    takeStagedSnaps(): LayoutReport['snapped'] {
        const snapped = this.#flushSnaps
        this.#flushSnaps = []
        return snapped
    }

    /** A user callback's throw: `callback-error` to the listeners, async rethrow in dev. */
    #userCallbackError(error: unknown, element?: HTMLElement): void {
        this.#runtime.reportCallbackError(error, {
            scope: this.#scopeId,
            run: this.#runId,
            engine: this.#scope.waapi ? 'waapi' : 'raf',
            metrics: this.#metricsNow(),
            ...(element !== undefined && { element }),
        })
    }

    /**
     * `onSnap` calls, each isolated after the engine's state is consistent
     * (§7.2, §9.2): one throwing callback cannot change the engine and does
     * not stop the other calls.
     */
    notifySnaps(
        snapped: readonly {
            readonly element: HTMLElement
            readonly reason: SnapReason
        }[]
    ): void {
        const seen = new Set<HTMLElement>()
        for (const { element, reason } of snapped) {
            if (this.#scope.isClosed()) return
            if (seen.has(element)) continue
            seen.add(element)
            try {
                this.#fault.at('onSnap')
                this.#scope.onSnap?.(element, reason)
            } catch (error) {
                this.#userCallbackError(error, element)
            }
        }
    }

    get subject(): object {
        return this.#subject
    }
}

/**
 * A coded development warning (§7.5), once per (code, subject): the
 * element it concerns, its hold, or `subject` for a scope-wide one.
 */
export function warn(
    code: AniDevWarningCode,
    subject: object,
    message: string
): void {
    devWarn(code, message, devKey(subject, code))
}

/** Reports a refused track of a hold (§5.10): a spring too long, or no reduced-motion fit. */
export function diagnoseRefusal(
    diagnostics: DetailedDiagnostics<'element' | 'reason'>,
    element: HTMLElement,
    refused: TrackRefusal,
    detail: TrackRefusalDetail
): void {
    if (refused === 'spring-timeout')
        diagnostics.diagnose('spring-timeout', 'snap', {
            element,
            reason: 'unsupported',
            springSettleMs: settleMs(detail),
        })
    else
        diagnostics.diagnose('reduced-no-fit', 'snap', {
            element,
            reason: 'reduced',
        })
}

export type {
    DetailedDiagnostics,
    FaultPoint,
    ReadAccounting,
    RuntimeSink,
    ScopeFacts,
}
