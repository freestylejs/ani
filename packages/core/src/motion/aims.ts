import { fail, MOTION, shown, TARGET, VELOCITY } from './fault'
import type { How } from './how'
import { isFields, Node, offsetOf, SELF } from './node'
import type { Run } from './run'
import type { Item, Key } from './shape'

declare const __ANI_DEV__: boolean

const NONE = null as unknown as Item

/**
 * What a timeline starts, listed and checked before anything changes: an
 * entry a key, with the numbers it goes to and its way, or its plan and
 * `null`. Used again by the next call.
 */
export class Aims {
    readonly items: Item[] = []
    readonly keys: Key[] = []
    readonly goals: unknown[] = []
    readonly hows: (How | null)[] = []
    /** How long the item waits. */
    readonly waits: number[] = []
    /** What it leaves with; `undefined`: the speed it has. */
    readonly speeds: unknown[] = []
    size = 0
    /** The seconds its steps take as written. */
    written = 0
    /** It is one step a key, with no wait. */
    pose = false

    /** Lists what `run` starts in every item it moves. */
    list(run: Run): this {
        const { core, motion, only, speeds } = run
        const { items, one } = core
        const count = items.length
        const how = run.how ?? core.how
        if (only >= 0) core.assertItem(only)
        const from = firstOf(only)
        this.size = 0
        this.written = 0
        this.pose = true
        let staggered: Node | null = null
        let dealt: readonly unknown[] | null = null
        let target = motion
        if (motion instanceof Node && motion.deal !== null) {
            if (one || only >= 0) rejectEach()
            // a stagger over all of them needs no dealing
            if (motion.kind === 'each' && from === 0) {
                staggered = motion
                target = motion.body
            } else
                dealt = once(run, 3 * count, () =>
                    motion.deal!(motion, count, how, from)
                )
        }
        const until = only < 0 ? count : only + 1
        for (let i = from; i < until; i++) {
            const wait =
                staggered === null
                    ? 0
                    : once(run, 3 * i + 1, () =>
                          offsetOf(staggered.amount, i, count)
                      )
            const own =
                dealt === null
                    ? typeof target === 'function'
                        ? once(run, 3 * i, () => target(i, count))
                        : target
                    : dealt[i]
            const first = this.size
            const span = wait + this.aim(items[i]!, own, how, wait)
            if (wait > 0) this.pose = false
            if (span > this.written) this.written = span
            if (speeds !== undefined)
                this.leave(
                    items[i]!,
                    typeof speeds === 'function'
                        ? once(run, 3 * i + 2, () => speeds(i, count))
                        : speeds,
                    first
                )
        }
        // a wait alone is as long as it says
        if (this.size === 0) this.pose = false
        return this
    }

    /** Forgets the items: kept for the next call, it holds no value's. */
    clear(): this {
        for (let i = 0; i < this.size; i++) this.items[i] = NONE
        return this
    }

    private put(
        item: Item,
        key: Key,
        goal: unknown,
        how: How | null,
        wait: number
    ): void {
        const n = this.size++
        this.items[n] = item
        this.keys[n] = key
        this.goals[n] = goal
        this.hows[n] = how
        this.waits[n] = wait
        this.speeds[n] = undefined
        if (how === null) this.pose = false
    }

    /** Lists what `motion` starts in `item`. Returns its written length. */
    private aim(item: Item, motion: unknown, how: How, wait: number): number {
        let target = motion
        let way = how
        if (target instanceof Node) {
            if (target.deal !== null) rejectEach()
            if (target.read !== null) {
                const { keys, span } = target.read(target, how)
                for (const [name, plan] of keys) {
                    if (name === SELF)
                        fail(
                            'ANI_INVALID_CONFIG',
                            __ANI_DEV__
                                ? 'this motion names no key: use it as a field, like { scale: motion }.'
                                : ''
                        )
                    const key = item.key(name, MOTION)
                    this.put(item, key, item.plan(key, plan), null, wait)
                }
                return span
            }
            way = target.how ?? how
            target = target.body
        }
        if (!isFields(target))
            fail(
                'ANI_INVALID_NODE',
                __ANI_DEV__
                    ? `to() takes values like { opacity: 1 } or a motion, received ${shown(target)}.`
                    : ''
            )
        let longest = 0
        for (const name in target) {
            const key = item.key(name, TARGET)
            const field = target[name]
            // a key left open names nothing
            if (field === undefined) continue
            let goal = field
            let step = way
            if (field instanceof Node) {
                if (field.deal !== null) rejectEach()
                if (field.read !== null || isFields(field.body)) {
                    const span = this.field(item, key, field, way, wait)
                    if (span > longest) longest = span
                    continue
                }
                step = field.how ?? way
                goal = field.body
            }
            const numbers = item.numbers(key, goal, TARGET)
            this.put(item, key, numbers, step, wait)
            if (step.duration > longest) longest = step.duration
        }
        return longest
    }

    /** A field that is a motion of its own. */
    private field(
        item: Item,
        key: Key,
        field: Node,
        how: How,
        wait: number
    ): number {
        const read = field.read?.(field, how)
        const named = read?.keys.find(([name]) => name !== SELF)
        if (read === undefined || named !== undefined)
            fail(
                'ANI_INVALID_CONFIG',
                __ANI_DEV__
                    ? `"${key.name}" is one value, its motion names a key (${named?.[0] ?? Object.keys(field.body as object).join(', ')}).`
                    : ''
            )
        for (const [, plan] of read.keys)
            this.put(item, key, item.plan(key, plan), null, wait)
        return read.span
    }

    /** Gives the entries of an item, from `first` on, the speeds they leave with. */
    private leave(
        item: Item,
        speeds: Readonly<Record<string, unknown>>,
        first: number
    ): void {
        for (const name in speeds) {
            if (speeds[name] === undefined) continue
            const key = item.key(name, VELOCITY)
            const at = this.keys.indexOf(key, first)
            if (at < 0 || at >= this.size)
                fail(
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `\`velocity\` names "${name}", which this motion does not move.`
                        : ''
                )
            const speed = speeds[name]
            const numbers = [speed].flat()
            if (numbers.length !== key.size || !numbers.every(Number.isFinite))
                fail(
                    'ANI_INVALID_CONFIG',
                    __ANI_DEV__
                        ? `the velocity of "${name}" is ${key.size > 1 ? `${key.size} finite numbers` : 'a finite number'}.`
                        : '',
                    RangeError
                )
            this.speeds[at] = speed
        }
    }
}

/** Which item `only` names first: one of 0 or more is that item, `-1 - n` every item from `n` on. */
export const firstOf = (only: number): number => (only < 0 ? -1 - only : only)

export function rejectEach(): never {
    fail(
        'ANI_INVALID_CONFIG',
        __ANI_DEV__
            ? 'ani.stagger(motion, ...) moves a list: give one value the motion itself.'
            : ''
    )
}

/** What a function of the definition gives, asked once a timeline. */
function once<T>(run: Run, place: number, ask: () => T): T {
    const count = run.core.items.length
    if (run.answers === null || run.answers.count !== count)
        run.answers = { count, given: [] }
    const { given } = run.answers
    if (!(place in given)) given[place] = ask()
    return given[place] as T
}
