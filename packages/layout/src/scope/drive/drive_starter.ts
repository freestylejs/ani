import {
    ANCHOR_PROPERTY,
    POSE_PROPERTIES,
    PROMOTE_PROPERTY,
    RADIUS_PROPERTIES,
    save,
} from '../../dom'
import { ownsRadius } from '../../motion'
import type { Drive, Geometry, Participant } from '../model'
import type { Promotion } from './promotion'

interface DriveStarterConfig {
    readonly waapi: boolean
    readonly clock: { now(): number }
}

interface DriveStarterWrites {
    queueRestore(
        element: HTMLElement,
        drive: Drive,
        properties: readonly string[]
    ): void
}

/** The owned declarations of a drive with no extra property. */
const POSE_ONLY: readonly string[] = POSE_PROPERTIES

/** Owns drive creation and the transition of its saved declarations. */
export class DriveStarter {
    readonly #config: DriveStarterConfig
    readonly #writes: DriveStarterWrites
    readonly #promotion: Pick<Promotion, 'wants'>

    constructor(
        config: DriveStarterConfig,
        writes: DriveStarterWrites,
        promotion: Pick<Promotion, 'wants'>
    ) {
        this.#config = config
        this.#writes = writes
        this.#promotion = promotion
    }

    /**
     * Starts or continues a drive (§4.3, §5.10). A held node needs a drive
     * even when it has no track; take creates one through this same path, so
     * its ownership and the byte-exact restore are identical.
     */
    ensure(
        p: Participant,
        kind: Drive['kind'],
        g: Geometry,
        properties: readonly string[],
        reduced: 'jump' | 'clamp' | 'none',
        anchor: boolean
    ): Drive {
        const existing = p.drive
        if (existing) {
            // an owned property it did not save yet (opacity for a new
            // crossfade, corners when `radius` was turned on mid-run)
            const wanted = [...properties]
            if (ownsRadius(p.options) && g.radius)
                wanted.push(...RADIUS_PROPERTIES)
            if (anchor) wanted.push(ANCHOR_PROPERTY)
            if (this.#promotion.wants(p, existing))
                wanted.push(PROMOTE_PROPERTY)
            const missing = wanted.filter((prop) => !existing.saved.has(prop))
            for (const [k, v] of save(p.element, missing))
                existing.saved.set(k, v)
            // corners it no longer owns go back now
            if (
                !ownsRadius(p.options) &&
                existing.saved.has(RADIUS_PROPERTIES[0])
            ) {
                this.#writes.queueRestore(
                    p.element,
                    existing,
                    RADIUS_PROPERTIES
                )
                for (const prop of RADIUS_PROPERTIES) {
                    existing.saved.delete(prop)
                    existing.written.delete(prop)
                }
                existing.radius = null
            } else if (ownsRadius(p.options)) {
                existing.radius = g.radiusSource
            }
            // a new action invalidates a previous frozen-follower box
            existing.frozen = null
            existing.kind = kind
            return existing
        }
        // the WAAPI engine writes no inline style
        const radius = !this.#config.waapi && ownsRadius(p.options) && g.radius
        const promote = this.#promotion.wants(p, null)
        const extra =
            !this.#config.waapi &&
            (properties.length > 0 || radius || anchor || promote)
        const all: string[] = this.#config.waapi
            ? []
            : extra
              ? [...POSE_PROPERTIES, ...properties]
              : []
        if (radius) all.push(...RADIUS_PROPERTIES)
        if (anchor) all.push(ANCHOR_PROPERTY)
        if (promote) all.push(PROMOTE_PROPERTY)
        const d: Drive = {
            kind,
            track: null,
            timeline: null,
            target: null,
            elapsed: 0,
            origin: this.#config.clock.now(),
            fade: null,
            frozen: null,
            radiusBlend: null,
            lead: null,
            inert: null,
            saved: save(
                p.element,
                this.#config.waapi ? [] : extra ? all : POSE_ONLY
            ),
            authored: g.authored,
            radius: g.radiusSource,
            mode: reduced,
            run: null,
            release: null,
            written: new Map(),
        }
        p.drive = d
        return d
    }
}
