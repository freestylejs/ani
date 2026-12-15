/**
 * The pointer tracker (G-2): one per document, listening in the capture phase,
 * one record per live pointer, every pointer ended exactly once, capture after
 * recognition, stale reaping, the click canceller and the LongPress native-UI
 * guard. It feeds an {@link ArenaSink} and knows nothing about recognizers.
 */
import { Diagnostics, describeElement } from '../diagnostics'
import { Dispatch } from '../dispatch'
import type { PointerSample } from '../kinematics/velocity'
import { TouchActionLease } from '../lease/lease'
import type { DiagnosticSink } from '../types'
import { PACKAGE_VERSION } from '../version'
import { ClickCanceller } from './click_canceller'
import { NativeUiGuard } from './native_guard'
import {
    elementPath,
    kindOf,
    MoveSampler,
    type PointerEnd,
    PointerRecord,
    sampleOf,
    type TrackedPointer,
} from './pointer'

/** What the tracker reports to the layer above (the arena implements it). */
export interface ArenaSink {
    /**
     * A press began. Returns `null` when no recognizer took the pointer (the
     * tracker then forgets it), else whether a mouse or pen default must be
     * prevented (G-5.5).
     */
    down(pointer: TrackedPointer): { preventDefault: boolean } | null
    /** Position samples of a live pointer, in order (G-2.4). */
    move(pointer: TrackedPointer, samples: readonly PointerSample[]): void
    /**
     * The pointer ended; `sample` is the up position. Returns the elements
     * whose recognizer dragged with this pointer: the click canceller arms on
     * them after a `pointerup` (G-5.6).
     */
    end(
        pointer: TrackedPointer,
        reason: PointerEnd,
        sample: PointerSample | null
    ): readonly Element[]
}

const SLOT = /*@__PURE__*/ Symbol.for('@freestylejs/ani-gesture.tracker')
/** This copy of the package, as seen in the document slot. */
const COPY = /*@__PURE__*/ Object.freeze({ version: PACKAGE_VERSION })

export class TrackerCore {
    private sink: ArenaSink | null = null
    private readonly pointers = new Map<number, PointerRecord>()
    /** The reused sample buffers of `pointermove` (G-11.2). */
    private readonly moves = new MoveSampler()
    private retained = 0
    private readonly clicks: ClickCanceller
    readonly nativeUi: NativeUiGuard
    /** The versions of the copies found on this document, when another copy is present. */
    readonly duplicate: readonly string[] | null

    constructor(readonly document: Document) {
        this.clicks = new ClickCanceller(document)
        this.nativeUi = new NativeUiGuard(document)
        const slots = document as unknown as Record<symbol, { version: string }>
        const existing = slots[SLOT]
        if (existing && existing !== COPY) {
            this.duplicate = [existing.version, COPY.version]
            Diagnostics.report(document, 'ANI_DEV_GESTURE_DUPLICATE_COPY', {
                versions: this.duplicate,
            })
        } else {
            this.duplicate = null
            slots[SLOT] = COPY
        }
    }

    /** Connects the arena (once per document). */
    connect(sink: ArenaSink): void {
        this.sink = sink
    }

    /** Whether any pointer is down. */
    get pressing(): boolean {
        return this.pointers.size > 0
    }

    /** One more attached recognizer: listeners exist only while one is attached. */
    retain(): void {
        this.retained += 1
        if (this.retained === 1) this.listen(true)
    }

    /** One fewer attached recognizer. */
    release(): void {
        if (this.retained === 0) return
        this.retained -= 1
        if (this.retained > 0) return
        for (const record of Array.from(this.pointers.values()))
            this.end(record, 'unmount', null)
        this.clicks.disarm()
        this.listen(false)
    }

    /**
     * Takes explicit capture of `pointer` on `element` (G-2.3), best-effort.
     * The first capture of a pointer holds; a refused capture is reported and
     * the gesture continues on the document stream; `NotFoundError` means the
     * browser no longer has the pointer, which ends it with `'browser'`.
     */
    capture(pointer: TrackedPointer, element: Element): void {
        const record = this.pointers.get(pointer.id)
        if (!record || record !== pointer || record.captureElement) return
        try {
            element.setPointerCapture(record.id)
            record.captureElement = element
        } catch (error) {
            const name = (error as { name?: unknown })?.name
            if (name === 'NotFoundError') this.end(record, 'browser', null)
            else
                Diagnostics.report(
                    this.document,
                    'ANI_DEV_GESTURE_CAPTURE_REFUSED',
                    {
                        participant: describeElement(element),
                        pointerType: record.kind,
                        error: typeof name === 'string' ? name : String(error),
                    }
                )
        }
    }

    /** Releases the tracker's explicit capture of `pointer`, if `element` holds it. */
    releaseCapture(pointer: TrackedPointer, element: Element): void {
        const record = pointer as PointerRecord
        if (record.captureElement !== element) return
        record.captureElement = null
        try {
            if (element.hasPointerCapture(record.id))
                element.releasePointerCapture(record.id)
        } catch {
            // The browser already released it.
        }
    }

    /** Ends `pointer` with `reason` (exactly once). */
    endPointer(pointer: TrackedPointer, reason: PointerEnd): void {
        const record = this.pointers.get(pointer.id)
        if (record && record === pointer) this.end(record, reason, null)
    }

    private listen(on: boolean): void {
        const doc = this.document
        const view = doc.defaultView
        if (on) {
            doc.addEventListener('pointerdown', this.onDown, {
                capture: true,
                passive: false,
            })
            doc.addEventListener('pointermove', this.onMove, true)
            doc.addEventListener('pointerup', this.onUp, true)
            doc.addEventListener('pointercancel', this.onCancel, true)
            doc.addEventListener('lostpointercapture', this.onLostCapture, true)
            doc.addEventListener('visibilitychange', this.onVisibility)
            view?.addEventListener('blur', this.onBlur)
            return
        }
        doc.removeEventListener('pointerdown', this.onDown, true)
        doc.removeEventListener('pointermove', this.onMove, true)
        doc.removeEventListener('pointerup', this.onUp, true)
        doc.removeEventListener('pointercancel', this.onCancel, true)
        doc.removeEventListener('lostpointercapture', this.onLostCapture, true)
        doc.removeEventListener('visibilitychange', this.onVisibility)
        view?.removeEventListener('blur', this.onBlur)
    }

    private readonly onDown = (event: PointerEvent): void => {
        Dispatch.run(() => this.down(event))
    }

    /** The hot path (G-11.2): no closure, no sample array; see {@link MoveSampler}. */
    private readonly onMove = (event: PointerEvent): void => {
        Dispatch.call(this.move, this, event)
    }

    private move(event: PointerEvent): void {
        const record = this.pointers.get(event.pointerId)
        if (!record) return
        if (record.kind === 'mouse' && event.buttons === 0) return
        const samples = this.moves.take(event)
        if (!samples) {
            this.end(record, 'input', null)
            return
        }
        try {
            const last = samples[samples.length - 1]!
            record.x = last.x
            record.y = last.y
            record.time = last.time
            this.sink?.move(record, samples)
        } finally {
            this.moves.release()
        }
    }

    private readonly onUp = (event: PointerEvent): void => {
        const record = this.pointers.get(event.pointerId)
        if (!record) return
        Dispatch.run(() => {
            const sample = sampleOf(event)
            this.end(record, sample ? 'up' : 'input', sample)
        })
    }

    private readonly onCancel = (event: PointerEvent): void => {
        // pointercancel carries (0, 0) on iPadOS: never read as a position (G-2.4).
        const record = this.pointers.get(event.pointerId)
        if (record) Dispatch.run(() => this.end(record, 'browser', null))
    }

    private readonly onLostCapture = (event: PointerEvent): void => {
        const record = this.pointers.get(event.pointerId)
        if (!record || !record.captureElement) return
        if (event.target !== record.captureElement) return
        Dispatch.run(() => this.end(record, 'lost-capture', null))
    }

    private readonly onBlur = (): void => {
        this.endAll('blur')
    }

    private readonly onVisibility = (): void => {
        if (this.document.visibilityState === 'hidden') this.endAll('blur')
    }

    private endAll(reason: PointerEnd): void {
        if (this.pointers.size === 0) return
        Dispatch.run(() => {
            for (const record of Array.from(this.pointers.values()))
                this.end(record, reason, null)
        })
    }

    private down(event: PointerEvent): void {
        const sink = this.sink
        if (!sink) return
        this.clicks.disarm()
        if (event.button !== 0) return
        const sample = sampleOf(event)
        if (!sample) return
        const kind = kindOf(event.pointerType)
        const previous = this.pointers.get(event.pointerId)
        if (previous) this.end(previous, 'input', null)
        if (event.isPrimary)
            for (const record of Array.from(this.pointers.values()))
                if (record.kind === kind) this.end(record, 'input', null)
        const path = elementPath(event)
        const target = path[0]
        if (!target) return
        const record = new PointerRecord(
            event.pointerId,
            kind,
            target,
            path,
            sample
        )
        this.pointers.set(record.id, record)
        TouchActionLease.setPressLive(this.document, true)
        const taken = sink.down(record)
        if (!taken) {
            if (this.pointers.get(record.id) === record) {
                this.pointers.delete(record.id)
                record.ended = true
            }
            this.settleIfIdle()
            return
        }
        if (taken.preventDefault && kind !== 'touch') event.preventDefault()
    }

    private end(
        record: PointerRecord,
        reason: PointerEnd,
        sample: PointerSample | null
    ): void {
        if (this.pointers.get(record.id) !== record) return
        this.pointers.delete(record.id)
        record.ended = true
        let armed: readonly Element[] = []
        try {
            armed = this.sink?.end(record, reason, sample) ?? []
        } finally {
            const capture = record.captureElement
            if (capture) this.releaseCapture(record, capture)
            if (reason === 'up' && armed.length > 0) this.clicks.arm(armed)
            this.settleIfIdle()
        }
    }

    private settleIfIdle(): void {
        if (this.pointers.size === 0)
            TouchActionLease.setPressLive(this.document, false)
    }
}

const cores = new WeakMap<Document, TrackerCore>()
const facades = new WeakMap<Document, PointerTracker>()

/** The document's tracker core, created at first use (internal). */
export function trackerCore(document: Document): TrackerCore {
    let core = cores.get(document)
    if (!core) {
        core = new TrackerCore(document)
        cores.set(document, core)
    }
    return core
}

const CONSTRUCT = /*@__PURE__*/ Symbol('PointerTracker.construct')

/**
 * The document's pointer tracker. Opaque: {@link PointerTracker.for} and
 * {@link PointerTracker.setDiagnostic} are its whole surface (G-1.4).
 */
export class PointerTracker {
    readonly #document: Document

    private constructor(token: symbol, document: Document) {
        if (token !== CONSTRUCT)
            throw new TypeError(
                'PointerTracker is created by PointerTracker.for().'
            )
        this.#document = document
    }

    /** The one tracker of `document`. */
    static for(document: Document): PointerTracker {
        let facade = facades.get(document)
        if (!facade) {
            facade = new PointerTracker(CONSTRUCT, document)
            facades.set(document, facade)
            trackerCore(document)
        }
        return facade
    }

    /**
     * Routes this document's development diagnostics (§8) to `sink`, or stops
     * them with `null`. A duplicate package copy found earlier is reported to
     * the new sink at once.
     */
    setDiagnostic(sink: DiagnosticSink | null): void {
        Diagnostics.set(this.#document, sink)
        const duplicate = trackerCore(this.#document).duplicate
        if (sink && duplicate)
            Diagnostics.report(
                this.#document,
                'ANI_DEV_GESTURE_DUPLICATE_COPY',
                {
                    versions: duplicate,
                }
            )
    }
}
