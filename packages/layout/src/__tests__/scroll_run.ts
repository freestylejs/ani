import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '../../../core/src/testing/index'
import type { Box } from '../geometry'
import { createLayoutGroup } from '../index'
import type { LayoutDriveHandle } from '../types'

/**
 * §5.7, §5.10: a page that scrolls while elements are in flight, held or on
 * their way home. A parent, its child, the child of that and a sibling are
 * changed, taken, moved and let go; nothing is drawn anywhere but where it was,
 * whatever scrolled before, in the same task or in the change itself. Run on a
 * model of the layout here, and on real pages in `tests/browser`.
 */

export const NAMES = ['parent', 'child', 'inner', 'beside'] as const
export type Name = (typeof NAMES)[number]
type Change = Partial<Box>

export type Step =
    | { readonly do: 'frames'; readonly count: number }
    | { readonly do: 'scroll'; readonly by: number }
    /** A captured change; the page scrolls by `scroll` within it. */
    | {
          readonly do: 'change'
          readonly to: readonly (readonly [Name, Change])[]
          readonly scroll?: number
      }
    | { readonly do: 'take' | 'release' | 'cancel'; readonly name: Name }
    | {
          readonly do: 'move'
          readonly name: Name
          readonly x: number
          readonly y: number
      }

export const TRANSITIONS = {
    linear: ani.curve({ duration: 0.4, ease: 'linear' }),
    out: ani.curve({ duration: 0.3, ease: 'out' }),
    spring: ani.spring({ duration: 0.4, bounce: 0.2 }),
}

export const PARENT: Partial<Record<Name, Name>> = {
    child: 'parent',
    inner: 'child',
}

/** The page the steps are played on. */
export interface Page {
    readonly element: Readonly<Record<Name, HTMLElement>>
    /** Lays each out from its parent's corner, on a page scrolled so far. */
    lay(layout: Readonly<Record<Name, Box>>, scrolled: number): void
    rect(element: HTMLElement): Box
    /** What its numbers may be off for a held element and at the end, in px. */
    readonly held: number
}

/** What a page may be scrolled by in all: no element leaves the window. */
export const SCROLL = 60
/** A jump nobody sees. */
const JUMP = 1

/** Plays the steps; returns what went wrong, in words. */
export function play(
    page: Page,
    steps: readonly Step[],
    transition: (typeof TRANSITIONS)[keyof typeof TRANSITIONS]
): readonly string[] {
    const wrong: string[] = []
    const { element } = page
    const { clock, frame } = createManualClock()
    const layout: Record<Name, Box> = {
        parent: { x: 100, y: 200, w: 300, h: 200 },
        child: { x: 20, y: 30, w: 100, h: 60 },
        inner: { x: 10, y: 10, w: 40, h: 20 },
        beside: { x: 500, y: 200, w: 100, h: 80 },
    }
    let scrolled = 0
    page.lay(layout, 0)
    const group = createLayoutGroup({
        clock,
        transition,
        reducedMotion: 'ignore',
    })
    for (const name of NAMES) group.add(element[name], { radius: false })
    const holds: Partial<Record<Name, LayoutDriveHandle>> = {}
    const isHeld = (name: Name | undefined): boolean =>
        name !== undefined &&
        (holds[name]?.state === 'held' || isHeld(PARENT[name]))
    const drawn = () =>
        NAMES.map((name) => ({ name, box: page.rect(element[name]) }))

    /** Runs `act`, in which what is drawn may move down by `by` and no more. */
    const still = (what: string, act: () => void, by = 0) => {
        const before = drawn()
        act()
        drawn().forEach(({ name, box }, i) => {
            const was = before[i]!.box
            const x = box.x + box.w / 2 - was.x - was.w / 2
            const y = box.y + box.h / 2 - was.y - was.h / 2
            const size = Math.max(
                Math.abs(box.w - was.w),
                Math.abs(box.h - was.h)
            )
            const off = Math.max(
                size,
                Math.abs(x),
                Math.min(Math.abs(y), Math.abs(y - by))
            )
            if (!(off <= JUMP))
                wrong.push(`${what}: ${name} jumped by ${off.toFixed(2)}`)
        })
    }
    /** Where every held element is, if the next frame has to draw it there. */
    let point: readonly { name: Name; box: Box }[] | null = null
    const held = () =>
        drawn().filter(({ name }) => holds[name]?.state === 'held')
    const frames = (count: number, what: string) => {
        for (let i = 0; i < count; i++) {
            frame(1000 / 60)
            for (const { name, box } of point ?? []) {
                if (!isHeld(name)) continue
                const now = page.rect(element[name])
                const off = Math.max(
                    Math.abs(now.x + now.w / 2 - box.x - box.w / 2),
                    Math.abs(now.y + now.h / 2 - box.y - box.h / 2)
                )
                if (!(off <= page.held))
                    wrong.push(`${what}: ${name} left its point by ${off}`)
            }
            point = null
        }
    }
    const commit = (
        what: string,
        to: readonly (readonly [Name, Change])[],
        by: number
    ) => {
        // a scroll no frame has drawn yet: the change may draw a held element
        // at its point again
        if (point) frames(1, what)
        still(
            what,
            () => {
                group.capture()
                for (const [name, box] of to)
                    layout[name] = { ...layout[name], ...box }
                scrolled += by
                page.lay(layout, scrolled)
                void group.flush()
            },
            -by
        )
    }

    steps.forEach((step, i) => {
        const what = `${i} ${step.do}`
        if (step.do === 'frames') frames(step.count, what)
        if (step.do === 'scroll') {
            point ??= held()
            scrolled += step.by
            page.lay(layout, scrolled)
        }
        if (step.do === 'change') commit(what, step.to, step.scroll ?? 0)
        if (step.do === 'take') {
            if (holds[step.name]?.state === 'held') return
            // one inside another that is held is refused
            still(what, () => {
                try {
                    holds[step.name] = group.take(element[step.name])
                } catch {}
            })
            point = [
                ...(point ?? []),
                ...held().filter(({ name }) => name === step.name),
            ]
        }
        // the point of a hold that ended is none of the next one
        if (step.do === 'release' || step.do === 'cancel')
            point = point?.filter(({ name }) => name !== step.name) ?? null
        const hold = 'name' in step ? holds[step.name] : undefined
        if (hold?.state !== 'held') return
        if (step.do === 'move') {
            hold.move({ x: step.x, y: step.y })
            point = null
            frames(1, what)
        }
        if (step.do === 'release')
            still(what, () => hold.release({ x: 0, y: 0 }))
        if (step.do === 'cancel') still(what, () => hold.cancel())
    })
    for (const name of NAMES) {
        const hold = holds[name]
        if (hold?.state === 'held')
            still('last release', () => hold.release({ x: 0, y: 0 }))
    }
    point = null
    commit('last change', [], 0)
    frames(200, 'end')
    for (const { name, box } of drawn()) {
        const to = homeOf(layout, name, scrolled)
        const off = Math.max(
            Math.abs(box.x - to.x),
            Math.abs(box.y - to.y),
            Math.abs(box.w - to.w),
            Math.abs(box.h - to.h)
        )
        if (!(off <= page.held))
            wrong.push(`end: ${name} is ${off} off its layout`)
    }
    if (group.stats.holds !== 0) wrong.push('end: a hold is left')
    group.dispose()
    return wrong
}

/** Where an element is laid out on the screen. */
export function homeOf(
    layout: Readonly<Record<Name, Box>>,
    name: Name,
    scrolled: number
): Box {
    const parent = PARENT[name]
    const at = parent
        ? homeOf(layout, parent, scrolled)
        : { x: 0, y: -scrolled }
    const box = layout[name]
    return { ...box, x: box.x + at.x, y: box.y + at.y }
}

const change = (
    to: readonly (readonly [Name, Change])[],
    by?: number
): Step => ({ do: 'change', to, scroll: by })
const take = (name: Name): Step => ({ do: 'take', name })
const release = (name: Name): Step => ({ do: 'release', name })
const move = (name: Name, x: number, y: number): Step => ({
    do: 'move',
    name,
    x,
    y,
})
const wait = (count: number): Step => ({ do: 'frames', count })
const scroll = (by: number): Step => ({ do: 'scroll', by })
const MOVED = change([['parent', { x: 220 }]])
const OTHER = change([['beside', { w: 140 }]])

/** Each ends with a change that changes nothing, in the task of its last step. */
export const CASES: readonly (readonly [string, readonly Step[]])[] = [
    [
        'held, and let go after a scroll',
        [take('beside'), scroll(50), wait(3), release('beside'), wait(3)],
    ],
    [
        'held away from home, and let go after a scroll no frame has drawn',
        [
            take('parent'),
            move('parent', 0, 30),
            scroll(50),
            release('parent'),
            wait(3),
        ],
    ],
    [
        'held, and a change after a scroll',
        [take('parent'), scroll(-47), OTHER, wait(3)],
    ],
    [
        'on its way home, and a change after a scroll',
        [
            take('child'),
            move('child', 40, 30),
            release('child'),
            wait(4),
            scroll(50),
            OTHER,
            wait(3),
        ],
    ],
    [
        'let go, and a scroll before any frame',
        [take('child'), move('child', 40, 30), release('child'), scroll(50)],
    ],
    [
        'taken in flight after a scroll',
        [MOVED, wait(6), scroll(50), take('parent'), wait(3)],
    ],
    [
        'taken in flight after a scroll, and a change',
        [MOVED, wait(6), scroll(50), take('parent'), OTHER, wait(3)],
    ],
    [
        'taken under a parent in flight after a scroll',
        [
            change([['parent', { w: 400 }]]),
            wait(6),
            scroll(50),
            take('child'),
            wait(3),
        ],
    ],
    [
        'on its way in a parent that grows after a scroll',
        [
            change([['child', { x: 160 }]]),
            wait(6),
            scroll(15),
            wait(1),
            change([['parent', { w: 600 }]]),
            wait(3),
        ],
    ],
    [
        'on its way as the change itself scrolls',
        [MOVED, wait(6), change([['child', { h: 90 }]], 40), wait(3)],
    ],
]

const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

/** A random run: every change is captured, and the page scrolls anywhere in it. */
export function steps(seed: number): readonly Step[] {
    const next = random(seed)
    const pick = <T>(from: readonly T[]): T =>
        from[Math.floor(next() * from.length)]!
    let scrolled = 0
    const by = () => {
        const to = Math.round((next() * 2 - 1) * SCROLL)
        const step = to - scrolled
        scrolled = to
        return step
    }
    const size: Record<Name, readonly [number, number]> = {
        parent: [300, 200],
        child: [100, 60],
        inner: [40, 20],
        beside: [100, 80],
    }
    const box = (name: Name): Change => {
        const at: { x?: number; y?: number; w?: number; h?: number } = {}
        const times = [0.5, 0.8, 1, 1.004, 1.3, 2]
        if (next() < 0.5) at.w = size[name][0] * pick(times)
        if (next() < 0.5) at.h = size[name][1] * pick(times)
        if (next() < 0.5) at.x = Math.round(next() * 150)
        if (next() < 0.4) at.y = 100 + Math.round(next() * 100)
        return at
    }
    const to = () =>
        Array.from({ length: 1 + Math.floor(next() * 2) }, () => {
            const name = pick(NAMES)
            return [name, box(name)] as const
        })
    return Array.from({ length: 5 + Math.floor(next() * 12) }, (): Step => {
        const roll = next()
        if (roll < 0.3) return wait(1 + Math.floor(next() * next() * 14))
        if (roll < 0.5) return scroll(by())
        if (roll < 0.62) return { do: 'change', to: to() }
        if (roll < 0.7) return { do: 'change', to: to(), scroll: by() }
        const name = pick(NAMES)
        if (roll < 0.84) return { do: 'take', name }
        if (roll < 0.9)
            return {
                do: 'move',
                name,
                x: Math.round(next() * 40),
                y: Math.round(next() * 40),
            }
        return { do: pick(['release', 'cancel'] as const), name }
    })
}
