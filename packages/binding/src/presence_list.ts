import { devKey, devWarn } from '@freestylejs/ani-core/adapter'
import type { PresenceEntry, PresenceKey } from '@freestylejs/ani-layout'
import { reconcilePresence } from '@freestylejs/ani-layout/adapter'
import { DEV } from './env'
import { ExitRegistry } from './exit_registry'
import type { PresenceContextValue } from './presence_binding'

export type PresenceMode = 'sync' | 'popLayout' | 'wait'

export type PresencePairs<T> = Array<readonly [PresenceKey, T]>

/** In `wait` mode, newcomers are not listed while a child is about to leave. */
export function retainForWait<T>(
    entries: readonly PresenceEntry<T>[],
    rawPairs: Array<readonly [PresenceKey, T]>,
    mode: 'sync' | 'popLayout' | 'wait' | undefined
): Array<readonly [PresenceKey, T]> {
    const willExit =
        mode === 'wait' &&
        entries.some(
            (entry) =>
                entry.present && !rawPairs.some(([key]) => key === entry.key)
        )
    return willExit
        ? rawPairs.filter(([key]) => entries.some((entry) => entry.key === key))
        : rawPairs
}

/** What a render of `AnimatePresence` shows. */
export interface PresenceRender<T> {
    readonly entries: readonly PresenceEntry<T>[]
    /** Those that are in the page. */
    readonly visible: readonly PresenceEntry<T>[]
    /** Newcomers wait for an exit. */
    readonly waiting: boolean
    /** By key, whether the child enters. */
    readonly enters: ReadonlyMap<PresenceKey, boolean>
}

type Enters = ReadonlyMap<PresenceKey, boolean>

const NOBODY: Enters = /*@__PURE__*/ new Map()

/**
 * One `AnimatePresence`: which children are there, enter and leave. A render
 * only works out what it would show (`render`): it may be thrown away, or wait
 * for data while the page goes on with the one before. What the page shows is
 * told apart (`entries`), before its children's effects, and exits end there.
 */
export class PresenceList<T> {
    readonly registry: ExitRegistry<T>
    /** The documents its children's elements registered from. */
    readonly documents = new Set<Document>()
    #entries: readonly PresenceEntry<T>[] = []
    /** Which children of some entries enter: worked out with them, so it goes as they do. */
    readonly #enters = new WeakMap<readonly PresenceEntry<T>[], Enters>()
    #initialRender = true
    #committedKeys = new Set<PresenceKey>()

    constructor(
        /** An exit ended: the entries are now these. */
        update: (entries: readonly PresenceEntry<T>[]) => void,
        onExitComplete: (key: PresenceKey, shown: boolean) => void
    ) {
        this.registry = new ExitRegistry<T>({
            entries: () => this.#entries,
            commit: (next) => {
                this.#enters.set(next, this.#entersOf(this.#entries))
                this.#entries = next
                update(next)
            },
            onExitComplete,
        })
    }

    #entersOf(entries: readonly PresenceEntry<T>[]): Enters {
        return this.#enters.get(entries) ?? NOBODY
    }

    /** Those the page shows, but for the exits that ended since. */
    get entries(): readonly PresenceEntry<T>[] {
        return this.#entries
    }
    set entries(entries: readonly PresenceEntry<T>[]) {
        this.#entries = entries
    }

    /** The children are `rawPairs`; `entries` are those of the render before. Nothing is kept of it. */
    render(
        entries: readonly PresenceEntry<T>[],
        rawPairs: PresencePairs<T>,
        mode: PresenceMode | undefined,
        initial: boolean | undefined
    ): PresenceRender<T> {
        const pairs = retainForWait(entries, rawPairs, mode)
        const next = reconcilePresence(entries, pairs)
        let enters = this.#entersOf(entries)
        if (next !== entries) {
            const before = enters
            const old = new Map(entries.map((entry) => [entry.key, entry]))
            enters = new Map(
                next.map(({ key, present }) => {
                    const was = old.get(key)
                    return [
                        key,
                        was === undefined
                            ? !this.#initialRender || initial === true
                            : // one that turns back comes in again
                              (present && !was.present) ||
                              (before.get(key) ?? true),
                    ]
                })
            )
            this.#enters.set(next, enters)
        }
        const waiting = mode === 'wait' && next.some((entry) => !entry.present)
        return {
            entries: next,
            visible: waiting
                ? next.filter((entry) => this.#committedKeys.has(entry.key))
                : next,
            waiting,
            enters,
        }
    }

    /** The page shows `entries`: those that leave with nothing to wait for go now. */
    commit(entries: readonly PresenceEntry<T>[]): void {
        const { registry } = this
        for (const { key, token, present } of entries) {
            if (present || registry.registrantCount(key) > 0) continue
            // one that waited for its turn in `wait` mode and never got it
            const shown = this.#committedKeys.has(key)
            if (DEV && shown) {
                // once per (AnimatePresence, departing key)
                devWarn(
                    'ANI_DEV_PRESENCE_NO_REGISTRANT',
                    DEV
                        ? `Nothing in the child "${String(key).split('\0', 1)[0]}" of an AnimatePresence calls usePresence, so there is no exit to wait for and it is removed at once. Call usePresence(motion) in the element that should exit.`
                        : '',
                    devKey(
                        registry,
                        `ANI_DEV_PRESENCE_NO_REGISTRANT:${String(key)}`
                    )
                )
            }
            registry.settle(key, token, shown)
        }
    }

    /** The page has shown a first render: what comes from now on enters. */
    shown(): void {
        this.#initialRender = false
    }

    /** The page has shown `entries`, and none waited. */
    settled(entries: readonly PresenceEntry<T>[]): void {
        this.#committedKeys = new Set(
            entries.filter(({ present }) => present).map(({ key }) => key)
        )
    }

    /** What the child of `entry` is told. */
    contextOf(
        { key, token, present }: PresenceEntry<T>,
        willEnter: boolean,
        popLayout: boolean,
        custom: unknown
    ): PresenceContextValue {
        const { registry, documents } = this
        return {
            owner: registry,
            key: String(key),
            token,
            present,
            willEnter,
            popLayout,
            custom,
            register: (document) => {
                if (document) documents.add(document)
                return registry.register(key)
            },
            unregister: (id) => registry.unregister(key, id),
            settle: () => registry.settle(key, token),
            reportExit: (id) => registry.reportExit(key, id, token),
        }
    }
}
