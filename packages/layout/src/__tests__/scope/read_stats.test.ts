import { describe, expect, it } from 'vitest'
import { ReadStats } from '../../scope/ledger/read_stats'

describe('ReadStats', () => {
    it('exposes one live counter record and snapshots its public counters', () => {
        const readStats = new ReadStats()
        const counts = readStats.counts

        counts.captures = 1
        counts.rects = 2
        counts.offsets = 3
        counts.styles = 4
        counts.layoutOffsets = 5
        counts.probes = 6
        counts.parents = 7
        counts.tracks = 8
        counts.lastMovers = 9

        expect(readStats.counts).toBe(counts)
        expect(readStats.snapshot(10)).toEqual({
            captures: 1,
            reads: 14,
            rects: 2,
            offsets: 3,
            styles: 4,
            layoutOffsets: 5,
            probes: 6,
            parents: 7,
            tracks: 8,
            holds: 10,
            lastMovers: 9,
        })
    })

    it('marks rect and style reads without replacing the live counter record', () => {
        const readStats = new ReadStats()
        const counts = readStats.counts
        counts.rects = 3
        counts.styles = 5

        readStats.mark()
        counts.rects += 4
        counts.styles += 6

        expect(readStats.sinceMark()).toEqual({
            rectReads: 4,
            styleReads: 6,
        })
        expect(readStats.counts).toBe(counts)

        readStats.mark()
        expect(readStats.sinceMark()).toEqual({
            rectReads: 0,
            styleReads: 0,
        })
    })

    it('keeps the public counter keys in their base order', () => {
        const readStats = new ReadStats()

        expect(Object.keys(readStats.snapshot(0))).toEqual([
            'captures',
            'reads',
            'rects',
            'offsets',
            'styles',
            'layoutOffsets',
            'probes',
            'parents',
            'tracks',
            'holds',
            'lastMovers',
        ])
    })
})
