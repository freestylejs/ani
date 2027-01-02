import { sheetOf } from '~/style/keys'
import { Core, unstyledError } from './core'
import { fail } from './fault'
import type { Motion } from './grammar'
import { DEFAULT } from './how'
import { EPSILON } from './lane'
import { type Drawing, type Render, textsOf } from './look'
import { Node, SELF } from './node'
import type { Drawable, OnlyStyles, Style } from './styles'
import { color, length } from './text'

declare const __ANI_DEV__: boolean

/** Seconds between two keyframes: the browser draws straight lines between them. */
export const SAMPLE = 1 / 120

/** A clock that never ticks: what is worked out has no time of its own. */
const STILL = {
    reducedMotion: false,
    subscribe: () => undefined,
    unsubscribe: () => undefined,
}

/** Where each key is put at 0, or `null` when one of them is not. */
function opening(motion: unknown): Record<string, unknown> | null {
    if (!(motion instanceof Node) || !motion.read || motion.deal !== null)
        return null
    const start: Record<string, unknown> = {}
    for (const [name, { steps, cycle }] of motion.read(motion, DEFAULT).keys) {
        const first = steps[0] ?? cycle!.steps[0]!
        const at = first.at + (steps.length > 0 ? 0 : cycle!.at)
        if (name === SELF || first.how !== null || at > EPSILON) return null
        start[name] = first.to
    }
    return start
}

const textual = (value: unknown): unknown =>
    typeof value === 'string'
        ? /^[-+.\d]+[a-z%]+$/.test(value)
            ? length(value)
            : color(value)
        : value

/** What `ani.keyframes` gives: the keyframes of a motion, and how long it takes. */
interface Keyframes {
    readonly duration: number
    readonly keyframes: readonly Drawing[]
}

/** Frames of a motion you play yourself. It starts from the `ani.set(...)` it begins with. */
export function keyframes<V, S extends Style>(
    motion: Motion<V>,
    render: ((value: Readonly<V>) => S & OnlyStyles<S>) | undefined
): Keyframes
export function keyframes<V>(
    motion: Motion<V> & Drawable<V, unknown>
): Keyframes
export function keyframes(motion: Motion<any>, render?: Render): Keyframes {
    const start = opening(motion)
    if (start === null)
        fail(
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? 'keyframes(motion) needs to know where every key starts: begin with ani.sequence([ani.set({ ... }), ...]).'
                : ''
        )
    for (const name in start) start[name] = textual(start[name])
    const core = new Core(start, 1, { clock: STILL }, true)
    const line = core.to(motion)
    const { duration } = line
    if (duration === Number.POSITIVE_INFINITY)
        fail(
            'ANI_INVALID_CONFIG',
            __ANI_DEV__
                ? 'keyframes(motion) needs a motion that ends: give one turn, and repeat it with `iterations`.'
                : '',
            RangeError
        )
    const unstyled = render ? undefined : core.items[0]!.shape.unstyled
    if (unstyled !== undefined) throw unstyledError(unstyled.name)
    const steps = Math.max(1, Math.ceil(duration / SAMPLE - 1e-6))
    const item = core.items[0]!
    line.pause()
    return {
        duration: steps * SAMPLE,
        keyframes: Array.from({ length: steps + 1 }, (_, i) => {
            line.seek(i * SAMPLE)
            if (render !== undefined)
                return sheetOf(render(core.value as never, 0))
            const style: Record<string, string | number> = {}
            const { declarations } = item.shape
            textsOf(declarations, item.block, [], true).forEach((text, k) => {
                style[declarations[k]!.name] = text
            })
            return style
        }),
    }
}
