import { containsFlat, flatTree, type KnownRoots } from '../../dom'
import { DEV } from '../../env'
import {
    invalidOptions,
    type LayoutMotion,
    type LayoutOptions,
    sameTrackOptions,
    validateLayoutOptions,
    validateMotionLayers,
} from '../../motion'
import type { Participant } from '../model'
import { validateWaapiOptions } from '../options'
import { noop } from '../platform'

interface RegistrationParticipants {
    assertDocument(element: HTMLElement): void
    readonly closed: boolean
    claim(element: HTMLElement): void
    get(element: HTMLElement): Participant | undefined
    register(element: HTMLElement, options: LayoutOptions): Participant
    keys(): IterableIterator<HTMLElement>
}

interface RegistrationRoots {
    trackRoot(p: Participant): void
    share(options: LayoutOptions, sign: 1 | -1): void
    sync(): void
    rootsWith(element: HTMLElement): KnownRoots
}

interface RegistrationConfig {
    readonly groupMotion: LayoutMotion | undefined
    readonly waapi: boolean
}

interface RegistrationDev {
    added(element: HTMLElement): void
}

interface RegistrationDepartures {
    remove(self: Participant, element: HTMLElement): void
    resetKey(p: Participant): void
}

interface RegistrationPorts {
    readonly participants: RegistrationParticipants
    readonly roots: RegistrationRoots
    readonly config: RegistrationConfig
    readonly dev: RegistrationDev | null
    readonly departures: RegistrationDepartures
}

/** Registers and re-registers participants with their options; owns no value. */
export class Registration {
    readonly #ports: RegistrationPorts

    constructor(ports: RegistrationPorts) {
        this.#ports = ports
    }

    add(element: HTMLElement, layoutOptions?: LayoutOptions): () => void {
        validateLayoutOptions(layoutOptions)
        validateMotionLayers([
            this.#ports.config.groupMotion,
            layoutOptions?.motion,
        ])
        this.#ports.participants.assertDocument(element)
        if (this.#ports.config.waapi) {
            validateWaapiOptions(layoutOptions, this.#ports.config.groupMotion)
            this.#validateWaapiNesting(element)
        }
        if (this.#ports.participants.closed) return noop
        this.#ports.participants.claim(element)
        const nextOptions = layoutOptions ?? {}
        let p = this.#ports.participants.get(element)
        if (p) {
            this.#updateRegistered(p, nextOptions)
        } else {
            p = this.#ports.participants.register(element, nextOptions)
            this.#ports.roots.trackRoot(p)
            this.#ports.roots.share(nextOptions, 1)
            this.#ports.dev?.added(element)
        }
        this.#ports.roots.sync()
        const self = p
        return () => this.#ports.departures.remove(self, element)
    }

    set(element: HTMLElement, layoutOptions: LayoutOptions): void {
        validateLayoutOptions(layoutOptions)
        validateMotionLayers([
            this.#ports.config.groupMotion,
            layoutOptions?.motion,
        ])
        this.#ports.participants.assertDocument(element)
        if (this.#ports.config.waapi) {
            validateWaapiOptions(layoutOptions, this.#ports.config.groupMotion)
            this.#validateWaapiNesting(element)
        }
        const p = this.#ports.participants.get(element)
        if (!p) return
        this.#updateRegistered(p, layoutOptions)
        this.#ports.roots.sync()
    }

    #updateRegistered(p: Participant, nextOptions: LayoutOptions): void {
        // only a change that draws another track retargets (§3.3 inv. 5)
        if (!Object.is(p.options.layoutKey, nextOptions.layoutKey)) {
            this.#ports.departures.resetKey(p)
        } else if (
            !sameTrackOptions(
                p.options,
                nextOptions,
                this.#ports.config.groupMotion
            )
        ) {
            p.changed = true
        }
        this.#ports.roots.share(p.options, -1)
        this.#ports.roots.share(nextOptions, 1)
        p.options = nextOptions
        p.motion = null
    }

    #validateWaapiNesting(element: HTMLElement): void {
        // the new element's root counts before it is registered
        const known = flatTree(this.#ports.roots.rootsWith(element))
        for (const other of this.#ports.participants.keys()) {
            if (
                other !== element &&
                (containsFlat(other, element, known) ||
                    containsFlat(element, other, known))
            ) {
                throw invalidOptions(
                    'type',
                    DEV
                        ? "the 'waapi' engine animates top-level participants only; a nested participant needs the 'raf' engine."
                        : ''
                )
            }
        }
    }
}
