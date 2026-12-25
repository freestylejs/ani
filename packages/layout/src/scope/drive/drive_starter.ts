import {
    ANCHOR_PROPERTY,
    POSE_PROPERTIES,
    PROMOTE_PROPERTY,
    RADIUS_PROPERTIES,
    save,
} from '../../dom'
import { knownTransformAnchoring } from '../../feature'
import { ownsRadius } from '../../motion'
import type { ConfigView, ScopeConfig } from '../ledger/config'
import type { OwnedWrites } from '../ledger/writes'
import type { Drive, Geometry, Participant, ReducedMode } from '../model'
import type { Promotion } from './promotion'

type DriveStarterConfig = ConfigView<'waapi'>
type DriveStarterWrites = Pick<OwnedWrites, 'queueRestore'>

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
        reduced: ReducedMode,
        anchor: boolean
    ): Drive {
        const { element, options, drive: existing } = p
        const corners = ownsRadius(options)
        const extra = [...properties]
        if (corners && g.radius) extra.push(...RADIUS_PROPERTIES)
        if (anchor) extra.push(ANCHOR_PROPERTY)
        if (this.#promotion.wants(p, existing)) extra.push(PROMOTE_PROPERTY)
        if (!existing) {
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
                // the WAAPI engine writes no inline style
                saved: save(
                    element,
                    this.#config.waapi
                        ? []
                        : extra.length > 0
                          ? [...POSE_PROPERTIES, ...extra]
                          : POSE_PROPERTIES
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
        const { saved, written } = existing
        // an owned property it did not save yet (opacity for a new
        // crossfade, corners when `radius` was turned on mid-run)
        const missing = extra.filter((property) => !saved.has(property))
        for (const [k, v] of save(element, missing)) saved.set(k, v)
        if (corners) existing.radius = g.radiusSource
        else if (saved.has(RADIUS_PROPERTIES[0])) {
            // corners it no longer owns go back now
            this.#writes.queueRestore(element, existing, RADIUS_PROPERTIES)
            for (const property of RADIUS_PROPERTIES) {
                saved.delete(property)
                written.delete(property)
            }
            existing.radius = null
        }
        // a new action invalidates a previous frozen-follower box
        existing.frozen = null
        existing.kind = kind
        return existing
    }
}

/** A drive with no track, for a held node or its rider: only its pose is solved. */
export function startStatic(
    starter: Pick<DriveStarter, 'ensure'>,
    config: Pick<ScopeConfig, 'reducedMode' | 'waapi'>,
    p: Participant,
    g: Geometry
): void {
    starter.ensure(
        p,
        'static',
        g,
        [],
        config.reducedMode,
        knownTransformAnchoring(p.element.ownerDocument) === true &&
            !config.waapi
    )
}
