import type { LayoutDevChecks } from '../../../dev'
import { viewportBox, viewRect } from '../../../dom'
import {
    knownTransformAnchoring,
    probeTransformAnchoring,
    snapsReferenceBox,
} from '../../../feature'
import type { FrameList } from '../../execution/frame_list'
import type { ScopeConfig } from '../../ledger/config'
import type { ReadCounts } from '../../ledger/read_stats'
import type { ParticipantTree } from '../../model'
import { fillOffsets } from '../../read/scratch'
import type { FlushEntry } from '../pass'

interface ViewEntry {
    readonly fresh: FlushEntry['fresh']
    readonly topology: Pick<ParticipantTree, 'list'>
    readonly scratch: Pick<FlushEntry['scratch'], 'rects' | 'offsets'>
}

interface ViewPorts {
    readonly config: Pick<ScopeConfig, 'reducedMode'>
    readonly frame: Pick<FrameList, 'nodes'>
    readonly stats: Pick<ReadCounts, 'rects' | 'offsets' | 'probes'>
    readonly dev: Pick<LayoutDevChecks, 'flushRead'> | null
}

export function readView(doc: Document, entry: ViewEntry, ports: ViewPorts) {
    const { list } = entry.topology
    // probed when the scope was created; another document is probed here
    const snapsReference = snapsReferenceBox(doc)
    // §11.4 S2: the anchoring probe, once per document, at the start of
    // the first flush that may write a pose, with either engine (a fresh
    // capture can start a track, a running frame writes its poses) and
    // before its first rect read; counted in `stats.probes`
    if (
        knownTransformAnchoring(doc) === undefined &&
        ports.config.reducedMode !== 'jump' &&
        (entry.fresh !== null || ports.frame.nodes.length > 0)
    ) {
        probeTransformAnchoring(doc)
        ports.stats.probes += 1
    }
    /**
     * A transform moves the scroll anchor here: every driven participant,
     * scroll containers included, is kept from being the anchor (§6).
     */
    const anchorFallback = knownTransformAnchoring(doc) === true
    const dpr = doc.defaultView?.devicePixelRatio ?? 1
    const rects = entry.scratch.rects
    rects.length = 0
    for (const p of list) rects.push(viewRect(p.element))
    const offsets = entry.scratch.offsets
    fillOffsets(list, offsets)
    ports.stats.rects += list.length
    ports.stats.offsets += list.length
    ports.dev?.flushRead(list)
    const viewport = viewportBox(doc)
    return { snapsReference, anchorFallback, dpr, rects, offsets, viewport }
}
