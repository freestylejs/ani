import { animatedOwned, measure, RADIUS_PROPERTIES } from '../../../dom'
import { type Box, IDENTITY_MAP, type Map2 } from '../../../geometry'
import { ownsRadius } from '../../../motion'
import type { ReadCounts } from '../../ledger/read_stats'
import type {
    Capture,
    EngineState,
    Geometry,
    Participant,
    StyleReader,
} from '../../model'
import { resolveGeometry } from '../../read/geometry'
import { resetNulls } from '../../read/scratch'
import { supportMatches, supportOf } from '../../read/support'

interface MeasureView {
    readonly list: readonly Participant[]
    readonly parents: readonly number[]
    readonly rects: readonly Box[]
    readonly offsets: readonly (readonly [number, number])[]
    readonly dpr: number
    readonly doc: Document
    readonly snapsReference: boolean
    readonly styleOf: StyleReader
    readonly fresh: Capture | null
    readonly engine: EngineState
    readonly geometry: (Geometry | null)[]
    readonly fulls: (Map2 | null)[]
}

interface MeasurePorts {
    readonly runs: { touch(p: Participant): void }
    readonly stats: Pick<ReadCounts, 'styles'>
}

/** One flush's measurement cache and the support verdict derived from it. */
export class FlushMeasurement {
    readonly #view: MeasureView
    readonly #ports: MeasurePorts
    #animated: Set<Element> | null = null
    #noFailures: (string | null)[] | null = null
    #unowned: readonly (string | null)[] | null = null

    readonly #animatedNow = () => {
        this.#animated ??= animatedOwned(this.#view.doc)
        return this.#animated
    }

    constructor(view: MeasureView, ports: MeasurePorts) {
        this.#view = view
        this.#ports = ports
        resetNulls(view.geometry, view.list.length)
        resetNulls(view.fulls, view.list.length)
    }

    /** Measures the wanted nodes and their ancestors; returns the new ones. */
    measure(wanted: boolean[]): number[] {
        const {
            list,
            parents,
            geometry,
            fulls,
            rects,
            dpr,
            styleOf,
            snapsReference,
        } = this.#view
        // ancestors of every wanted node are wanted
        for (let i = list.length - 1; i >= 0; i--) {
            if (wanted[i] && parents[i]! >= 0) wanted[parents[i]!] = true
        }
        const added: number[] = []
        for (let i = 0; i < list.length; i++) {
            if (!wanted[i] || geometry[i]) continue
            const p = list[i]!
            this.#ports.runs.touch(p)
            let m = measure(
                p.element,
                ownsRadius(p.options),
                this.#animatedNow,
                snapsReference,
                styleOf(i),
                styleOf.transform(i)
            )
            // the Typed OM origin, where the browser snaps the reference box
            if (
                snapsReference &&
                typeof p.element.computedStyleMap === 'function'
            ) {
                this.#ports.stats.styles += 1
            }
            if (m.radius && p.drive?.radius) {
                const radius = [...m.radius]
                RADIUS_PROPERTIES.forEach((property, corner) => {
                    if (!p.drive!.written.has(property)) return
                    radius[corner * 2] = p.drive!.radius![corner * 2]!
                    radius[corner * 2 + 1] = p.drive!.radius![corner * 2 + 1]!
                })
                m = { ...m, radius }
            }
            if (p.drive && ownsRadius(p.options)) p.drive.radius = m.radius
            const parent = parents[i]!
            const { geometry: g, full } = resolveGeometry(
                p,
                rects[i]!,
                m,
                parent >= 0 ? fulls[parent]! : IDENTITY_MAP,
                parent >= 0 ? geometry[parent]!.rest : IDENTITY_MAP,
                dpr
            )
            geometry[i] = g
            fulls[i] = full
            added.push(i)
        }
        return added
    }

    #reusableSupport(): (string | null)[] | null {
        const { list, parents, rects, offsets, engine, styleOf, geometry } =
            this.#view
        const s = this.#view.fresh?.support
        if (
            !s ||
            !s.readFree ||
            !supportMatches(s, list, parents, rects, offsets, engine.poses)
        ) {
            return null
        }
        // §4.2, §4.3: an active node's computed values are its q at this
        // flush. The capture's read-free pass assumed q = 1; it may be
        // reused only while every value this flush read is still 1 (the
        // only case in which the pass would have reached the same result).
        for (let i = 0; i < list.length; i++) {
            if (!styleOf.has(i)) continue
            const g = geometry[i]
            if (!g || g.inner.x.k !== 1 || g.inner.y.k !== 1) return null
        }
        return (this.#noFailures ??= new Array<string | null>(list.length).fill(
            null
        ))
    }

    #supportNow() {
        const { list, parents, rects, offsets, engine, styleOf } = this.#view
        const reused = this.#reusableSupport()
        if (reused) return reused
        const flushed = supportOf(
            list,
            parents,
            rects,
            offsets,
            engine.poses,
            styleOf
        )
        return list.map(
            (p, i) => this.#view.fresh?.unsupported.get(p) ?? flushed[i] ?? null
        )
    }

    refreshSupport(): boolean {
        const now = this.#supportNow()
        const verdicts =
            this.#unowned !== null &&
            now.some((r, i) => r !== this.#unowned![i])
        this.#unowned = now
        return verdicts
    }

    get unowned(): readonly (string | null)[] {
        return this.#unowned!
    }
}
