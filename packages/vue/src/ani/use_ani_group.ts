import type { Groupable, RafGroup } from '@freestylejs/ani-core'
import { createAniError } from '@freestylejs/ani-core/adapter'
import {
    type ComputedRef,
    computed,
    getCurrentScope,
    onScopeDispose,
    type Ref,
    type StyleValue,
    toRaw,
    unref,
    watch,
} from 'vue'
import { DEV } from '../env'
import {
    createElementBinder,
    createInitialStyle,
    type ElementBinder,
    type ElementRef,
    resolveTarget,
    type StyleTarget,
    withResolver,
} from './element'
import type { VueAniRefOptions } from './use_ani_ref'

/** Largest index `group.bindAt` accepts (largest array index). */
const MAX_INDEX = 2 ** 32 - 2

interface Attachment {
    target: StyleTarget | null
}

interface ElementOwner {
    readonly index: number
    readonly target: StyleTarget
    readonly attachment: Attachment
}

/**
 * Element refs for a group: `<li :ref="ref(i)" :style="style">`.
 *
 * `ref(index)` returns a new attachment callback that binds its element to
 * target `index` through `group.bindAt`. An element has one index owner;
 * stale callbacks cannot release a newer attachment. `group` may be a group
 * or a ref of one; swaps rebind every element. Never disposes a group it is given.
 */
export function useAniGroup<G extends Groupable>(
    group: RafGroup<G> | Ref<RafGroup<G>>,
    options: VueAniRefOptions<G> = {}
): {
    ref: (index: number) => (element: ElementRef) => void
    style: ComputedRef<StyleValue | undefined>
} {
    const current = computed(() => toRaw(unref(group)))
    const binders = new Map<number, ElementBinder>()
    const ownersByIndex = new Map<number, ElementOwner>()
    const ownersByElement = new Map<StyleTarget, ElementOwner>()

    const binderAt = (index: number): ElementBinder => {
        let binder = binders.get(index)
        if (!binder) {
            binder = createElementBinder((target) =>
                current.value.bindAt(
                    index,
                    target,
                    withResolver(options.resolver)
                )
            )
            binders.set(index, binder)
        }
        return binder
    }

    const releaseOwner = (owner: ElementOwner): void => {
        if (ownersByIndex.get(owner.index) !== owner) return
        binders.get(owner.index)?.set(null)
        ownersByIndex.delete(owner.index)
        if (ownersByElement.get(owner.target) === owner)
            ownersByElement.delete(owner.target)
        owner.attachment.target = null
    }

    const refAt = (index: number) => {
        // errors.mdx: a wrong type is a TypeError, a number out of range a
        // RangeError (as core `bindAt`)
        if (
            typeof index !== 'number' ||
            !Number.isInteger(index) ||
            index < 0 ||
            index > MAX_INDEX
        ) {
            throw createAniError(
                typeof index === 'number' ? RangeError : TypeError,
                'ANI_INVALID_OPTIONS',
                DEV
                    ? `[useAniGroup] \`index\` must be a non-negative integer, received ${String(index)}.`
                    : ''
            )
        }
        const binder = binderAt(index)
        const attachment: Attachment = { target: null }
        return (value: ElementRef) => {
            const target = resolveTarget(value)
            if (!target) {
                const owner = ownersByIndex.get(index)
                if (
                    owner?.attachment === attachment &&
                    owner.target === attachment.target
                )
                    releaseOwner(owner)
                attachment.target = null
                return
            }

            const atIndex = ownersByIndex.get(index)
            if (
                attachment.target === target &&
                atIndex?.attachment === attachment &&
                atIndex.target === target
            )
                return

            if (atIndex?.attachment === attachment) releaseOwner(atIndex)

            const atElement = ownersByElement.get(target)
            if (atElement) {
                if (atElement.index === index) {
                    // A new callback for the same element/index takes over
                    // without releasing the binding between Vue patches.
                    ownersByIndex.delete(index)
                    ownersByElement.delete(target)
                    atElement.attachment.target = null
                } else {
                    // A keyed item moved: its old index must stop writing
                    // before the new index binds the same element.
                    releaseOwner(atElement)
                }
            }

            const remainingAtIndex = ownersByIndex.get(index)
            if (remainingAtIndex) releaseOwner(remainingAtIndex)

            const owner: ElementOwner = { index, target, attachment }
            binder.set(value)
            ownersByIndex.set(index, owner)
            ownersByElement.set(target, owner)
            attachment.target = target
        }
    }

    watch(
        current,
        () => {
            for (const binder of binders.values()) binder.rebind()
        },
        { flush: 'sync' }
    )
    if (getCurrentScope()) {
        onScopeDispose(() => {
            for (const binder of binders.values()) binder.dispose()
            ownersByIndex.clear()
            ownersByElement.clear()
        })
    }

    return { ref: refAt, style: createInitialStyle(options) }
}
