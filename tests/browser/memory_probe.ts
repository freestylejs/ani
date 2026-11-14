// Chromium memory measurements over CDP for the allocation and retention rows
// (P3 3.F, perf W5): forced collection, DOM counters, detached elements still
// alive (with their retaining paths), sampled allocation bytes (objects
// collected by minor and major GC included) and a GC trace. Every read
// collects twice first, as `aniHeapUsed` does, so a count reflects what is
// still reachable, not what is merely uncollected.
//
// Detached elements are read from a heap snapshot, not `DOM.getDetachedDomNodes`:
// the DevTools DOM agent keeps every node it reports alive (a C++ persistent
// root), so a second read would count the first read's nodes as retained.
import type { CDPSession } from 'playwright'

/** What the page reads from `aniDomCounters()`. */
export interface DomCounters {
    readonly documents: number
    readonly nodes: number
    readonly jsEventListeners: number
}

/** Detached elements still alive whose snapshot name contains a match. */
export interface RetainedReport {
    readonly count: number
    /** Shortest strong paths from the GC roots, for the first few. */
    readonly paths: readonly string[]
}

/** Sampled allocation over a window, scaled to an unbiased byte estimate. */
export interface AllocationReport {
    readonly bytes: number
    /** Heaviest allocating functions, by self bytes. */
    readonly top: readonly { readonly site: string; readonly bytes: number }[]
}

/** GC activity over a traced window. */
export interface GcReport {
    readonly minor: number
    readonly minorMs: number
    readonly major: number
    readonly majorMs: number
}

interface SamplingNode {
    callFrame: {
        functionName: string
        url: string
        lineNumber: number
        columnNumber: number
    }
    selfSize: number
    children: SamplingNode[]
}

interface TraceEvent {
    name: string
    ph: string
    dur?: number
}

const GC_TRACE_CATEGORIES = 'v8'

export class MemoryProbe {
    private trace: TraceEvent[] | null = null
    private traceDone: Promise<void> | null = null

    private readonly session: () => Promise<CDPSession>

    // no parameter property: the runner executes with native type stripping
    constructor(session: () => Promise<CDPSession>) {
        this.session = session
    }

    async collect(): Promise<CDPSession> {
        const client = await this.session()
        await client.send('HeapProfiler.collectGarbage')
        await client.send('HeapProfiler.collectGarbage')
        return client
    }

    async domCounters(): Promise<DomCounters> {
        const client = await this.collect()
        const { documents, nodes, jsEventListeners } = await client.send(
            'Memory.getDOMCounters'
        )
        return { documents, nodes, jsEventListeners }
    }

    async retained(match: string, pathCount: number): Promise<RetainedReport> {
        const client = await this.collect()
        const chunks: string[] = []
        const chunk = (data: { chunk: string }): void => {
            chunks.push(data.chunk)
        }
        client.on('HeapProfiler.addHeapSnapshotChunk', chunk)
        try {
            await client.send('HeapProfiler.takeHeapSnapshot', {
                reportProgress: false,
            })
        } finally {
            client.off('HeapProfiler.addHeapSnapshotChunk', chunk)
        }
        return new SnapshotGraph(JSON.parse(chunks.join(''))).detached(
            match,
            pathCount
        )
    }

    async startAllocation(samplingInterval: number): Promise<void> {
        const client = await this.collect()
        await client.send('HeapProfiler.startSampling', {
            samplingInterval,
            includeObjectsCollectedByMajorGC: true,
            includeObjectsCollectedByMinorGC: true,
        })
    }

    async stopAllocation(): Promise<AllocationReport> {
        const client = await this.session()
        const { profile } = await client.send('HeapProfiler.stopSampling')
        const bySite = new Map<string, number>()
        let bytes = 0
        const walk = (node: SamplingNode): void => {
            bytes += node.selfSize
            if (node.selfSize > 0) {
                const { functionName, url, lineNumber } = node.callFrame
                const file = url.slice(url.lastIndexOf('/') + 1)
                const site = `${functionName || '(anonymous)'} ${file}:${lineNumber + 1}`
                bySite.set(site, (bySite.get(site) ?? 0) + node.selfSize)
            }
            for (const child of node.children) walk(child)
        }
        walk(profile.head as SamplingNode)
        const top = [...bySite]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 12)
            .map(([site, siteBytes]) => ({ site, bytes: siteBytes }))
        return { bytes, top }
    }

    async startGcTrace(): Promise<void> {
        const client = await this.collect()
        const events: TraceEvent[] = []
        this.trace = events
        const collected = (data: { value: object[] }): void => {
            for (const event of data.value) events.push(event as TraceEvent)
        }
        client.on('Tracing.dataCollected', collected)
        this.traceDone = new Promise<void>((resolve) => {
            client.once('Tracing.tracingComplete', () => {
                client.off('Tracing.dataCollected', collected)
                resolve()
            })
        })
        await client.send('Tracing.start', {
            categories: GC_TRACE_CATEGORIES,
            transferMode: 'ReportEvents',
        })
    }

    async stopGcTrace(): Promise<GcReport> {
        const client = await this.session()
        const events = this.trace
        const done = this.traceDone
        if (!events || !done) throw new Error('no GC trace is running')
        await client.send('Tracing.end')
        await done
        this.trace = null
        this.traceDone = null
        let minor = 0
        let minorUs = 0
        let major = 0
        let majorUs = 0
        for (const event of events) {
            if (event.ph !== 'X') continue
            if (event.name === 'MinorGC') {
                minor++
                minorUs += event.dur ?? 0
            } else if (event.name === 'MajorGC') {
                major++
                majorUs += event.dur ?? 0
            }
        }
        return {
            minor,
            minorMs: minorUs / 1000,
            major,
            majorMs: majorUs / 1000,
        }
    }
}

interface RawSnapshot {
    snapshot: {
        meta: {
            node_fields: string[]
            node_types: [string[], ...unknown[]]
            edge_fields: string[]
            edge_types: [string[], ...unknown[]]
        }
    }
    nodes: number[]
    edges: number[]
    strings: string[]
}

/** V8's `detachedness` node field: 2 marks a detached DOM node. */
const DETACHED = 2

/** A parsed V8 heap snapshot, enough to walk strong edges from the roots. */
class SnapshotGraph {
    private readonly nodeWidth: number
    private readonly edgeWidth: number
    private readonly firstEdge: Int32Array
    private readonly field: (name: string) => number
    private readonly raw: RawSnapshot

    constructor(raw: RawSnapshot) {
        this.raw = raw
        const meta = raw.snapshot.meta
        this.nodeWidth = meta.node_fields.length
        this.edgeWidth = meta.edge_fields.length
        this.field = (name) => {
            const at = meta.node_fields.indexOf(name)
            if (at < 0) throw new Error(`heap snapshot has no ${name} field`)
            return at
        }
        const nodes = raw.nodes.length / this.nodeWidth
        const edgeCount = this.field('edge_count')
        this.firstEdge = new Int32Array(nodes + 1)
        for (let n = 0; n < nodes; n++) {
            this.firstEdge[n + 1] =
                this.firstEdge[n]! +
                raw.nodes[n * this.nodeWidth + edgeCount]! * this.edgeWidth
        }
    }

    private value(n: number, field: number): number {
        return this.raw.nodes[n * this.nodeWidth + field]!
    }

    private name(n: number): string {
        return this.raw.strings[this.value(n, this.field('name'))]!
    }

    private edgeLabel(e: number): string {
        const meta = this.raw.snapshot.meta
        const type =
            meta.edge_types[0][
                this.raw.edges[e + meta.edge_fields.indexOf('type')]!
            ]!
        const value =
            this.raw.edges[e + meta.edge_fields.indexOf('name_or_index')]!
        return type === 'element' || type === 'hidden'
            ? `[${value}]`
            : `.${this.raw.strings[value]}`
    }

    /** Breadth-first over strong edges: each node's parent and edge on a shortest path. */
    private shortestTree(): { parent: Int32Array; via: Int32Array } {
        const meta = this.raw.snapshot.meta
        const typeAt = meta.edge_fields.indexOf('type')
        const toAt = meta.edge_fields.indexOf('to_node')
        const weak = meta.edge_types[0].indexOf('weak')
        const nodes = this.raw.nodes.length / this.nodeWidth
        const parent = new Int32Array(nodes).fill(-1)
        const via = new Int32Array(nodes).fill(-1)
        parent[0] = 0
        const queue = [0]
        for (let head = 0; head < queue.length; head++) {
            const n = queue[head]!
            const end = this.firstEdge[n + 1]!
            for (let e = this.firstEdge[n]!; e < end; e += this.edgeWidth) {
                if (this.raw.edges[e + typeAt] === weak) continue
                const to = this.raw.edges[e + toAt]! / this.nodeWidth
                if (parent[to] !== -1) continue
                parent[to] = n
                via[to] = e
                queue.push(to)
            }
        }
        return { parent, via }
    }

    detached(match: string, pathCount: number): RetainedReport {
        const typeAt = this.field('type')
        const detachedAt = this.field('detachedness')
        const native = this.raw.snapshot.meta.node_types[0].indexOf('native')
        const nodes = this.raw.nodes.length / this.nodeWidth
        const hits: number[] = []
        for (let n = 0; n < nodes; n++) {
            if (this.value(n, typeAt) !== native) continue
            if (this.value(n, detachedAt) !== DETACHED) continue
            if (this.name(n).includes(match)) hits.push(n)
        }
        if (hits.length === 0 || pathCount === 0) {
            return { count: hits.length, paths: [] }
        }
        // one example path per distinct holder: the last hops before the
        // element name what keeps it (e.g. `.lastSupport → .list → [3]`)
        const { parent, via } = this.shortestTree()
        const holders = new Map<string, { count: number; path: string }>()
        for (const n of hits) {
            const steps: string[] = []
            if (parent[n] === -1) steps.push('weakly held')
            else
                for (let at = n; at !== 0; at = parent[at]!) {
                    steps.push(`${this.edgeLabel(via[at]!)} ${this.name(at)}`)
                }
            const tail = steps
                .slice(1, 4)
                .map((step) => step.replace(/^\[\d+\]/, '[i]'))
                .join(' ← ')
            const holder = holders.get(tail)
            if (holder) holder.count++
            else
                holders.set(tail, {
                    count: 1,
                    path: steps.reverse().join(' → '),
                })
        }
        const paths = [...holders.values()]
            .sort((a, b) => b.count - a.count)
            .slice(0, pathCount)
            .map((holder) => `×${holder.count}: ${holder.path}`)
        return { count: hits.length, paths }
    }
}
