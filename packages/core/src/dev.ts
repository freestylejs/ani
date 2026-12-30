import { type AniDevWarningCode, docsFor } from './error'

declare const __ANI_DEV__: boolean

const warned = new WeakSet<object>()
const keys = new WeakMap<object, Map<string, object>>()

/**
 * Interned `owner` + `aspect` key object: the "once per key" unit of
 * {@link devWarn}. Kept in a WeakMap, so a warned owner can be collected.
 *
 * @internal Exported for Ani's own packages (layout, framework bindings);
 * not an application API, and its signature may change in any release.
 */
export function devKey(owner: object, aspect: string): object {
    let byAspect = keys.get(owner)
    if (byAspect === undefined) {
        byAspect = new Map()
        keys.set(owner, byAspect)
    }
    let key = byAspect.get(aspect)
    if (key === undefined) {
        key = {}
        byAspect.set(aspect, key)
    }
    return key
}

/**
 * Development-only warning channel: `console.warn` once per key with
 * `[CODE] message <docs url>`. A no-op in production builds, where the call
 * sites are guarded by `__ANI_DEV__` and dropped by the minifier.
 *
 * @internal Exported for Ani's own packages (layout, framework bindings),
 * which guard their calls with their own `DEV` flag; not an application API, and its
 * signature may change in any release.
 */
export function devWarn(
    code: AniDevWarningCode,
    message: string,
    key: object
): void {
    if (!__ANI_DEV__ || warned.has(key)) return
    warned.add(key)
    // biome-ignore lint/suspicious/noConsole: the dev warning channel
    console.warn(`[${code}] ${message} ${docsFor(code)}`)
}

const propertyOwners = new WeakMap<object, Map<string, WeakRef<object>>>()

/** What `writer` wrote on `target` is anyone's again. */
export function releaseWriter(target: object, writer: object): void {
    const owners = propertyOwners.get(target)
    if (owners === undefined) return
    for (const [property, ref] of owners) {
        const owner = ref.deref()
        if (owner === undefined || owner === writer) owners.delete(property)
    }
    if (owners.size === 0) propertyOwners.delete(target)
}

/**
 * Dev check for `ANI_DEV_CONFLICTING_WRITERS`: records `writer` as the owner
 * of `property` on `target` and warns once per target + property when a
 * different writer writes the same declaration.
 */
export function noteWriter(
    target: object,
    writer: object,
    property: string
): void {
    if (!__ANI_DEV__) return
    let owners = propertyOwners.get(target)
    if (owners === undefined) {
        owners = new Map()
        propertyOwners.set(target, owners)
    }
    const owner = owners.get(property)?.deref()
    if (owner === undefined) {
        // WeakRef: the writer owns the element's CSSStyleDeclaration, so a
        // strong value here would keep the element and writer alive through
        // the WeakMap's value after unbind.
        owners.set(property, new WeakRef(writer))
        return
    }
    if (owner === writer) return
    devWarn(
        'ANI_DEV_CONFLICTING_WRITERS',
        `"${property}" of one element is written by more than one binding: the last write of a frame wins. Move the keys into one value, or bind the second value to an element inside.`,
        devKey(target, property)
    )
}

/* ─────────────────── the Ani-owned write ledger (development) ─────────────────── */

/** Per target: each property written by Ani, with the sequence number of its last write. */
const ownedWrites = new WeakMap<object, Map<string, number>>()
/** The targets with ledger entries: strong only until the entries are cleared. */
const ownedTargets = new Set<object>()
let ownedSequence = 0
let ownedClearQueued = false

function clearOwnedWrites(cutoff: number): void {
    ownedClearQueued = false
    for (const target of ownedTargets) {
        const properties = ownedWrites.get(target)
        if (properties !== undefined) {
            for (const [property, at] of properties) {
                if (at <= cutoff) properties.delete(property)
            }
            if (properties.size > 0) continue
            ownedWrites.delete(target)
        }
        ownedTargets.delete(target)
    }
    if (ownedTargets.size > 0) queueOwnedClear()
}

function queueOwnedClear(): void {
    ownedClearQueued = true
    const cutoff = ownedSequence
    queueMicrotask(() => clearOwnedWrites(cutoff))
}

/**
 * Development-only ledger of Ani's own style writes, read by the layout
 * engine's uncaptured-change check (ARCHITECTURE §7.5) to tell an Ani write
 * from an author's. Every Ani style writer notes `(target, property)` right
 * after it writes. The entry lives until the mutation observers have seen the
 * write: the write queued their delivery microtask before this note queues
 * the clear, and an entry noted after a clear was queued is kept for the next
 * one. Keyed by target, not by writer, so a write made while a binding is
 * released or unbound is noted like any other. A no-op in production builds.
 *
 * @internal Exported for Ani's own packages; not an application API, and its
 * signature may change in any release.
 */
export function noteOwnedWrite(target: object, property: string): void {
    if (!__ANI_DEV__) return
    let properties = ownedWrites.get(target)
    if (properties === undefined) {
        properties = new Map()
        ownedWrites.set(target, properties)
    }
    properties.set(property, ++ownedSequence)
    ownedTargets.add(target)
    if (!ownedClearQueued) queueOwnedClear()
}

/**
 * The properties Ani wrote on `target` whose mutation records may still be
 * undelivered (see {@link noteOwnedWrite}), as written: camelCase from core's
 * style writer, hyphenated from the layout engine.
 *
 * @internal Exported for Ani's own packages; not an application API.
 */
export function ownedWritesOf(
    target: object
): ReadonlyMap<string, number> | undefined {
    return ownedWrites.get(target)
}
