import { layoutMotioned } from '@freestylejs/ani-layout/adapter'
import type { LayoutOptions } from '@freestylejs/ani-layout/next'

/** `transition` and `delay`, as the engine reads them. */
export function moving({
    transition,
    delay,
}: Pick<LayoutOptions, 'transition' | 'delay'>) {
    return layoutMotioned({ transition, delay }).motion
}
