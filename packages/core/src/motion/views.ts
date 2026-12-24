/** What the functions of an application draw, asked beside its drawing: whether it is another picture. */
import type { Core } from './core'
import type { Said } from './link'

/** What an item is at one moment, to draw it by. */
export interface View {
    readonly index: number
    readonly value: never
}

/** The first `count` items as they are, and as they will be. */
export function viewsOf(core: Core, count: number): View[] {
    const { value, target } = core
    return [value, target].flatMap((all) =>
        (core.one ? [all] : (all as readonly unknown[]).slice(0, count)).map(
            (one, index) => ({ index, value: one as never })
        )
    )
}

/** What the functions of `said` draw of each view. `same`: given, so an app that says nothing of the kind ships none. */
export function draw(
    { render, parts }: Said,
    views: readonly View[],
    same: (a: unknown, b: unknown) => boolean
): unknown[] {
    return [...Object.values(parts ?? {}), render].flatMap((one) => {
        if (one === undefined) return []
        let last: View | null = null
        const looks: unknown[] = []
        for (const view of views) {
            // rows that stand alike look alike
            if (
                last === null ||
                one.length > 1 ||
                !same(view.value, last.value)
            )
                try {
                    looks.push(one(view.value, view.index))
                } catch {
                    // told where it is drawn
                    looks.push(null)
                }
            last = view
        }
        return looks
    })
}
