import type { Groupable, RafGroup } from '@freestylejs/ani-core'
import { createAniError } from '@freestylejs/ani-core/adapter'
import {
    type ComputedRef,
    computed,
    type Ref,
    type StyleValue,
    toRaw,
    unref,
    watch,
} from 'vue'
import { DEV } from '../env'
import {
    createInitialStyle,
    type ElementRef,
    onDispose,
    resolveTarget,
    type StyleTarget,
    withResolver,
} from './element'
import type { VueAniRefOptions } from './use_ani_ref'

/** Largest index `group.bindAt` accepts (largest array index). */
const MAX_INDEX = 2 ** 32 - 2

/** One index of the group and the element it writes, if any. */
interface Slot {
    readonly index: number
    target: StyleTarget | null
    /** The callback that gave it its element last: only that one takes it back. */
    by: object | null
    unbind: (() => void) | undefined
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
    const slots = new Map<number, Slot>()
    const shown = new Map<StyleTarget, Slot>()

    const release = (slot: Slot): void => {
        if (slot.target) shown.delete(slot.target)
        slot.target = null
        slot.by = null
        slot.unbind?.()
        slot.unbind = undefined
    }

    const bind = (slot: Slot): void => {
        slot.unbind?.()
        slot.unbind =
            slot.target === null
                ? undefined
                : current.value.bindAt(
                      slot.index,
                      slot.target,
                      withResolver(options.resolver)
                  )
    }

    const refAt = (index: number) => {
        if (!Number.isInteger(index) || index < 0 || index > MAX_INDEX) {
            throw createAniError(
                RangeError,
                'ANI_INVALID_OPTIONS',
                DEV
                    ? `[useAniGroup] \`index\` must be a non-negative integer, received ${String(index)}.`
                    : ''
            )
        }
        let slot = slots.get(index)
        if (!slot) {
            slot = { index, target: null, by: null, unbind: undefined }
            slots.set(index, slot)
        }
        const mine = slot
        const by = {}
        return (value: ElementRef) => {
            const target = resolveTarget(value)
            if (target === null) {
                if (mine.by === by) release(mine)
                return
            }
            if (mine.target !== target) {
                if (mine.by === by) release(mine)
                // A keyed item moved: its old index must stop writing before
                // the new index binds the same element.
                const old = shown.get(target)
                if (old) release(old)
                release(mine)
                mine.target = target
                shown.set(target, mine)
                bind(mine)
            }
            // A new callback for the same element takes over without
            // releasing the binding between Vue patches.
            mine.by = by
        }
    }

    watch(
        current,
        () => {
            for (const slot of slots.values()) bind(slot)
        },
        { flush: 'sync' }
    )
    onDispose(() => {
        for (const slot of slots.values()) release(slot)
    })

    return { ref: refAt, style: createInitialStyle(options) }
}
