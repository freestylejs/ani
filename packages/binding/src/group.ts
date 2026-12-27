import { devKey, devWarn } from '@freestylejs/ani-core/adapter'
import type { SnapReason } from '@freestylejs/ani-layout'
import type { EngineGroupOptions } from '@freestylejs/ani-layout/adapter'
import { DEV } from './env'
import {
    createLayoutScope,
    type LayoutContextValue,
    type LayoutScope,
} from './scopes'

/** Read from the outermost group only; a change re-creates the scope. */
const SCOPE_OPTIONS = [
    'clock',
    'reducedMotion',
    'threshold',
    'maxNodes',
    'maxParticipants',
    'retain',
    'onSnap',
    'engine',
] as const

/** What a group says of its scope. */
export type ScopeProps = {
    readonly [K in (typeof SCOPE_OPTIONS)[number]]?:
        | EngineGroupOptions[K]
        | undefined
}

/** The values that re-create the scope when one changes: `onSnap` is read when it is called. */
function keyOf(props: ScopeProps): readonly unknown[] {
    return SCOPE_OPTIONS.map((name) => {
        if (name === 'onSnap') return null
        const value = props[name]
        // by value: an inline `{ maxDuration }` is a new object every render
        return name === 'reducedMotion' && typeof value === 'object'
            ? (value as { maxDuration: number }).maxDuration
            : value
    })
}

/** The scope the outermost group owns. */
export class OwnedScope {
    readonly scope: LayoutScope
    /** What the group's last render said. */
    #props: ScopeProps
    /** What the scope was created with, by {@link keyOf}. */
    #key: readonly unknown[]
    #disposing = false

    constructor(props: ScopeProps) {
        this.#props = props
        this.#key = keyOf(props)
        this.scope = createLayoutScope(this.#options(props))
    }

    #options(props: ScopeProps): EngineGroupOptions {
        const given: Record<string, unknown> = {}
        for (const name of SCOPE_OPTIONS)
            if (props[name] !== undefined) given[name] = props[name]
        given.onSnap = (element: HTMLElement, reason: SnapReason) =>
            this.#props.onSnap?.(element, reason)
        return given
    }

    /** Render. */
    render(props: ScopeProps): void {
        this.#props = props
    }

    /** `props` is what the page shows: other options make another core group. */
    commit(props: ScopeProps): void {
        const key = keyOf(props)
        if (key.every((value, i) => Object.is(value, this.#key[i]))) return
        this.#key = key
        this.scope.recreate(this.#options(props))
    }

    /** The group is there. What it returns disposes the scope, unless the group is back by the end of the task. */
    hold(): () => void {
        this.#disposing = false
        return () => {
            this.#disposing = true
            queueMicrotask(() => {
                if (this.#disposing) this.scope.dispose()
            })
        }
    }
}

/** The namespace of a group: its `id` after those around it. */
export const namespaceOf = (
    parent: LayoutContextValue | null,
    id: string | undefined
): string | undefined =>
    id === undefined
        ? parent?.namespace
        : parent?.namespace === undefined
          ? id
          : `${parent.namespace}/${id}`

/**
 * `ANI_DEV_LAYOUT_NESTED_GROUP_OPTION`, once per nested group (ARCHITECTURE
 * §7.5): `group` is an object of its own.
 */
export function warnNested(group: object, props: ScopeProps): void {
    if (!DEV || SCOPE_OPTIONS.every((name) => props[name] === undefined)) return
    devWarn(
        'ANI_DEV_LAYOUT_NESTED_GROUP_OPTION',
        DEV
            ? `A nested LayoutGroup joins its outermost group's scope: ${SCOPE_OPTIONS.join(', ')} are read from the outermost group only. Set them there.`
            : '',
        devKey(group, 'ANI_DEV_LAYOUT_NESTED_GROUP_OPTION')
    )
}
