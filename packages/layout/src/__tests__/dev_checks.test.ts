// @vitest-environment jsdom

// The development checks' logic (ARCHITECTURE §7.5): coverage, the Ani-owned
// write ledger, hold exclusion, dedup and the Q-C walks. jsdom has no layout,
// so the boxes come from an injected reader; real geometry is certified by the
// browser rows (tests/browser/cases/fp_corpus.ts).
import { noteOwnedWrite } from '@freestylejs/ani-core/adapter'
import { afterEach, describe, expect, it } from 'vitest'
import { createLayoutDevChecks, type DevIO } from '../dev'
import { nonTranslating } from '../dev/geometry'
import type { DevStyle, LayoutBox } from '../dev/io'

const flushMicrotasks = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve()
}

interface Harness {
    readonly checks: ReturnType<typeof createLayoutDevChecks>
    readonly warnings: { code: string; subject: object; message: string }[]
    readonly boxes: Map<HTMLElement, LayoutBox>
    readonly styles: Map<Element, Partial<DevStyle>>
    participants: HTMLElement[]
    held: HTMLElement[]
    captureOpen: boolean
    /** A capture's read phase, then a flush's (with no change between). */
    flush(): void
}

const NONE: DevStyle = {
    transform: 'none',
    scale: 'none',
    rotate: 'none',
    position: 'static',
}

let host: HTMLElement | null = null
afterEach(() => {
    host?.remove()
    host = null
})

function harness(): Harness {
    const boxes = new Map<HTMLElement, LayoutBox>()
    const styles = new Map<Element, Partial<DevStyle>>()
    const io: DevIO = {
        Observer: MutationObserver,
        position: (element) => {
            const box = boxes.get(element) ?? { x: 0, y: 0, w: 0, h: 0 }
            return [box.x, box.y]
        },
        size: (element) => {
            const box = boxes.get(element) ?? { x: 0, y: 0, w: 0, h: 0 }
            return [box.w, box.h]
        },
        style: (element) => ({ ...NONE, ...styles.get(element) }),
    }
    const h: Harness = {
        warnings: [],
        boxes,
        styles,
        participants: [],
        held: [],
        captureOpen: false,
        checks: null as unknown as Harness['checks'],
        flush() {
            const list = h.participants.map((element) => ({ element }))
            h.captureOpen = true
            h.checks.captureRead(list)
            h.captureOpen = false
            h.checks.flushStart()
            h.checks.flushRead(list)
        },
    }
    ;(h as { checks: Harness['checks'] }).checks = createLayoutDevChecks(
        {
            participants: () => h.participants.map((element) => ({ element })),
            isParticipant: (element) =>
                h.participants.includes(element as HTMLElement),
            heldElements: () => h.held,
            captureOpen: () => h.captureOpen,
            warn: (code, subject, message) =>
                h.warnings.push({ code, subject, message }),
        },
        io
    )
    return h
}

/** A list of `ids` under a fresh host, each a participant 40 px tall. */
function list(h: Harness, ids: string[]): HTMLElement[] {
    host = document.createElement('div')
    const ul = document.createElement('ul')
    host.append(ul)
    document.body.append(host)
    const items = ids.map((id, i) => {
        const li = document.createElement('li')
        li.dataset.id = id
        ul.append(li)
        h.boxes.set(li, { x: 0, y: i * 40, w: 100, h: 40 })
        h.checks.added(li)
        return li
    })
    h.participants = items
    h.flush()
    return items
}

const uncaptured = (h: Harness) =>
    h.warnings.filter((w) => w.code === 'ANI_DEV_LAYOUT_UNCAPTURED')

describe('UncapturedChangeCheck (§7.5)', () => {
    it('warns once per moved participant for an uncovered change, naming useLayoutTrigger() first', async () => {
        const h = harness()
        const [a, b] = list(h, ['a', 'b'])
        a!.className = 'tall'
        h.boxes.set(a!, { x: 0, y: 0, w: 100, h: 90 })
        h.boxes.set(b!, { x: 0, y: 90, w: 100, h: 40 })
        await flushMicrotasks()
        expect(uncaptured(h).map((w) => w.subject)).toEqual([a, b])
        const message = uncaptured(h)[0]!.message
        expect(message).toContain(
            '(li.tall) moved 0, 0 px and resized 0 × 50 px'
        )
        expect(message.indexOf('useLayoutTrigger()')).toBeLessThan(
            message.indexOf('useLayoutGroup().update(fn)')
        )
        // re-baselined: a change that moves nothing further is silent
        a!.className = 'tall again'
        await flushMicrotasks()
        expect(uncaptured(h)).toHaveLength(2)
        h.checks.dispose()
    })

    it('a change that moves no box is measured and silent', async () => {
        const h = harness()
        const [a] = list(h, ['a'])
        a!.style.setProperty('--progress', '0.5')
        a!.textContent = 'tick'
        await flushMicrotasks()
        expect(h.warnings).toEqual([])
        h.checks.dispose()
    })

    it('a change before a capture is uncovered; one between capture and flush is covered', async () => {
        const h = harness()
        const [a] = list(h, ['a'])
        const list_ = () => h.participants.map((element) => ({ element }))
        // between capture and flush: covered
        h.captureOpen = true
        h.checks.captureRead(list_())
        a!.className = 'wide'
        h.boxes.set(a!, { x: 0, y: 0, w: 300, h: 40 })
        await flushMicrotasks()
        h.captureOpen = false
        h.checks.flushStart()
        h.checks.flushRead(list_())
        expect(h.warnings).toEqual([])
        // before the capture, in the same task: taken at the capture
        a!.className = ''
        h.boxes.set(a!, { x: 0, y: 0, w: 100, h: 40 })
        h.captureOpen = true
        h.checks.captureRead(list_())
        expect(uncaptured(h)).toHaveLength(1)
        h.checks.dispose()
    })

    it("Ani's own paint writes are never measured; a layout-affecting one re-baselines silently", async () => {
        const h = harness()
        const [a, b] = list(h, ['a', 'b'])
        let measured = 0
        const size = h.boxes.get.bind(h.boxes)
        h.boxes.get = (element) => {
            measured += 1
            return size(element)
        }
        a!.style.transform = 'translateX(4px)'
        noteOwnedWrite(a!, 'transform')
        a!.style.opacity = '0.5'
        noteOwnedWrite(a!, 'opacity')
        await flushMicrotasks()
        expect(measured).toBe(0)
        // an Ani follower grows a's width: b moves, silently re-baselined
        a!.style.width = '200px'
        noteOwnedWrite(a!, 'width')
        h.boxes.set(a!, { x: 0, y: 0, w: 200, h: 40 })
        h.boxes.set(b!, { x: 200, y: 0, w: 100, h: 40 })
        await flushMicrotasks()
        expect(measured).toBeGreaterThan(0)
        expect(h.warnings).toEqual([])
        // the author's own write on the same element still counts
        a!.style.height = '60px'
        h.boxes.set(a!, { x: 0, y: 0, w: 200, h: 60 })
        await flushMicrotasks()
        expect(uncaptured(h).map((w) => w.subject)).toEqual([a])
        h.checks.dispose()
    })

    it('the ledger outlives its write only until the observers have seen it', async () => {
        const h = harness()
        const [a] = list(h, ['a'])
        a!.style.width = '200px'
        noteOwnedWrite(a!, 'width')
        await flushMicrotasks()
        // a later author write of the same property is the author's
        a!.style.width = '300px'
        h.boxes.set(a!, { x: 0, y: 0, w: 300, h: 40 })
        await flushMicrotasks()
        expect(uncaptured(h)).toHaveLength(1)
        h.checks.dispose()
    })

    it('a held element and its subtree are excluded; after release it is re-baselined, not warned', async () => {
        const h = harness()
        const [a, b] = list(h, ['a', 'b'])
        h.held = [a!]
        a!.style.width = '80%'
        h.boxes.set(a!, { x: 0, y: 0, w: 80, h: 40 })
        await flushMicrotasks()
        expect(h.warnings).toEqual([])
        // its sibling is not held
        b!.style.width = '50%'
        h.boxes.set(b!, { x: 0, y: 40, w: 50, h: 40 })
        await flushMicrotasks()
        expect(uncaptured(h).map((w) => w.subject)).toEqual([b])
        // released: its gesture-made box is its new baseline
        h.held = []
        b!.className = 'x'
        await flushMicrotasks()
        expect(uncaptured(h).map((w) => w.subject)).toEqual([b])
        a!.className = 'y'
        h.boxes.set(a!, { x: 0, y: 0, w: 120, h: 40 })
        await flushMicrotasks()
        expect(uncaptured(h).map((w) => w.subject)).toEqual([b, a])
        h.checks.dispose()
    })

    it('CP1-J-001: a hold whose batch holds only its own records still re-baselines its participant', async () => {
        const h = harness()
        const [a] = list(h, ['a'])
        h.held = [a!]
        // the hold re-lays a out; the batch has no other record to evaluate
        a!.style.width = '200px'
        h.boxes.set(a!, { x: 0, y: 0, w: 200, h: 40 })
        await flushMicrotasks()
        expect(h.warnings).toEqual([])
        // released: a paint-only change measures a, whose hold-made box is
        // its new baseline
        h.held = []
        a!.style.color = 'red'
        await flushMicrotasks()
        expect(h.warnings).toEqual([])
        // a genuine uncaptured layout change after that warns, once
        a!.className = 'wide'
        h.boxes.set(a!, { x: 0, y: 0, w: 300, h: 40 })
        await flushMicrotasks()
        expect(uncaptured(h).map((w) => w.subject)).toEqual([a])
        a!.style.color = 'blue'
        await flushMicrotasks()
        expect(uncaptured(h)).toHaveLength(1)
        h.checks.dispose()
    })

    it('CP1-J-001: a participant inside a held element re-baselines after the hold, then warns for a genuine miss', async () => {
        const h = harness()
        const [a] = list(h, ['a'])
        const c = document.createElement('span')
        a!.append(c)
        h.boxes.set(c, { x: 0, y: 0, w: 20, h: 20 })
        h.checks.added(c)
        h.participants = [a!, c]
        h.flush()
        h.held = [a!]
        // the held subtree re-lays out: only held records in the batch
        c.style.width = '60px'
        h.boxes.set(c, { x: 0, y: 0, w: 60, h: 20 })
        await flushMicrotasks()
        expect(h.warnings).toEqual([])
        h.held = []
        c.style.color = 'red'
        await flushMicrotasks()
        expect(h.warnings).toEqual([])
        c.className = 'wide'
        h.boxes.set(c, { x: 0, y: 0, w: 90, h: 20 })
        await flushMicrotasks()
        expect(uncaptured(h).map((w) => w.subject)).toEqual([c])
        h.checks.dispose()
    })

    it('a participant in a shadow root is observed through its ShadowRoot parent', async () => {
        const h = harness()
        host = document.createElement('div')
        document.body.append(host)
        const root = host.attachShadow({ mode: 'closed' })
        const item = document.createElement('div')
        root.append(item)
        h.boxes.set(item, { x: 0, y: 0, w: 10, h: 10 })
        h.participants = [item]
        h.flush()
        item.append('grown')
        h.boxes.set(item, { x: 0, y: 0, w: 50, h: 10 })
        await flushMicrotasks()
        expect(uncaptured(h).map((w) => w.subject)).toEqual([item])
        h.checks.dispose()
    })

    it('a removed participant is forgotten, and dispose stops observing', async () => {
        const h = harness()
        const [a] = list(h, ['a'])
        h.checks.removed(a!)
        a!.className = 'x'
        h.boxes.set(a!, { x: 0, y: 0, w: 300, h: 40 })
        await flushMicrotasks()
        expect(h.warnings).toEqual([])
        h.checks.dispose()
        h.participants = []
        a!.className = 'y'
        await flushMicrotasks()
        expect(h.warnings).toEqual([])
    })
})

describe('GeometryChecks (§4.2, §4.6, Q-C)', () => {
    it('classifies a computed transform as translating or not', () => {
        const style = (s: Partial<DevStyle>) => ({ ...NONE, ...s })
        expect(nonTranslating(style({}))).toBeNull()
        expect(
            nonTranslating(style({ transform: 'matrix(1, 0, 0, 1, 10, 20)' }))
        ).toBeNull()
        expect(
            nonTranslating(
                style({
                    transform:
                        'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 6, 7, 1)',
                })
            )
        ).toBeNull()
        expect(
            nonTranslating(style({ transform: 'matrix(2, 0, 0, 2, 0, 0)' }))
        ).toBe('matrix(2, 0, 0, 2, 0, 0)')
        expect(nonTranslating(style({ scale: '0.5' }))).toBe('scale: 0.5')
        expect(nonTranslating(style({ rotate: '45deg' }))).toBe('rotate: 45deg')
        expect(nonTranslating(style({ rotate: '0deg', scale: '1' }))).toBeNull()
        expect(nonTranslating(style({ scale: '', rotate: '' }))).toBeNull()
    })

    it('records at add, evaluates in the next read phase, once per participant', () => {
        const h = harness()
        host = document.createElement('div')
        const scaled = document.createElement('section')
        const item = document.createElement('div')
        const fixed = document.createElement('span')
        item.append(fixed)
        scaled.append(item)
        host.append(scaled)
        document.body.append(host)
        h.styles.set(scaled, { transform: 'matrix(0.5, 0, 0, 0.5, 0, 0)' })
        h.styles.set(fixed, { position: 'fixed' })
        h.participants = [item]
        h.checks.added(item)
        // nothing is read at add
        expect(h.warnings).toEqual([])
        h.flush()
        expect(h.warnings.map((w) => [w.code, w.subject])).toEqual([
            ['ANI_DEV_LAYOUT_ANCESTOR_TRANSFORM', item],
            ['ANI_DEV_LAYOUT_FIXED_DESCENDANT', item],
        ])
        expect(h.warnings[0]!.message).toContain('(section)')
        expect(h.warnings[1]!.message).toContain('(span)')
        h.checks.dispose()
    })

    it('walks the ancestors again at the first flush, and stops at a participant ancestor', () => {
        const h = harness()
        host = document.createElement('div')
        const outer = document.createElement('div')
        const middle = document.createElement('div')
        const inner = document.createElement('div')
        middle.append(inner)
        outer.append(middle)
        host.append(outer)
        document.body.append(host)
        h.participants = [outer, inner]
        h.checks.added(outer)
        h.checks.added(inner)
        h.checks.captureRead(h.participants.map((element) => ({ element })))
        expect(h.warnings).toEqual([])
        // the transform appears after add, before the first flush
        h.styles.set(middle, { rotate: '10deg' })
        h.styles.set(host, { scale: '2' })
        h.checks.flushStart()
        h.checks.flushRead(h.participants.map((element) => ({ element })))
        // inner's walk ends at `outer`; outer's reaches the scaled host
        expect(
            h.warnings.map((w) => [w.subject, w.message.slice(0, 60)])
        ).toEqual([
            [outer, expect.stringContaining('(div)')],
            [inner, expect.stringContaining('(div)')],
        ])
        h.checks.dispose()
    })
})
