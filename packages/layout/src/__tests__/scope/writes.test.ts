import { describe, expect, it } from 'vitest'
import type { Saved, SavedInert } from '../../dom'
import { OwnedWrites } from '../../scope/ledger/writes'
import type { Drive, Participant, Write } from '../../scope/model'

function fakeDrive(saved: Saved = new Map()): Drive {
    return { saved, written: new Map(), inert: null } as Drive
}

function fakeElement(inert: string | null = null): HTMLElement {
    const attributes = new Map<string, string>()
    if (inert !== null) attributes.set('inert', inert)
    return {
        isConnected: true,
        hasAttribute: (name: string) => attributes.has(name),
        getAttribute: (name: string) => attributes.get(name) ?? null,
        setAttribute: (name: string, value: string) =>
            attributes.set(name, value),
        removeAttribute: (name: string) => attributes.delete(name),
    } as unknown as HTMLElement
}

function fixture(
    options: {
        readonly adopt?: (saved: Saved) => boolean
        readonly saveInert?: (element: Element) => SavedInert
        readonly throwStyle?: string
        readonly throwAttribute?: HTMLElement
    } = {}
) {
    const events: string[] = []
    const targets: Element[] = []
    const savedInert: SavedInert[] = []
    let fault = false
    const writes = new OwnedWrites(
        {
            adoptAuthored: (_element, saved) => {
                events.push('adopt')
                return options.adopt?.(saved) ?? false
            },
            put: (element, property, value, priority) => {
                targets.push(element)
                events.push(`style:${property}:${value}:${priority}`)
                if (property === options.throwStyle)
                    throw new Error('style write')
            },
            putAttribute: (element, name, value) => {
                targets.push(element)
                events.push(`attr:${name}:${String(value)}`)
                if (element === options.throwAttribute)
                    throw new Error('attribute write')
                if (value === null) element.removeAttribute(name)
                else element.setAttribute(name, value)
            },
            saveInert: (element) => {
                const value = element.getAttribute('inert')
                const saved = options.saveInert?.(element) ?? {
                    present: value !== null,
                    value,
                }
                savedInert.push(saved)
                return saved
            },
        },
        {
            at: (point) => {
                events.push(`fault:${point}`)
                if (fault) throw new Error('write fault')
            },
        }
    )
    return {
        writes,
        events,
        targets,
        savedInert,
        fault: (enabled: boolean) => {
            fault = enabled
        },
    }
}

// Observe only the synchronous commit's record pushes. No pool accessor in
// production, and restore the built-in before assertions or other work.
function pooledByCommit(writes: OwnedWrites): Write[] {
    const records: Write[] = []
    const push = Array.prototype.push
    Array.prototype.push = function (...items: unknown[]): number {
        for (const item of items) {
            if (
                typeof item === 'object' &&
                item !== null &&
                'property' in item &&
                'element' in item
            ) {
                records[records.length] = item as Write
            }
        }
        return push.apply(this, items)
    }
    try {
        writes.commit()
    } finally {
        Array.prototype.push = push
    }
    return records
}

describe('OwnedWrites', () => {
    it('queues changed values, then commits fault first, attributes before styles in order', () => {
        const { events, writes } = fixture()
        const element = fakeElement()
        const drive = fakeDrive()

        writes.writeValue(element, drive, 'translate', '1px 2px')
        writes.writeValue(element, drive, 'translate', '1px 2px')
        writes.writeValue(element, drive, 'scale', '2')
        writes.ownInert({ element } as Participant, drive)

        expect(events).toEqual([])
        writes.commit()
        expect(events).toEqual([
            'fault:write',
            'attr:inert:',
            'style:translate:1px 2px:important',
            'style:scale:2:important',
        ])
    })

    it('adopts the latest authored declarations before queuing a filtered exact restore', () => {
        const { writes, events } = fixture({
            adopt: (saved) => {
                saved.set('translate', ['3px 4px', ''])
                return true
            },
        })
        const element = fakeElement()
        const saved: Saved = new Map([
            ['translate', ['1px 2px', 'important']],
            ['scale', ['2', 'important']],
            ['opacity', ['', '']],
        ])

        writes.queueRestore(element, fakeDrive(saved), ['translate', 'opacity'])
        expect(events).toEqual(['adopt'])
        writes.commit()
        expect(events).toEqual([
            'adopt',
            'fault:write',
            'style:translate:3px 4px:',
            'style:opacity::',
        ])
    })

    it('release replaces the pending owned inert set with the authored absence', () => {
        const { writes, events } = fixture()
        const element = fakeElement()
        const drive = fakeDrive()

        writes.ownInert({ element } as Participant, drive)
        expect(drive.inert).toEqual({ present: false, value: null })
        writes.releaseInert(element, drive)
        expect(drive.inert).toBeNull()
        writes.commit()

        expect(events).toEqual(['fault:write', 'attr:inert:null'])
        expect(element.hasAttribute('inert')).toBe(false)
    })

    it('keeps an authored inert value byte-exact and does not rewrite it on own', () => {
        const { writes, events } = fixture()
        const element = fakeElement('  authored  ')
        const drive = fakeDrive()

        writes.ownInert({ element } as Participant, drive)
        writes.commit()
        expect(events).toEqual(['fault:write'])
        writes.releaseInert(element, drive)
        writes.commit()

        expect(events).toEqual([
            'fault:write',
            'fault:write',
            'attr:inert:  authored  ',
        ])
        expect(element.getAttribute('inert')).toBe('  authored  ')
    })

    it('re-own before the restore commits keeps the first authored record', () => {
        const { writes, savedInert } = fixture()
        const element = fakeElement()
        const participant = { element } as Participant
        const first = fakeDrive()
        const second = fakeDrive()

        writes.ownInert(participant, first)
        writes.commit()
        expect(element.getAttribute('inert')).toBe('')
        writes.releaseInert(element, first)
        writes.ownInert(participant, second)

        expect(savedInert).toHaveLength(1)
        expect(second.inert).toBe(savedInert[0])
        writes.commit()
        expect(element.hasAttribute('inert')).toBe(false)
        writes.releaseInert(element, second)
        writes.commit()
        expect(element.hasAttribute('inert')).toBe(false)
    })

    it('skips ownership for focus-averted elements and releases an owned inert instead of reasserting it', () => {
        const { writes, events, savedInert } = fixture()
        const element = fakeElement()
        const participant = { element } as Participant
        const drive = fakeDrive()
        const focused = new Set<Element>([element])

        writes.avertFocus(focused)
        writes.ownInert(participant, drive)
        expect(drive.inert).toBeNull()
        expect(savedInert).toEqual([])
        writes.avertFocus(null)
        writes.ownInert(participant, drive)
        writes.commit()
        element.removeAttribute('inert')
        writes.assertInert(element, drive)
        writes.commit()
        expect(element.getAttribute('inert')).toBe('')
        writes.avertFocus(focused)
        writes.assertInert(element, drive)
        writes.commit()

        expect(events).toEqual([
            'fault:write',
            'attr:inert:',
            'fault:write',
            'attr:inert:',
            'fault:write',
            'attr:inert:null',
        ])
        expect(drive.inert).toBeNull()
        expect(element.hasAttribute('inert')).toBe(false)
    })

    it('bounds the pool at 1024 element-free records and reuses its last record', () => {
        const { writes } = fixture()
        const element = fakeElement()
        const drive = fakeDrive()
        for (let i = 0; i < 1030; i++) {
            writes.writeValue(element, drive, 'translate', String(i))
        }
        const first = pooledByCommit(writes)
        expect(first).toHaveLength(1024)
        expect(new Set(first).size).toBe(1024)
        expect(first.every((record) => record.element === null)).toBe(true)

        writes.writeValue(element, drive, 'translate', 'again')
        const second = pooledByCommit(writes)
        expect(second).toHaveLength(1)
        expect(second[0]).toBe(first.at(-1))
        expect(second[0]!.element).toBeNull()
    })

    it('discards both queues for one element without disturbing the others, or discards the entire batch', () => {
        const { writes, events } = fixture()
        const first = fakeElement()
        const second = fakeElement()
        const a = fakeDrive()
        const b = fakeDrive()
        writes.writeValue(first, a, 'scale', '3')
        writes.writeValue(second, b, 'opacity', '0')
        writes.ownInert({ element: first } as Participant, a)
        writes.ownInert({ element: second } as Participant, b)

        writes.discardFor(first)
        writes.commit()
        expect(events).toEqual([
            'fault:write',
            'attr:inert:',
            'style:opacity:0:important',
        ])
        expect(first.hasAttribute('inert')).toBe(false)
        expect(second.hasAttribute('inert')).toBe(true)

        writes.writeValue(first, a, 'scale', '4')
        writes.releaseInert(second, b)
        writes.discardPending()
        writes.commit()
        expect(events.at(-1)).toBe('fault:write')
        expect(events).toHaveLength(4)
        expect(second.hasAttribute('inert')).toBe(true)
    })

    it('a fault at commit leaves the queues and resting records available for abort', () => {
        const { writes, events, fault } = fixture()
        const element = fakeElement()
        const drive = fakeDrive(new Map([['translate', ['1px', '']]]))
        writes.rememberResting(element, drive.saved)
        writes.queueRestore(element, drive)
        writes.ownInert({ element } as Participant, drive)
        writes.releaseInert(element, drive)
        fault(true)

        expect(() => writes.commit()).toThrow('write fault')
        expect(events).toEqual(['adopt', 'fault:write'])
        // The pending batch survived the fault.
        writes.drainBestEffort()
        expect(events).toEqual([
            'adopt',
            'fault:write',
            'attr:inert:null',
            'style:translate:1px:',
        ])

        // Even after discarding pending writes, the saved records survive.
        events.length = 0
        writes.discardPending()
        writes.restageResting()
        writes.drainBestEffort()
        expect(events).toEqual(['attr:inert:null', 'style:translate:1px:'])

        fault(false)
        writes.commit()
        writes.restageResting()
        writes.drainBestEffort()
        expect(events).toEqual([
            'attr:inert:null',
            'style:translate:1px:',
            'fault:write',
        ])
    })

    it('restages settled styles before inert, isolating a throw for each element in each pass', () => {
        const first = fakeElement('authored-first')
        const second = fakeElement('authored-second')
        const staged: string[] = []
        let staging = false
        let fail = true
        const { writes, events, targets } = fixture({
            saveInert: (element) => {
                const value = element.getAttribute('inert')
                return {
                    present: value !== null,
                    get value() {
                        if (staging) {
                            staged.push(`inert:${value}`)
                            if (fail && element === first)
                                throw new Error('first inert')
                        }
                        return value
                    },
                }
            },
        })
        const a = fakeDrive(new Map([['translate', ['1px', '']]]))
        const b = fakeDrive(new Map([['scale', ['2', 'important']]]))
        for (const [element, d] of [
            [first, a],
            [second, b],
        ] as const) {
            const iterate = d.saved[Symbol.iterator].bind(d.saved)
            d.saved[Symbol.iterator] = () => {
                staged.push(element === first ? 'style:first' : 'style:second')
                if (fail && element === first) throw new Error('first style')
                return iterate()
            }
            writes.rememberResting(element, d.saved)
            writes.ownInert({ element } as Participant, d)
            writes.releaseInert(element, d)
        }
        writes.discardPending()
        staging = true
        expect(() => writes.restageResting()).not.toThrow()
        // Drain order alone cannot distinguish reversed staging passes.
        expect(staged).toEqual([
            'style:first',
            'style:second',
            'inert:authored-first',
            'inert:authored-second',
        ])
        expect(events).toEqual([])
        writes.drainBestEffort()
        expect(events).toEqual([
            'attr:inert:authored-second',
            'style:scale:2:important',
        ])
        expect(targets).toEqual([second, second])

        // Both maps survive restaging and draining; a later cleanup can retry.
        events.length = 0
        targets.length = 0
        fail = false
        writes.restageResting()
        writes.drainBestEffort()
        expect(events).toEqual([
            'attr:inert:authored-first',
            'attr:inert:authored-second',
            'style:translate:1px:',
            'style:scale:2:important',
        ])
        expect(targets).toEqual([first, second, first, second])
    })

    it('best-effort drain attempts all attributes and styles, preserving order after a throw', () => {
        const first = fakeElement()
        const second = fakeElement()
        const { writes, events } = fixture({
            throwAttribute: first,
            throwStyle: 'translate',
        })
        first.setAttribute('inert', 'first')
        second.setAttribute('inert', 'second')
        const a = fakeDrive(new Map([['translate', ['1px', 'important']]]))
        const b = fakeDrive(new Map([['scale', ['2', 'important']]]))
        for (const [element, drive] of [
            [first, a],
            [second, b],
        ] as const) {
            writes.rememberResting(element, drive.saved)
            writes.ownInert({ element } as Participant, drive)
            writes.releaseInert(element, drive)
        }
        writes.discardPending()
        writes.restageResting()

        expect(() => writes.drainBestEffort()).not.toThrow()
        expect(events).toEqual([
            'attr:inert:first',
            'attr:inert:second',
            'style:translate:1px:important',
            'style:scale:2:important',
        ])
        writes.drainBestEffort()
        expect(events).toHaveLength(4)
    })

    it('clears only the resting styles at disposal and both records at transaction close', () => {
        const { writes, events } = fixture()
        const element = fakeElement()
        const drive = fakeDrive(new Map([['translate', ['1px', '']]]))
        writes.rememberResting(element, drive.saved)
        writes.ownInert({ element } as Participant, drive)
        writes.releaseInert(element, drive)
        writes.discardPending()

        writes.clearRestingStyles()
        writes.restageResting()
        writes.drainBestEffort()
        expect(events).toEqual(['attr:inert:null'])

        writes.rememberResting(element, drive.saved)
        writes.clearResting()
        writes.restageResting()
        writes.drainBestEffort()
        expect(events).toEqual(['attr:inert:null'])
    })
})

it('commits the replacement pending style queue after an attribute write', () => {
    const a = fakeElement()
    const b = fakeElement()
    const first = fakeDrive()
    const next = fakeDrive()
    const applied: [HTMLElement, string, string][] = []
    let writes!: OwnedWrites
    writes = new OwnedWrites(
        {
            adoptAuthored: () => false,
            saveInert: () => ({ present: false, value: null }),
            put: (element, property, value) => {
                applied.push([element, property, value])
            },
            putAttribute: () => {
                writes.discardFor(a)
                writes.writeValue(b, next, 'opacity', '0.7')
            },
        },
        { at: () => undefined }
    )
    writes.writeValue(a, first, 'opacity', '0.4')
    writes.ownInert({ element: a } as Participant, first)
    writes.commit()
    expect(applied).toEqual([[b, 'opacity', '0.7']])
    writes.commit()
    expect(applied).toEqual([[b, 'opacity', '0.7']])
})
