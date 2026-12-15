// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { Promotion } from '../../scope/drive/promotion'
import type { Drive } from '../../scope/model'
import { drive, participant } from './fixtures'

/** The `will-change` authority (§6 promote), each branch on its own. */

function setup(options: { promote?: boolean }, waapi = false, inline = '') {
    const element = document.createElement('div')
    if (inline) element.style.setProperty('will-change', inline)
    const p = participant(element, 0, { options })
    const writes = { writeValue: vi.fn(), queueRestore: vi.fn() }
    return { p, writes, promotion: new Promotion({ waapi }, writes) }
}

describe('Promotion', () => {
    it('wants will-change only with promote, the raf engine, no inline value and not yet owned', () => {
        expect(setup({}).promotion.wants(setup({}).p, null)).toBe(false)
        const on = setup({ promote: true })
        expect(on.promotion.wants(on.p, null)).toBe(true)
        const waapi = setup({ promote: true }, true)
        expect(waapi.promotion.wants(waapi.p, null)).toBe(false)
        const authored = setup({ promote: true }, false, 'opacity')
        expect(authored.promotion.wants(authored.p, null)).toBe(false)
        const owned: Drive = drive('track', {
            saved: new Map([['will-change', ['', '']]]),
        })
        expect(on.promotion.wants(on.p, owned)).toBe(false)
    })

    it('writes the hint while it owns an empty declaration, and nothing for an undriven property', () => {
        const { p, writes, promotion } = setup({ promote: true })
        const d = drive('track', {
            saved: new Map([['will-change', ['', '']]]),
        })
        promotion.write(p, d)
        expect(writes.writeValue).toHaveBeenCalledWith(
            p.element,
            d,
            'will-change',
            'translate, scale'
        )
        const none = drive('track', { saved: new Map() })
        writes.writeValue.mockClear()
        promotion.write(p, none)
        expect(writes.writeValue).not.toHaveBeenCalled()
    })

    it("stops writing once another writer's value was taken in as authored", () => {
        const { p, writes, promotion } = setup({ promote: true })
        const d = drive('track', {
            saved: new Map([['will-change', ['transform', '']]]),
        })
        promotion.write(p, d)
        expect(writes.writeValue).not.toHaveBeenCalled()
        expect(writes.queueRestore).not.toHaveBeenCalled()
    })

    it('gives the declaration back at once when promote is turned off mid-run', () => {
        const { p, writes, promotion } = setup({ promote: false })
        const d = drive('track', {
            saved: new Map([['will-change', ['', '']]]),
            written: new Map([['will-change', 'translate, scale']]),
        })
        promotion.write(p, d)
        expect(writes.queueRestore).toHaveBeenCalledWith(p.element, d, [
            'will-change',
        ])
        expect(d.saved.has('will-change')).toBe(false)
        expect(d.written.has('will-change')).toBe(false)
        expect(writes.writeValue).not.toHaveBeenCalled()
    })
})
