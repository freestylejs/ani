import type { LayoutOptions } from '@freestylejs/ani-layout'
import { layoutMotioned } from '@freestylejs/ani-layout/adapter'

/** `transition` and `delay`, as the engine reads them. */
export function moving({
    transition,
    delay,
}: Pick<LayoutOptions, 'transition' | 'delay'>) {
    return layoutMotioned({ transition, delay }).motion
}
