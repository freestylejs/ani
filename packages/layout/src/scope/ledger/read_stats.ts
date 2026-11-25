import type { LayoutStats } from '../../types'

export interface ReadCounts {
    captures: number
    rects: number
    offsets: number
    styles: number
    layoutOffsets: number
    probes: number
    parents: number
    tracks: number
    lastMovers: number
}

export class ReadStats {
    /** Every read the engine makes, counted where it is made (§7.1). */
    readonly counts: ReadCounts = {
        captures: 0,
        rects: 0,
        offsets: 0,
        styles: 0,
        /** `offsetLeft`/`offsetTop` layout reads (H18-F F4), counted, not hidden. */
        layoutOffsets: 0,
        probes: 0,
        parents: 0,
        tracks: 0,
        /** The visible movers the last flush counted against `maxNodes` (§9.1). */
        lastMovers: 0,
    }

    /** Reads at the start of the current capture, flush or frame. */
    #readsAt = { rects: 0, styles: 0 }

    mark(): void {
        this.#readsAt = {
            rects: this.counts.rects,
            styles: this.counts.styles,
        }
    }

    sinceMark(): { rectReads: number; styleReads: number } {
        return {
            rectReads: this.counts.rects - this.#readsAt.rects,
            styleReads: this.counts.styles - this.#readsAt.styles,
        }
    }

    snapshot(holds: number): LayoutStats {
        return {
            captures: this.counts.captures,
            reads:
                this.counts.rects +
                this.counts.offsets +
                this.counts.styles +
                this.counts.layoutOffsets,
            rects: this.counts.rects,
            offsets: this.counts.offsets,
            styles: this.counts.styles,
            layoutOffsets: this.counts.layoutOffsets,
            probes: this.counts.probes,
            parents: this.counts.parents,
            tracks: this.counts.tracks,
            holds,
            lastMovers: this.counts.lastMovers,
        }
    }
}
