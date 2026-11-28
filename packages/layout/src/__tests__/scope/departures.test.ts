import { describe, expect, it } from 'vitest'
import { Departures } from '../../scope/lifecycle/departures'
import type {
    Capture,
    Drive,
    DriveHold,
    FrameNode,
    Geometry,
    Participant,
    Retained,
} from '../../scope/model'

const box = { x: 1, y: 2, w: 3, h: 4 }

function participant(doc: Document): Participant {
    return {
        element: { ownerDocument: doc } as HTMLElement,
        options: {},
        removed: false,
        keyChanged: false,
        changed: false,
        parent: null,
        hold: null,
        drive: null,
        lastBox: box,
        geometry: { a: box } as Geometry,
    } as Participant
}

function drive(p: Participant): void {
    p.drive = { kind: 'track' } as Drive
}

function hold(p: Participant, parent: Participant | null): DriveHold {
    p.parent = parent
    p.hold = { state: 'held', keyRebase: false } as DriveHold
    return p.hold
}

function fixture() {
    const log: unknown[] = []
    const doc = {} as Document
    const other = {} as Document
    const registered = new Map<HTMLElement, Participant>()
    const holding = new Set<Participant>()
    const state = {
        doc: doc as Document | null,
        nested: false,
        nodes: [] as FrameNode[],
        tracks: 3,
        lead: undefined as Participant | undefined,
        capture: null as Capture | null,
        retain: 2,
        now: 100,
        onInvalidate: (_p: Participant): void => undefined,
        onSettle: (_p: Participant): void => undefined,
        onCommit: (): void => undefined,
        onFlush: (): void => undefined,
        onAbort: (): void => undefined,
        onDefer: (): void => undefined,
        onUndefer: (): void => undefined,
    }
    const stats = { tracks: 0 }
    const frame = {
        get nodes() {
            return state.nodes
        },
        get holding() {
            return holding
        },
        release(p: Participant) {
            log.push(['release', p])
            holding.delete(p)
        },
        rebuild() {
            log.push('rebuild')
        },
        get tracks() {
            return state.tracks
        },
        markKeyRestored(p: Participant) {
            log.push(['markKeyRestored', p])
        },
    }
    const departures = new Departures({
        participants: {
            get(element) {
                log.push(['get', element])
                return registered.get(element)
            },
            remove(p) {
                log.push(['remove', p])
                p.removed = true
                registered.delete(p.element)
            },
            releaseClaim(element) {
                log.push(['releaseClaim', element])
            },
            get document() {
                log.push('document')
                return state.doc
            },
            values() {
                log.push('values')
                return registered.values()
            },
            connected() {
                log.push('connected')
                return [...registered.values()]
            },
        },
        roots: {
            dropRoot(p) {
                log.push(['dropRoot', p])
            },
            share(options, sign) {
                log.push(['share', options, sign])
            },
            sync() {
                log.push('sync')
            },
        },
        dev: {
            removed(element) {
                log.push(['dev.removed', element])
            },
        },
        history: {
            lead(id) {
                log.push(['lead', id])
                return state.lead
            },
            dropLead(id) {
                log.push(['dropLead', id])
                state.lead = undefined
            },
            retain(id, entry: Retained) {
                log.push(['retain', id, entry])
            },
            forget(id) {
                log.push(['forget', id])
                state.lead = undefined
            },
        },
        config: {
            get retain() {
                return state.retain
            },
            clock: {
                now() {
                    log.push('now')
                    return state.now
                },
            },
        },
        capture: {
            get current() {
                log.push('current')
                return state.capture
            },
            forgetCaptured(p) {
                log.push(['forgetCaptured', p])
            },
        },
        settling: {
            invalidateHold(p) {
                log.push(['invalidateHold', p])
                state.onInvalidate(p)
                frame.release(p)
                p.hold = null
            },
            settle(p, cancelled) {
                log.push(['settle', p, cancelled])
                state.onSettle(p)
                p.drive = null
            },
        },
        frame,
        writes: {
            discardFor(element) {
                log.push(['discardFor', element])
            },
            commit() {
                log.push('commit')
                state.onCommit()
            },
        },
        stats,
        realizer: {
            stop() {
                log.push('stop')
            },
        },
        runs: {
            get deferring() {
                return state.nested
            },
            defer() {
                log.push('defer')
                state.onDefer()
                state.nested = true
            },
            undefer() {
                log.push('undefer')
                state.onUndefer()
                state.nested = false
                return true
            },
            flushDeferred() {
                log.push('flushDeferred')
                expect(state.nested).toBe(true)
                state.onFlush()
            },
            activeRunId(nodes) {
                log.push(['activeRunId', nodes])
                return 41
            },
        },
        transaction: {
            abort(error, id, affected) {
                log.push(['abort', error, id, affected])
                state.onAbort()
            },
        },
        diagnostics: {
            setParticipants(count) {
                log.push(['setParticipants', count])
            },
            diagnose(code, action, detail) {
                log.push(['diagnose', code, action, detail])
            },
        },
        retention: {
            releaseDeparted(p) {
                log.push(['releaseDeparted', p])
            },
        },
    })
    function register(owner = doc) {
        const p = participant(owner)
        registered.set(p.element, p)
        return p
    }
    return {
        departures,
        log,
        doc,
        other,
        registered,
        register,
        holding,
        state,
        stats,
    }
}

function thrown(work: () => void): unknown {
    try {
        work()
    } catch (error) {
        return error
    }
    throw new Error('expected work to throw')
}

function stopLog(p: Participant): unknown[] {
    return [
        ['discardFor', p.element],
        ['settle', p, true],
        'commit',
        'rebuild',
        'stop',
    ]
}

function resetLog(p: Participant): unknown[] {
    return [
        ['invalidateHold', p],
        ['release', p],
        ['markKeyRestored', p],
        ['forgetCaptured', p],
    ]
}

function mismatchPrefix(p: Participant): unknown[] {
    return [
        ['remove', p],
        ['dev.removed', p.element],
        ['releaseClaim', p.element],
        ['dropRoot', p],
        ['share', p.options, -1],
        'sync',
        ['invalidateHold', p],
        ['release', p],
    ]
}

function mismatchSuffix(p: Participant, count: number): unknown[] {
    return [
        'connected',
        ['setParticipants', count],
        ['releaseDeparted', p],
        ['diagnose', 'document-mismatch', 'finish', { element: p.element }],
    ]
}

// D16's private write boundary is exercised via resetKey, with recording
// fakes for exceptions not reachable from real defer/abort/undefer ports.
// D20/D21's exact forget/settle/retention/diagnostic order and D24-D30's
// intermediate key flags, rebase and cleared records are not all separately
// observable through the public group.
describe('scope/lifecycle/departures', () => {
    it('constructs without calling its ports', () => {
        expect(fixture().log).toEqual([])
    })

    it('rejects removed and stale self without affecting a replacement registration', () => {
        const f = fixture()
        const p = f.register()
        p.removed = true
        f.departures.remove(p, p.element)
        expect(f.log).toEqual([])
        const replacement = f.register()
        f.registered.set(p.element, replacement)
        p.removed = false
        f.departures.remove(p, p.element)
        expect(f.log).toEqual([['get', p.element]])
        expect(f.registered.get(p.element)).toBe(replacement)
    })

    it('removes a moving lead, retains its capture, and checks the frame at the microtask', async () => {
        const f = fixture()
        const p = f.register()
        p.options = { layoutId: 'lead', radius: true }
        f.state.lead = p
        drive(p)
        const radius = [1, 2, 3, 4]
        f.state.capture = {
            aged: false,
            rects: new Map([[p, box]]),
            engine: { moving: new Set([p]), rates: new Map() },
            radius: new Map([[p, radius]]),
            scrolling: new Map(),
        } as unknown as Capture
        f.departures.remove(p, p.element)
        expect(f.log).toEqual([
            ['get', p.element],
            ...mismatchPrefix(p).slice(0, -2),
            ['lead', 'lead'],
            'current',
            'current',
            'current',
            ['dropLead', 'lead'],
            'document',
            'now',
            [
                'retain',
                'lead',
                {
                    box,
                    velocity: null,
                    radius,
                    scrolling: [],
                    until: 2100,
                },
            ],
            'defer',
            ['discardFor', p.element],
            ['invalidateHold', p],
            ['release', p],
            ['settle', p, true],
            'commit',
            'rebuild',
            'flushDeferred',
            'undefer',
            ['releaseDeparted', p],
        ])
        expect(f.stats.tracks).toBe(3)
        const next = f.register()
        drive(next)
        f.state.nodes = [{ p: next } as FrameNode]
        await Promise.resolve()
        expect(f.log).not.toContain('stop')
    })

    it('stops a removed drive only after the task microtasks', async () => {
        const f = fixture()
        const p = f.register()
        drive(p)
        f.departures.remove(p, p.element)
        expect(f.log).not.toContain('stop')
        await Promise.resolve()
        expect(f.log.at(-1)).toBe('stop')
    })

    it('forgets capture before stopping an adopted lead and releases before diagnosis', () => {
        const f = fixture()
        const p = f.register(f.other)
        f.register()
        p.options = { layoutId: 'lead' }
        f.state.lead = p
        drive(p)
        f.departures.documentMismatch(p)
        expect(f.log).toEqual([
            ...mismatchPrefix(p),
            ['lead', 'lead'],
            ['forget', 'lead'],
            ['forgetCaptured', p],
            'defer',
            ...stopLog(p),
            'flushDeferred',
            'undefer',
            ...mismatchSuffix(p, 1),
        ])
        expect(f.stats.tracks).toBe(3)
    })

    it('evicts only mismatched participants in registry order, reading the document live', () => {
        const f = fixture()
        const a = f.register(f.other)
        const b = f.register()
        const c = f.register(f.other)
        f.state.doc = null
        f.departures.evictAdopted()
        expect(f.log).toEqual(['document'])
        f.log.length = 0
        f.state.doc = f.doc
        f.departures.evictAdopted()
        expect(f.log).toEqual([
            'document',
            'values',
            'document',
            ...mismatchPrefix(a),
            ['forgetCaptured', a],
            ...mismatchSuffix(a, 2),
            'document',
            'document',
            ...mismatchPrefix(c),
            ['forgetCaptured', c],
            ...mismatchSuffix(c, 1),
        ])
        expect([...f.registered.values()]).toEqual([b])
    })

    it('sets key flags before own hold invalidation, then rebases live descendants and clears old geometry after stop', () => {
        const f = fixture()
        const p = f.register()
        const own = hold(p, null)
        const child = f.register()
        const childHold = hold(child, p)
        const unrelated = f.register()
        const otherHold = hold(unrelated, null)
        f.holding.add(child).add(p).add(unrelated)
        drive(p)
        const geometry = p.geometry
        expect(p.changed).toBe(false)
        f.state.onInvalidate = (q) => {
            expect(q).toBe(p)
            expect(q.keyChanged).toBe(true)
            expect(q.changed).toBe(false)
            expect(q.hold).toBe(own)
            expect(childHold.keyRebase).toBe(false)
        }
        f.state.onSettle = (q) => {
            expect(q.lastBox).toBe(box)
            expect(q.geometry).toBe(geometry)
            expect(childHold.keyRebase).toBe(true)
        }
        f.departures.resetKey(p)
        expect(f.log).toEqual([
            ...resetLog(p),
            'defer',
            ...stopLog(p),
            'flushDeferred',
            'undefer',
        ])
        expect(otherHold.keyRebase).toBe(false)
        expect(p.lastBox).toBeNull()
        expect(p.geometry).toBeNull()
        expect(p.keyChanged).toBe(true)
        expect(p.changed).toBe(false)
    })

    it('clears a previously changed resting record without opening a write boundary', () => {
        const f = fixture()
        const p = f.register()
        p.changed = true
        f.departures.resetKey(p)
        expect(f.log).toEqual(resetLog(p))
        expect(p.changed).toBe(false)
        expect(p.lastBox).toBeNull()
        expect(p.geometry).toBeNull()
    })

    it('nested success neither defers nor publishes nor undefer locally', () => {
        const f = fixture()
        const p = f.register()
        drive(p)
        f.state.nested = true
        f.departures.resetKey(p)
        expect(f.log).toEqual([...resetLog(p), ...stopLog(p)])
        expect(f.state.nested).toBe(true)
    })

    it('nested failure rethrows the identical sentinel without local abort or finally effects', () => {
        const f = fixture()
        const p = f.register()
        drive(p)
        const sentinel = new Error('nested')
        f.state.nested = true
        f.state.onCommit = () => {
            throw sentinel
        }
        expect(thrown(() => f.departures.resetKey(p))).toBe(sentinel)
        expect(f.log).toEqual([
            ...resetLog(p),
            ['discardFor', p.element],
            ['settle', p, true],
            'commit',
        ])
        expect(f.state.nested).toBe(true)
        expect(p.lastBox).toBe(box)
    })

    it('outer work failure aborts with the live frame and always undefer', () => {
        const f = fixture()
        const p = f.register()
        drive(p)
        const sentinel = new Error('outer')
        const nodes = [{ p } as FrameNode]
        f.state.onCommit = () => {
            f.state.nodes = nodes
            throw sentinel
        }
        f.departures.resetKey(p)
        expect(f.log).toEqual([
            ...resetLog(p),
            'defer',
            ['discardFor', p.element],
            ['settle', p, true],
            'commit',
            ['activeRunId', nodes],
            ['abort', sentinel, 41, [p]],
            'undefer',
        ])
        expect(f.state.nested).toBe(false)
        expect(p.lastBox).toBeNull()
        expect(p.geometry).toBeNull()
    })

    it('outer flushDeferred failure is caught before the decrement', () => {
        const f = fixture()
        const p = f.register()
        drive(p)
        const sentinel = new Error('flushDeferred')
        f.state.onFlush = () => {
            throw sentinel
        }
        f.departures.resetKey(p)
        expect(f.log).toEqual([
            ...resetLog(p),
            'defer',
            ...stopLog(p),
            'flushDeferred',
            ['activeRunId', f.state.nodes],
            ['abort', sentinel, 41, [p]],
            'undefer',
        ])
    })

    it('outer abort failure still undefer and propagates the abort sentinel', () => {
        const f = fixture()
        const p = f.register()
        drive(p)
        const work = new Error('work')
        const abort = new Error('abort')
        f.state.onCommit = () => {
            throw work
        }
        f.state.onAbort = () => {
            throw abort
        }
        expect(thrown(() => f.departures.resetKey(p))).toBe(abort)
        expect(f.log.slice(-3)).toEqual([
            ['activeRunId', f.state.nodes],
            ['abort', work, 41, [p]],
            'undefer',
        ])
        expect(f.state.nested).toBe(false)
    })

    it('defer failure is outside the try and undefer failure is outside the catch', () => {
        const f = fixture()
        const p = f.register()
        drive(p)
        const sentinel = new Error('boundary')
        f.state.onDefer = () => {
            throw sentinel
        }
        expect(thrown(() => f.departures.resetKey(p))).toBe(sentinel)
        expect(f.log).toEqual([...resetLog(p), 'defer'])
        f.log.length = 0
        f.state.onDefer = () => undefined
        f.state.onUndefer = () => {
            throw sentinel
        }
        expect(thrown(() => f.departures.resetKey(p))).toBe(sentinel)
        expect(f.log).toEqual([
            ...resetLog(p),
            'defer',
            ...stopLog(p),
            'flushDeferred',
            'undefer',
        ])
    })
})
