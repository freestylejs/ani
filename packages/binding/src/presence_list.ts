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
}

/** One `AnimatePresence`: which children are there, enter and leave. */
export class PresenceList<T> {
    readonly registry: ExitRegistry<T>
    /** The documents its children's elements registered from. */
    readonly documents = new Set<Document>()
    #entries: readonly PresenceEntry<T>[] = []
    /** What `onExitComplete` is about to be told of. */
    #leaving: readonly PresenceEntry<T>[] = []
    readonly #willEnter = new Map<PresenceKey, boolean>()
    #initialRender = true
    #committedKeys = new Set<PresenceKey>()

    constructor(
        /** An exit ended: the entries are now these. */
        update: (entries: readonly PresenceEntry<T>[]) => void,
        onExitComplete: (key: PresenceKey, item: T) => void
    ) {
        this.registry = new ExitRegistry<T>({
            entries: () => this.#entries,
            commit: (next) => {
                this.#leaving = this.#entries.filter(
                    (entry) => !next.includes(entry)
                )
                this.#entries = next
                update(next)
            },
            forget: (key) => {
                this.#willEnter.delete(key)
            },
            onExitComplete: (key) => {
                const [gone] = this.#leaving
                this.#leaving = []
                if (gone) onExitComplete(key, gone.item)
            },
        })
    }

    /** Those of the last render, but for the exits that ended since. */
    get entries(): readonly PresenceEntry<T>[] {
        return this.#entries
    }

    /** The children are `rawPairs`; `entries` are those of the render before. */
    render(
        entries: readonly PresenceEntry<T>[],
        rawPairs: PresencePairs<T>,
        mode: PresenceMode | undefined,
        initial: boolean | undefined
    ): PresenceRender<T> {
        const pairs = retainForWait(entries, rawPairs, mode)
        const next = reconcilePresence(entries, pairs)
        for (const [key] of pairs) {
            if (!this.#willEnter.has(key)) {
                this.#willEnter.set(
                    key,
                    !this.#initialRender || initial === true
                )
            } else if (
                entries.some((entry) => !entry.present && entry.key === key)
            ) {
                this.#willEnter.set(key, true)
                this.registry.reenter(key)
            }
        }
        this.#entries = next
        const waiting = mode === 'wait' && next.some((entry) => !entry.present)
        return {
            entries: next,
            visible: waiting
                ? next.filter((entry) => this.#committedKeys.has(entry.key))
                : next,
            waiting,
        }
    }

    /** Whether the child of `key` enters. */
    enters(key: PresenceKey): boolean {
        return this.#willEnter.get(key) ?? true
    }

    /** The page shows `entries`: those that leave with nothing to wait for go now. */
    commit(entries: readonly PresenceEntry<T>[]): void {
        const { registry } = this
        for (const { key, token, present } of entries) {
            if (present || registry.registrantCount(key) > 0) continue
            if (DEV && this.#committedKeys.has(key)) {
                // once per (AnimatePresence, departing key)
                devWarn(
                    'ANI_DEV_PRESENCE_NO_REGISTRANT',
                    DEV
                        ? `AnimatePresence has no usePresence registrant for "${String(key)}"; releasing it now.`
                        : '',
                    devKey(
                        registry,
                        `ANI_DEV_PRESENCE_NO_REGISTRANT:${String(key)}`
                    )
                )
            }
            registry.settle(key, token)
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
