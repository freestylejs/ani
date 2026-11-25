// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import type { Action, Degraded } from '../../plan'
import { replannedAncestors, settleFocus } from '../../scope/flush/apply/focus'
import type { Drive, Participant } from '../../scope/model'
import { drive, participant, track } from './flush_sample_fixtures'

const NONE: Action = { kind: 'none' }
const KEEP: Action = { kind: 'keep' }
const STATIC: Action = { kind: 'static' }
const FOLLOW: Action = { kind: 'follow', lead: 0, start: false }
const TRACK: Action = {
    kind: 'track',
    track,
    fadeLead: false,
    handoffFrom: undefined,
}

describe('replannedAncestors (A5)', () => {
    it('propagates track and follow ancestry, not keep, static or none, in parent-first order', () => {
        const parents = [-1, 0, 1, -1, 3, 4, -1, 6, 7, -1, 9, 10, -1, 12]
        const list = parents.map((_, i) => participant(17 + i * 3))
        const actions = [
            TRACK,
            KEEP,
            NONE,
            STATIC,
            FOLLOW,
            KEEP,
            NONE,
            STATIC,
            TRACK,
            KEEP,
            NONE,
            TRACK,
            FOLLOW,
            STATIC,
        ]
        const result = replannedAncestors({ list, parents }, { actions })
        expect(result).toEqual([
            false,
            true,
            true,
            false,
            false,
            true,
            false,
            false,
            false,
            false,
            false,
            false,
            false,
            true,
        ])
        expect(
            replannedAncestors({ list: [], parents: [] }, { actions: [] })
        ).toEqual([])
    })
})

function fade(role: 'lead' | 'follower'): NonNullable<Drive['fade']> {
    return { role, from: 0.37, elapsed: 0.21, origin: 73, law: track.law }
}

function fixture() {
    const list = Array.from({ length: 2 }, (_, i) => participant(13 + i * 6))
    const [lead, follower] = list as [Participant, Participant]
    lead.options = { layoutId: 'pair' }
    follower.options = { layoutId: 'pair' }
    lead.drive = { ...drive(), fade: fade('lead') }
    follower.drive = {
        ...drive(),
        kind: 'follow',
        lead,
        fade: fade('follower'),
    }
    const topology = { list, index: new Map(list.map((p, i) => [p, i])) }
    const leads = new Map([['pair', 0]])
    const degraded: Degraded[] = []
    const log: string[] = []
    const settling = {
        settle: vi.fn((p: Participant) => {
            log.push(`settle:${p.order}`)
            p.drive = null
        }),
    }
    const fades = {
        dropCrossfade: vi.fn((p: Participant) => {
            log.push(`drop:${p.order}`)
            if (p.drive) p.drive.fade = null
        }),
    }
    const diagnostics = {
        diagnose: vi.fn(
            (
                code: 'focus-in-follower',
                action: 'none',
                detail: { element: HTMLElement }
            ) => {
                log.push(
                    `diagnose:${code}:${action}:${list.find((p) => p.element === detail.element)?.order}`
                )
            }
        ),
    }
    const apply = (focusChain: ReadonlySet<Element> | null) =>
        settleFocus(
            topology,
            { focusChain, result: { degraded, leads } },
            settling,
            fades,
            diagnostics
        )
    return {
        lead,
        follower,
        topology,
        leads,
        degraded,
        log,
        settling,
        fades,
        diagnostics,
        apply,
    }
}

describe('settleFocus (A6)', () => {
    for (const kind of ['follow', 'held'] as const) {
        it(`ends a continuing ${kind} follower inside the sampled focus chain`, () => {
            const f = fixture()
            f.follower.drive!.kind = kind
            const chain = new Set<Element>([f.follower.element])
            const has = vi.spyOn(chain, 'has')
            const settled = f.apply(chain)
            expect([...settled]).toEqual([f.follower])
            expect([...settled][0]).toBe(f.follower)
            expect(settled.has(f.lead)).toBe(false)
            expect(f.log).toEqual([
                'drop:13',
                'diagnose:focus-in-follower:none:19',
                'settle:19',
            ])
            expect(f.diagnostics.diagnose).toHaveBeenCalledExactlyOnceWith(
                'focus-in-follower',
                'none',
                { element: f.follower.element }
            )
            expect(has.mock.calls).toEqual([
                [f.lead.element],
                [f.follower.element],
            ])
            expect(f.lead.drive?.fade).toBeNull()
            expect(f.follower.drive).toBeNull()
            expect(f.apply(chain)).not.toBe(settled)
            expect([...settled]).toEqual([f.follower])
        })
    }

    it('does not drop a lead whose fade is not the lead layer', () => {
        const f = fixture()
        f.lead.drive!.fade = fade('follower')
        expect([...f.apply(new Set([f.follower.element]))]).toEqual([
            f.follower,
        ])
        expect(f.log).toEqual([
            'diagnose:focus-in-follower:none:19',
            'settle:19',
        ])
        expect(f.lead.drive?.fade?.from).toBe(0.37)
    })

    it('settles a continuing held follower even after the lead drive has settled', () => {
        const f = fixture()
        f.follower.drive!.kind = 'held'
        f.follower.drive!.fade = null
        f.lead.drive = null
        expect([...f.apply(new Set([f.follower.element]))]).toEqual([
            f.follower,
        ])
        expect(f.log).toEqual([
            'diagnose:focus-in-follower:none:19',
            'settle:19',
        ])
    })

    const skips: [string, (f: ReturnType<typeof fixture>) => void][] = [
        [
            'missing drive',
            (f) => {
                f.follower.drive = null
            },
        ],
        [
            'missing layoutId',
            (f) => {
                f.follower.options = {}
            },
        ],
        [
            'missing lead index',
            (f) => {
                f.leads.clear()
            },
        ],
        [
            'missing lead pointer',
            (f) => {
                f.follower.drive!.lead = null
            },
        ],
        [
            'mismatched lead index',
            (f) => {
                f.leads.set('pair', 1)
            },
        ],
        [
            'unindexed lead pointer',
            (f) => {
                f.follower.drive!.lead = participant(29)
            },
        ],
        [
            'not a follower or held',
            (f) => {
                f.follower.drive!.kind = 'track'
            },
        ],
        [
            'not a follower fade',
            (f) => {
                f.follower.drive!.fade = fade('lead')
            },
        ],
        [
            'missing fade',
            (f) => {
                f.follower.drive!.fade = null
            },
        ],
    ]
    for (const [name, change] of skips) {
        it(`leaves a focused node alone with ${name}`, () => {
            const f = fixture()
            change(f)
            const before = f.follower.drive
            expect([...f.apply(new Set([f.follower.element]))]).toEqual([])
            expect(f.log).toEqual([])
            expect(f.follower.drive).toBe(before)
        })
    }

    it('leaves focus outside or inside the lead alone, and accepts a null chain', () => {
        const f = fixture()
        for (const chain of [
            null,
            new Set<Element>(),
            new Set<Element>([f.lead.element]),
        ])
            expect([...f.apply(chain)]).toEqual([])
        expect(f.log).toEqual([])
        expect(f.follower.drive?.fade?.from).toBe(0.37)
    })

    it('settles degraded held follower before dropping the lead, without a duplicate continuing-focus diagnostic', () => {
        const f = fixture()
        f.follower.drive!.kind = 'held'
        f.degraded.push({ index: 1, reason: 'focus-in-follower' })
        const settled = f.apply(new Set([f.follower.element]))
        expect([...settled]).toEqual([f.follower])
        expect(settled.has(f.follower)).toBe(true)
        expect(f.log).toEqual(['settle:19', 'drop:13'])
        expect(f.diagnostics.diagnose).not.toHaveBeenCalled()
    })

    it('drops a degraded live follower, settles a held lead, and skips other degradation reasons even with null focus', () => {
        const f = fixture()
        f.lead.drive!.kind = 'held'
        f.degraded.push(
            { index: 0, reason: 'handoff-scroll-active' },
            { index: 1, reason: 'focus-in-follower' }
        )
        const settled = f.apply(null)
        expect([...settled]).toEqual([f.lead])
        expect(f.log).toEqual(['drop:19', 'settle:13'])
    })

    it('settles both degraded held nodes in follower/lead order', () => {
        const f = fixture()
        f.lead.drive!.kind = 'held'
        f.follower.drive!.kind = 'held'
        f.degraded.push({ index: 1, reason: 'focus-in-follower' })
        const settled = f.apply(null)
        expect([...settled]).toEqual([f.follower, f.lead])
        expect(f.log).toEqual(['settle:19', 'settle:13'])
    })

    for (const variant of ['no-id', 'no-lead', 'self-lead'] as const) {
        it(`drops only the degraded follower with ${variant}`, () => {
            const f = fixture()
            if (variant === 'no-id') f.follower.options = {}
            else if (variant === 'no-lead') f.leads.clear()
            else f.leads.set('pair', 1)
            f.follower.drive = null
            f.degraded.push({ index: 1, reason: 'focus-in-follower' })
            expect([...f.apply(null)]).toEqual([])
            expect(f.log).toEqual(['drop:19'])
        })
    }
})
