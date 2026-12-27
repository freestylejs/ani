// @vitest-environment jsdom

// §6.1, §7.6 (F-15): the owned-write check. A foreign write of a property
// layout reserves on a participant with a live track warns
// ANI_DEV_LAYOUT_OWNED_WRITE once per participant, by measurement only: a
// record's old value against the current one (explained by the write ledger),
// and layout's active declarations against its last applied write.
import { timing } from '@freestylejs/ani-core/adapter'
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    type MockInstance,
    vi,
} from 'vitest'
import { createManualClock } from '../../../core/src/testing/index'
import { linkPresence } from '../presence_link'
import { layoutRuntime } from '../runtime'
import { createLayoutGroup } from '../scope'
import type { LayoutGroup } from '../types'
import { createRectModel, type RectModel } from './rect_model'

const motion = { duration: 0.32, timing: timing.linear() }
const CODE = 'ANI_DEV_LAYOUT_OWNED_WRITE'

let model: RectModel
let warn: MockInstance<typeof console.warn>
const stops: (() => void)[] = []

beforeEach(() => {
    model = createRectModel()
    layoutRuntime.setMode('animate')
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    document.body.innerHTML = ''
})

afterEach(() => {
    for (const stop of stops.splice(0)) stop()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** The owned-write warnings printed so far. */
const owned = () =>
    warn.mock.calls.filter((call) => String(call[0]).startsWith(`[${CODE}]`))

async function microtasks(): Promise<void> {
    for (let i = 0; i < 6; i++) await Promise.resolve()
}

function element(x: number, y = 0, w = 80, h = 80): HTMLElement {
    const node = document.createElement('div')
    const host = document.createElement('section')
    host.append(node)
    document.body.append(host)
    model.place(node, { x, y, w, h })
    return node
}

function harness() {
    const mc = createManualClock()
    const group = createLayoutGroup({ clock: mc.clock, motion })
    stops.push(() => group.dispose())
    return { mc, group }
}

/** A participant moving from x = 0 to 200, two frames into its run. */
async function moving(): Promise<{
    mc: ReturnType<typeof createManualClock>
    group: LayoutGroup
    a: HTMLElement
}> {
    const { mc, group } = harness()
    const a = element(0)
    group.add(a, { radius: false })
    group.capture()
    await group.flush()
    await microtasks()
    group.capture()
    model.place(a, { x: 200, y: 0, w: 80, h: 80 })
    void group.flush()
    mc.frames(2)
    await microtasks()
    expect(a.style.translate).not.toBe('')
    return { mc, group, a }
}

describe('§7.6 the owned-write check', () => {
    it('a foreign write of a reserved declaration is reported at its delivery, with no later capture', async () => {
        const { a } = await moving()
        a.style.setProperty('translate', '5px 5px', 'important')
        await microtasks()
        expect(owned()).toHaveLength(1)
        const line = String(owned()[0]![0])
        expect(line).toContain('`translate`')
        // the measured fact: the declaration, its priority, layout's next step
        expect(line).toContain("at layout's own `!important` priority")
        expect(line).not.toMatch(/pose/)
    })

    it('a plain inline replacement is the author’s (§6): taken in by the run, silent', async () => {
        const { mc, group, a } = await moving()
        // a re-render setting a new authored translate: plain priority
        a.style.setProperty('translate', '6px 0px')
        await microtasks()
        mc.frames(1)
        await microtasks()
        group.capture()
        void group.flush()
        await microtasks()
        // a removal is the author's too
        a.style.removeProperty('scale')
        await microtasks()
        mc.frames(1)
        await microtasks()
        expect(owned()).toHaveLength(0)
        // the same declaration changed at layout's priority is not the author's
        a.style.setProperty('translate', '7px 0px', 'important')
        await microtasks()
        expect(owned()).toHaveLength(1)
    })

    it('is printed once per participant', async () => {
        const { mc, a } = await moving()
        a.style.setProperty('translate', '5px 5px', 'important')
        await microtasks()
        mc.frames(1)
        a.style.setProperty('scale', '2', 'important')
        await microtasks()
        expect(owned()).toHaveLength(1)
    })

    it('a covered foreign write between a capture and its flush is reported at that flush', async () => {
        const { group, a } = await moving()
        group.capture()
        // the capture is open: the observer's delivery is covered by it
        a.style.setProperty('translate', '9px 0px', 'important')
        const run = group.flush()
        expect(owned()).toHaveLength(1)
        await microtasks()
        expect(owned()).toHaveLength(1)
        void run
    })

    it('foreign then layout in one batch: layout restores its value, no warning', async () => {
        const { mc, a } = await moving()
        a.style.setProperty('translate', '5px 5px', 'important')
        mc.frames(1) // layout's next write, same task, before delivery
        await microtasks()
        expect(owned()).toHaveLength(0)
    })

    it('layout then foreign in one batch: the remaining difference is reported by verification', async () => {
        const { mc, a } = await moving()
        mc.frames(1) // layout writes: the ledger names translate
        a.style.setProperty('translate', '5px 5px', 'important')
        await microtasks()
        expect(owned()).toHaveLength(1)
    })

    it('Ani-only batches and an unchanged re-render are silent', async () => {
        const { mc, a } = await moving()
        mc.frames(3)
        await microtasks()
        // a re-render writing the same declarations produces a record, not a change
        a.setAttribute('style', a.getAttribute('style') ?? '')
        await microtasks()
        expect(owned()).toHaveLength(0)
    })

    it('engine-owned properties are never reserved: transform, opacity, filter, custom properties', async () => {
        const { mc, a } = await moving()
        a.style.transform = 'translateX(4px) scale(1.1)'
        a.style.opacity = '0.5'
        a.style.filter = 'blur(2px)'
        a.style.setProperty('--glow', '1')
        await microtasks()
        mc.frames(1)
        await microtasks()
        expect(owned()).toHaveLength(0)
    })

    it('a held participant is included', async () => {
        const { mc, group } = harness()
        const a = element(0)
        group.add(a, { radius: false })
        group.capture()
        await group.flush()
        const handle = group.take(a)
        handle.move({ x: 40, y: 10 })
        mc.frames(1)
        await microtasks()
        expect(a.style.translate).not.toBe('')
        a.style.setProperty('translate', '1px 1px', 'important')
        await microtasks()
        expect(owned()).toHaveLength(1)
        handle.cancel()
    })

    it('a reservation ends with the track: after the settle a write is the author’s own', async () => {
        const { mc, a } = await moving()
        mc.frames(40)
        await microtasks()
        expect(a.style.translate).toBe('')
        a.style.setProperty('translate', '3px 3px', 'important')
        await microtasks()
        expect(owned()).toHaveLength(0)
    })

    it('presence opacity is reserved only on a live track: settled, it is the author’s', async () => {
        const { mc, a } = await moving()
        mc.frames(40)
        await microtasks()
        stops.push(
            linkPresence(a, {
                exiting: false,
                opacity: true,
                hold: () => undefined,
            })
        )
        a.style.opacity = '0.4'
        await microtasks()
        expect(owned()).toHaveLength(0)
    })

    it('a corner radius is reserved only while radius is on', async () => {
        const { mc, a } = await moving() // radius: false
        a.style.borderRadius = '12px'
        await microtasks()
        mc.frames(1)
        await microtasks()
        expect(owned()).toHaveLength(0)
    })

    it('presence-only opacity: Ani writes are silent, a foreign write is reported by the record', async () => {
        const { mc, a } = await moving()
        stops.push(
            linkPresence(a, {
                exiting: false,
                opacity: true,
                hold: () => undefined,
            })
        )
        mc.frames(1)
        await microtasks()
        expect(owned()).toHaveLength(0)
        a.style.opacity = '0.25'
        await microtasks()
        expect(owned()).toHaveLength(1)
        const line = String(owned()[0]![0])
        expect(line).toContain('`opacity`')
        expect(line).toContain('while presence animates it')
        expect(line).not.toMatch(/!important|pose/)
    })

    it('a covered presence-opacity write is reported at the flush: only its record shows it', async () => {
        const { group, a } = await moving()
        stops.push(
            linkPresence(a, {
                exiting: false,
                opacity: true,
                hold: () => undefined,
            })
        )
        group.capture()
        a.style.opacity = '0.3'
        void group.flush()
        expect(owned()).toHaveLength(1)
    })

    it('a foreign inert removal on a held crossfade follower is reported at delivery', async () => {
        const { mc, group } = harness()
        const card = element(20, 20)
        let exiting = false
        stops.push(
            group.add(card, { layoutId: 'shared', radius: false }),
            linkPresence(card, {
                get exiting() {
                    return exiting
                },
                opacity: false,
                hold: () => undefined,
            })
        )
        group.capture()
        await group.flush()
        exiting = true
        group.capture()
        const detail = element(360, 40, 300, 200)
        stops.push(group.add(detail, { layoutId: 'shared', radius: false }))
        void group.flush()
        mc.frames(2)
        await microtasks()
        expect(card.getAttribute('inert')).toBe('')
        expect(owned()).toHaveLength(0)
        card.removeAttribute('inert')
        await microtasks()
        expect(card.hasAttribute('inert')).toBe(false)
        expect(owned()).toHaveLength(1)
        const line = String(owned()[0]![0])
        expect(line).toContain('`inert` attribute')
        expect(line).toContain(
            'While the attribute is present, the follower cannot be focused or clicked'
        )
        expect(line).not.toMatch(/pose|!important/)
    })

    it('a same-value inert record is silent', async () => {
        const { mc, group } = harness()
        const card = element(20, 20)
        let exiting = false
        stops.push(
            group.add(card, { layoutId: 'shared', radius: false }),
            linkPresence(card, {
                get exiting() {
                    return exiting
                },
                opacity: false,
                hold: () => undefined,
            })
        )
        group.capture()
        await group.flush()
        exiting = true
        group.capture()
        const detail = element(360, 40, 300, 200)
        stops.push(group.add(detail, { layoutId: 'shared', radius: false }))
        void group.flush()
        mc.frames(2)
        await microtasks()
        card.setAttribute('inert', '')
        await microtasks()
        expect(owned()).toHaveLength(0)
    })

    it('counts nothing in stats', async () => {
        const { group, a } = await moving()
        const before = { ...group.stats }
        a.style.setProperty('translate', '5px 5px', 'important')
        await microtasks()
        expect(owned()).toHaveLength(1)
        expect({ ...group.stats }).toEqual(before)
    })
})
