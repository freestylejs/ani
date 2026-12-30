import { describe, expect, it } from 'vitest'
import { Participants } from '../../scope/ledger/participants'
import type { Participant } from '../../scope/model'

const noop = () => undefined

function doc(url: string): Document {
    return { URL: url } as Document
}

function element(ownerDocument: Document, isConnected = true): HTMLElement {
    return { ownerDocument, isConnected } as HTMLElement
}

function register(registry: Participants, el: HTMLElement): Participant {
    registry.assertDocument(el)
    registry.claim(el)
    return registry.get(el) ?? registry.register(el, { layout: true })
}

describe('scope/participants', () => {
    it('claims each element for one scope, releases only its own claim, and does not bind a refused scope', () => {
        const a = new Participants()
        const b = new Participants()
        const el = element(doc('https://a.test/'))
        const p = register(a, el)

        expect(() => register(b, el)).toThrowError(
            expect.objectContaining({
                code: 'ANI_INVALID_OPTIONS',
                message:
                    '[ANI_INVALID_OPTIONS] [ani-layout] the element is already registered in another layout group; one element belongs to one live group at a time.',
            })
        )
        expect(b.document).toBeNull()
        expect(b.sequence).toBe(0)
        expect(b.size).toBe(0)
        a.remove(p)
        expect(p.removed).toBe(true)
        expect(a.has(el)).toBe(false)
        expect(() => register(b, el)).toThrow(TypeError)
        a.releaseClaim(el)
        const next = register(b, el)
        a.releaseClaim(el)
        expect(() => register(a, el)).toThrow(TypeError)
        expect(b.get(el)).toBe(next)
        b.releaseAll(noop)
    })

    it('adopts the first document and keeps it after the last participant leaves', () => {
        const a = new Participants()
        const first = doc('https://a.test/')
        const foreign = element(doc('https://b.test/'))
        expect(a.document).toBeNull()
        a.assertDocument(foreign)
        expect(a.document).toBeNull()
        const p = register(a, element(first))
        expect(a.document).toBe(first)
        a.remove(p)
        a.releaseClaim(p.element)

        expect(() => a.assertDocument(foreign)).toThrowError(
            expect.objectContaining({
                code: 'ANI_INVALID_OPTIONS',
                message:
                    '[ANI_INVALID_OPTIONS] [ani-layout] element belongs to another document (https://b.test/); this layout group is bound to https://a.test/.',
            })
        )
        expect(a.document).toBe(first)
        expect(a.size).toBe(0)
    })

    it('keeps the first document when claim is called with another document', () => {
        const a = new Participants()
        const first = doc('https://a.test/')
        const foreign = doc('https://b.test/')
        a.claim(element(first))
        a.claim(element(foreign))
        expect(a.document).toBe(first)
        expect(a.size).toBe(0)
        expect(a.sequence).toBe(0)
    })

    it('preserves registration order, keeps an existing record, and filters only by current connectivity', () => {
        const a = new Participants()
        const document = doc('')
        const first = element(document)
        const second = element(document, false)
        const p = register(a, first)
        const q = register(a, second)
        a.claim(first)
        expect(a.get(first)).toBe(p)
        expect([p.order, q.order, a.sequence]).toEqual([1, 2, 2])
        expect([...a.values()]).toEqual([p, q])
        expect([...a.keys()]).toEqual([first, second])
        expect(a.connected()).toEqual([p])
        a.remove(p)
        a.releaseClaim(first)
        const r = register(a, first)
        expect(r.order).toBe(3)
        expect([...a.values()]).toEqual([q, r])
        expect(a.connected()).toEqual([r])
        a.releaseAll(noop)
    })

    it('closes before releasing claims in registry order', () => {
        const a = new Participants()
        const b = new Participants()
        const document = doc('')
        const p = register(a, element(document))
        const q = register(a, element(document))
        a.close()
        expect(a.closed).toBe(true)
        const dropped: Participant[] = []
        a.releaseAll((participant) => {
            expect(participant.removed).toBe(true)
            expect(a.has(participant.element)).toBe(true)
            expect(register(b, participant.element).order).toBe(
                dropped.length + 1
            )
            dropped.push(participant)
        })
        expect(dropped).toEqual([p, q])
        expect(a.size).toBe(0)
        expect(a.sequence).toBe(2)
        expect(a.document).toBe(document)
        b.releaseAll(noop)

        const closed = new Participants()
        closed.close()
        expect(closed.closed).toBe(true)
        expect(closed.document).toBeNull()
    })
})
