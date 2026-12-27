/** One page, written once for React and once for Solid, and what may happen to it. */

import type { Clock } from '@freestylejs/ani-core'
import { ani } from '@freestylejs/ani-core/next'

export interface State {
    readonly goal: number
    readonly way: number
    readonly look: number
    /** The second element of the card. */
    readonly shown: boolean
    readonly rows: number
    readonly picked: number
    readonly items: readonly string[]
    readonly tall: string | null
    readonly custom: number
    readonly tab: string | null
    readonly mode: 'sync' | 'popLayout' | 'wait'
    readonly initial: boolean
    /** Where two shared elements are: before the rest, after it, or nowhere. */
    readonly place: 0 | 1 | 2
    /** What draws the rows, and one part of each. */
    readonly tint: number
    /** How many rows have a value, where the page says. */
    readonly count: number | undefined
}

/** What a page gives whoever plays with it. */
export interface Handles {
    card: { to(goal: object): unknown; stop(): void; set(value: object): void }
    list: { set(value: object): void; count: number }
    finish(): void
    update(fn: () => void): void
    /** Exits that ended, in turn. */
    readonly log: string[]
}

export interface PageProps {
    readonly state: State
    readonly clock: Clock
    readonly handles: Handles
}

const line = (duration: number) => ani.curve({ duration, ease: 'linear' })
export const START = { opacity: 0, translateY: 20 }
export const WAYS = [
    line(1),
    ani.spring({ duration: 0.5, bounce: 0.2 }),
    ani.curve({ duration: 0.3, ease: 'out' }),
]
export const GOALS = [
    { opacity: 0, translateY: 20 },
    { opacity: 1, translateY: 0 },
    ani.sequence([
        ani.to({ opacity: 0.5 }, line(0.3)),
        ani.to({ opacity: 1, translateY: 5 }),
    ]),
    { opacity: 0.25 },
]
export const LOOKS = [
    {
        dim: ({ opacity }: { opacity: number }) => ({ opacity: opacity / 2 }),
    },
    {
        dim: ({ opacity }: { opacity: number }) => ({
            opacity: 1 - opacity,
        }),
    },
]
/** What the rows look like: as they are, or drawn by functions of the page. */
export const drawOf = (tint: number) =>
    tint === 0
        ? {}
        : {
              render: ({ opacity }: { opacity: number }, i: number) => ({
                  opacity,
                  left: `${i * tint}px`,
              }),
              parts: {
                  dot: ({ opacity }: { opacity: number }) => ({
                      width: `${opacity * tint}px`,
                  }),
              },
          }
export const toOf = (picked: number) => (i: number) => ({
    opacity: i === picked ? 1 : 0.5,
})
export const FADE = { enter: { opacity: 1 }, exit: { opacity: 0 } }
export const SLIDE = {
    enter: ani.to({ opacity: 1, translateX: 0 }, line(0.4)),
    exit: { opacity: 0, translateX: 30 },
    initial: { translateX: -10 },
}
export const SOFT = WAYS[1]!

const KEYS = ['a', 'b', 'c', 'd', 'e']

export const FIRST: State = {
    goal: 0,
    way: 0,
    look: 0,
    shown: true,
    rows: 3,
    picked: 0,
    items: ['a', 'b', 'c'],
    tall: null,
    custom: 0,
    tab: 'one',
    mode: 'sync',
    initial: false,
    place: 0,
    tint: 0,
    count: undefined,
}

export type Step =
    | { readonly kind: 'state'; readonly state: State }
    | { readonly kind: 'frames'; readonly count: number; readonly dt: number }
    | { readonly kind: 'card'; readonly goal: object }
    | { readonly kind: 'set'; readonly value: object }
    | { readonly kind: 'stop' }
    | { readonly kind: 'finish' }
    | { readonly kind: 'update'; readonly state: State }

/** A program a seed: the first state, and what happens then. */
export function programOf(seed: number, length: number) {
    let at = seed * 2654435761
    const random = (): number => {
        at = (at + 0x6d2b79f5) | 0
        let t = Math.imul(at ^ (at >>> 15), 1 | at)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
    const below = (n: number): number => Math.floor(random() * n)
    const pick = <T>(of: readonly T[]): T => of[below(of.length)]!
    const items = (): string[] => {
        const left = [...KEYS]
        const taken: string[] = []
        for (let n = below(6); n > 0; n--)
            taken.push(...left.splice(below(left.length), 1))
        return taken
    }
    const change = (state: State): State => {
        const next: { -readonly [K in keyof State]: State[K] } = { ...state }
        for (let n = 1 + below(3); n > 0; n--) {
            const what = below(13)
            if (what === 0) next.goal = below(GOALS.length)
            else if (what === 1) next.way = below(WAYS.length)
            else if (what === 2) next.look = below(LOOKS.length)
            else if (what === 3) next.shown = !next.shown
            else if (what === 4) next.rows = below(5)
            else if (what === 5) next.picked = below(4)
            else if (what === 6) next.items = items()
            else if (what === 7) next.tall = pick([...KEYS, null])
            else if (what === 8) next.custom = below(3)
            else if (what === 9) next.tab = pick(['one', 'two', null])
            else if (what === 10) next.place = pick([0, 1, 2] as const)
            // a page that draws its rows goes on to: React gives a part made again the style of before
            else if (what === 11) next.tint = state.tint && 1 + below(2)
            else next.count = pick([undefined, 1, 3, 4, 6])
        }
        // React itself writes the style of an element that has no value to draw it
        if (next.tint > 0 && (next.count ?? 4) < 4) next.count = undefined
        return next
    }
    const first: State = {
        ...change({ ...FIRST, tint: below(3) }),
        mode: pick(['sync', 'popLayout', 'wait']),
        initial: random() < 0.5,
    }
    const steps: Step[] = []
    let state = first
    for (let i = 0; i < length; i++) {
        const what = random()
        if (what < 0.45) {
            state = change(state)
            steps.push({ kind: 'state', state })
        } else if (what < 0.85)
            steps.push({
                kind: 'frames',
                count: (1 + below(12)) * pick([1, 3, 6]),
                // a clock learns how long a frame of the page is, from frames only one of them may have
                dt: 16,
            })
        else if (what < 0.89)
            steps.push({ kind: 'card', goal: { opacity: random() } })
        else if (what < 0.92)
            steps.push({ kind: 'set', value: { translateY: below(9) } })
        else if (what < 0.94) steps.push({ kind: 'stop' })
        else if (what < 0.96) steps.push({ kind: 'finish' })
        else {
            state = change(state)
            steps.push({ kind: 'update', state })
        }
    }
    return { first, steps }
}

/* ───────────── a page that jsdom can lay out ───────────── */

const number = (text: string | undefined): number =>
    Number.parseFloat(text ?? '') || 0

/** Rows of `<ul>` stack, 20 pixels each and 50 for a tall one; one that is lifted takes no room. */
function boxOf(element: HTMLElement): DOMRect {
    const parent = element.parentElement
    let top = 0
    let height = 200
    if (element.tagName === 'LI' && parent) {
        height = element.dataset.tall === 'true' ? 50 : 20
        if (element.style.position === 'absolute')
            top = number(element.style.top)
        else
            for (const other of parent.children) {
                if (other === element) break
                const { style, dataset } = other as HTMLElement
                if (style.position !== 'absolute')
                    top += dataset.tall === 'true' ? 50 : 20
            }
    }
    const [x = '0', y = '0'] = element.style.translate.split(' ')
    const [sx = '1', sy = sx] = (element.style.scale || '1').split(' ')
    return new DOMRect(
        number(x),
        top + number(y),
        100 * number(sx),
        height * number(sy)
    )
}

export function layOut(): () => void {
    const { prototype } = HTMLElement
    // what a browser says of transforms, without which nothing is moved by layout
    const computed = window.getComputedStyle
    const shimmed = (element: Element) => {
        const style = computed.call(window, element)
        const read = style.getPropertyValue
        const { translate, scale, transform } = (element as HTMLElement).style
        for (const [name, value] of Object.entries({
            transform: transform || 'none',
            transformOrigin: '0px 0px',
            translate: translate || 'none',
            scale: scale || 'none',
            rotate: 'none',
            getPropertyValue: (name: string) =>
                name.endsWith('-radius') ? '0px' : read.call(style, name),
        }))
            Object.defineProperty(style, name, { configurable: true, value })
        return style
    }
    window.getComputedStyle = shimmed
    globalThis.getComputedStyle = shimmed
    const before = Object.getOwnPropertyDescriptor(
        Element.prototype,
        'getBoundingClientRect'
    )!
    prototype.getBoundingClientRect = function () {
        return boxOf(this)
    }
    const sized = (
        name: 'offsetWidth' | 'offsetHeight',
        of: (el: HTMLElement) => number
    ) =>
        Object.defineProperty(prototype, name, {
            configurable: true,
            get(this: HTMLElement) {
                return of(this)
            },
        })
    sized('offsetWidth', () => 100)
    sized('offsetHeight', (el) => (el.dataset.tall === 'true' ? 50 : 20))
    return () => {
        window.getComputedStyle = computed
        globalThis.getComputedStyle = computed
        delete (prototype as Partial<HTMLElement>).getBoundingClientRect
        Object.defineProperty(
            Element.prototype,
            'getBoundingClientRect',
            before
        )
    }
}

/** The rows of `items`: one that leaves keeps what was last said of it. */
export const rowsOf = ({ items, tall }: State) =>
    items.map((name) => ({ name, tall: tall === name }))

/** What a page shows: its elements, their text and their styles, however they were written. */
export function seen(node: Element, depth = 0): string {
    const { style } = node as HTMLElement
    const styles = Array.from(style ?? [])
        // jsdom keeps the sides when `removeProperty` takes the shorthand away
        .filter((name) => !name.startsWith('margin-') || style.position !== '')
        .map((name) => `${name}:${style.getPropertyValue(name)}`)
        .sort()
        .join(';')
    const text = [...node.childNodes]
        .filter((child) => child.nodeType === 3)
        .map((child) => (child as Text).data)
        .join('')
    return [
        `${' '.repeat(depth)}${node.tagName} ${(node as HTMLElement).dataset?.tall ?? ''} "${text}" ${styles}`,
        ...[...node.children].map((child) => seen(child, depth + 1)),
    ].join('\n')
}
