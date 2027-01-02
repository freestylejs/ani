// Random motions of `@freestylejs/ani-core` drawn by the browser, held against
// the frame engine's at the same time (core ARCHITECTURE.md C-6.5), and what
// the library says a browser takes of a number against what it does.
import { ani, createClock } from '@freestylejs/ani-core'
import { reachOf } from '../../../packages/core/src/style/reach'
import { createContainer } from './assert'

export const caseTimeouts: Record<string, number> = {
    MF2: 90_000,
    MF3: 90_000,
}

const camel = (name: string) =>
    name.replace(/-(.)/g, (_, c: string) => c.toUpperCase())

/** Styles with one number, at `#`. */
const TEXTS: readonly (readonly [string, string])[] = [
    ['opacity', '#'],
    ['width', '#px'],
    ['max-height', '#%'],
    ['margin-left', '#px'],
    ['left', '#px'],
    ['padding', '2px #px'],
    ['border-left-width', '#px'],
    ['border-radius', '4px / #px'],
    ['outline-width', '#px'],
    ['outline-offset', '#px'],
    ['column-gap', '#px'],
    ['column-width', '#px'],
    ['flex-grow', '#'],
    ['flex-basis', '#px'],
    ['font-size', '#px'],
    ['letter-spacing', '#px'],
    ['line-height', '#'],
    ['text-indent', '#px'],
    ['perspective', '#px'],
    ['stroke-width', '#'],
    ['stroke-dasharray', '4 #'],
    ['stroke-dashoffset', '#'],
    ['background-size', '4px #px'],
    ['background-position', '4px #px'],
    ['transform-origin', '4px #px'],
    ['scroll-padding-top', '#px'],
    ['scroll-margin-top', '#px'],
    ['tab-size', '#'],
    ['z-index', '#'],
    ['font-variation-settings', '"wght" #'],
    ['box-shadow', '#px 2px 3px red'],
    ['box-shadow', '1px #px 3px red'],
    ['box-shadow', '1px 2px #px red'],
    ['box-shadow', '1px 2px 3px #px red'],
    ['box-shadow', 'inset 1px 2px 3px red, rgb(0, 0, 0) 1px 2px #px'],
    ['text-shadow', '1px 2px #px red'],
    ['filter', 'blur(#px)'],
    ['filter', 'blur(2px) brightness(#)'],
    ['filter', 'contrast(#%)'],
    ['filter', 'saturate(#)'],
    ['filter', 'grayscale(#)'],
    ['filter', 'sepia(#%)'],
    ['filter', 'invert(#)'],
    ['filter', 'opacity(#)'],
    ['filter', 'hue-rotate(#deg)'],
    ['filter', 'drop-shadow(1px #px 3px red)'],
    ['filter', 'drop-shadow(1px 2px #px red)'],
    ['clip-path', 'inset(#px)'],
    ['clip-path', 'inset(4px round #px)'],
    ['clip-path', 'circle(#px at 50% 50%)'],
    ['clip-path', 'circle(40px at 50% #%)'],
    ['clip-path', 'ellipse(4px #px at 50% 50%)'],
    ['clip-path', 'polygon(0 0, 10px #px, 4px 4px)'],
    ['transform', 'translateX(#px)'],
    ['transform', 'translate(calc(100% - #px), 0px)'],
    ['transform', 'perspective(400px) rotateX(#deg)'],
    ['transform', 'scale(#)'],
    ['width', 'calc(#px + 10px)'],
    ['background-image', 'linear-gradient(#deg, red, blue)'],
    ['background-image', 'radial-gradient(circle #px at 4px 4px, red, blue)'],
    ['background-image', 'linear-gradient(red #%, blue)'],
]

/** What is below 0 is refused where the library says so, and nowhere else; and what it shows instead is taken. */
export function MF1(): string {
    const element = document.createElement('div')
    createContainer().append(element)
    const { style } = element
    const takes = (name: string, text: string): boolean => {
        style.removeProperty(name)
        style.setProperty(name, text)
        return style.getPropertyValue(name) !== ''
    }
    const wrong: string[] = []
    let asked = 0
    for (const [name, text] of TEXTS) {
        const at = text.indexOf('#')
        const before = text.slice(0, at)
        const after = text.slice(at + 1)
        const said = (x: number) => before + x + after
        // a style this browser does not know says nothing
        if (!takes(name, said(3))) continue
        asked++
        const { least, most } = reachOf(camel(name), before, after)
        const refuses = !takes(name, said(-3))
        // an opacity below 0 is taken, and drawn as 0
        if (refuses && least === Number.NEGATIVE_INFINITY)
            wrong.push(`${name}: ${text} refuses -3`)
        if (!refuses && least === 0 && most === Number.POSITIVE_INFINITY)
            wrong.push(`${name}: ${text} takes -3`)
        if (!takes(name, said(Math.max(-3, least))))
            wrong.push(`${name}: ${text} refuses ${least}`)
    }
    if (wrong.length > 0) throw new Error(wrong.join('\n'))
    return `${asked} of ${TEXTS.length} styles`
}

function random(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

const SHOWN = [
    'transform',
    'opacity',
    'filter',
    'width',
    'borderTopLeftRadius',
    'paddingLeft',
    'backgroundColor',
    'clipPath',
    'zIndex',
    'lineHeight',
    'left',
    'boxShadow',
    'aspectRatio',
] as const
type Name = (typeof SHOWN)[number]
/** How far a number may be from the frame engine's: what it is held to, and what the text rounds. */
const WITHIN: Partial<Record<Name, number>> = {
    opacity: 0.004,
    backgroundColor: 1.5,
    filter: 0.15,
    zIndex: 1.01,
    aspectRatio: 0.02,
}
const shot = (element: Element): string[] => {
    const style = getComputedStyle(element)
    return SHOWN.map((name) => style[name])
}
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi
/** What a computed value says, in numbers. */
function numbersOf(name: Name, text: string): number[] {
    if (name === 'transform')
        return [
            ...new DOMMatrixReadOnly(
                text === 'none' ? '' : text
            ).toFloat64Array(),
        ]
    const numbers = (text.match(NUMBER) ?? []).map(Number)
    if (name === 'backgroundColor') {
        // as it is seen: a browser says no color of one that is clear
        const [r, g, b, a = 1] = numbers as [number, number, number, number?]
        return [r * a, g * a, b * a, a * 255]
    }
    // a radius of 0 may be said, or not at all
    if (name === 'clipPath' && !text.includes('round')) numbers.push(0)
    return numbers
}
/** How many times further from all of `wants`, and what is between them, than it may be. */
function apart(name: Name, has: string, wants: readonly string[]): number {
    if (wants.includes(has)) return 0
    const all = wants.map((want) => numbersOf(name, want))
    return Math.max(
        ...numbersOf(name, has).map((x, i) => {
            const near = all.map((want) => want[i] ?? Number.NaN)
            const off = Math.max(
                Math.min(...near) - x,
                x - Math.max(...near),
                0
            )
            // it says something else altogether
            if (Number.isNaN(off)) return 99
            return (
                off /
                (name === 'transform' && i < 12 ? 0.004 : (WITHIN[name] ?? 0.3))
            )
        })
    )
}

type Ranges = Record<string, readonly [number, number]>
const KEYS: Ranges = {
    translateX: [-300, 300],
    translateY: [-300, 300],
    scale: [0, 2],
    rotate: [-180, 180],
    opacity: [0, 1],
    width: [0, 300],
    borderRadius: [0, 20],
    paddingLeft: [0, 40],
    zIndex: [0, 20],
    lineHeight: [0, 2],
    // a ratio of 0 is none at all
    aspectRatio: [2, 3],
}
const LOOKS: readonly (readonly [Ranges, () => unknown])[] = [
    [
        { b: [0, 12] },
        () => ani.style({ filter: ani.css`blur(${'b'}px)` } as never),
    ],
    [
        { p: [0, 1], b: [0, 12] },
        () =>
            ani.style({
                opacity: ani.css`${'p'}`,
                filter: ani.css`blur(${'b'}px)`,
            } as never),
    ],
    // one number in two places, of which one ends at 1
    [
        { p: [0, 1] },
        () =>
            ani.style({
                opacity: ani.css`${'p'}`,
                transform: ani.css`scale(${'p'}) translateX(-${'p'}px)`,
            } as never),
    ],
    [
        { a: [0, 50], r: [0, 20] },
        () =>
            ani.style({
                clipPath: ani.css`inset(${'a'}% round ${'r'}px)`,
            } as never),
    ],
    [
        { y: [-10, 20], b: [0, 30] },
        () =>
            ani.style({
                boxShadow: ani.css`0px ${'y'}px ${'b'}px rgba(0, 0, 0, 0.5)`,
            } as never),
    ],
    [
        { x: [-100, 100], y: [-100, 100], r: [-90, 90] },
        () =>
            ani.style({
                transform: ani.css`perspective(900px) translate3d(${'x'}px, ${'y'}%, 0px) rotateY(${'r'}deg) skewX(calc(${'r'}deg / 4))`,
            } as never),
    ],
    [
        { h: [0, 360], s: [0, 100] },
        () =>
            ani.style({
                backgroundColor: ani.css`hsl(${'h'} ${'s'}% 50%)`,
            } as never),
    ],
    [
        { r: [0, 255], a: [0, 1] },
        () =>
            ani.style({
                backgroundColor: ani.css`rgb(${'r'} 90 0 / ${'a'})`,
            } as never),
    ],
    [
        { g: [0, 1], v: [0, 2] },
        () =>
            ani.style({
                filter: ani.css`grayscale(${'g'}) brightness(${'v'})`,
            } as never),
    ],
]

const round = (x: number): number => Math.round(x * 1000) / 1000
type Way = ReturnType<typeof ani.spring>

function plan(seed: number) {
    const r = random(seed)
    const say: string[] = []
    const way = (): Way => {
        const k = r()
        const duration = round(0.1 + r() * 1.2)
        if (k < 0.5) {
            const bounce = round(-0.5 + r() * 1.3)
            say.push(`spring ${duration} ${bounce}`)
            return ani.spring({ duration, bounce })
        }
        const eases = [
            'linear',
            'in',
            'inOut',
            [0.3, 1.6, 0.6, 1],
            [0.6, -0.5, 0.7, 0.2],
        ]
        const ease = k < 0.9 ? eases[Math.floor(r() * eases.length)] : null
        say.push(`curve ${duration} ${ease}`)
        return ani.curve({
            duration,
            ease:
                ease === null
                    ? (t: number) =>
                          t >= 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(12 * t)
                    : ease,
        } as never) as never
    }
    const look = r() < 0.5 ? null : LOOKS[Math.floor(r() * LOOKS.length)]!
    let ranges = look?.[0]
    if (ranges === undefined) {
        const names = Object.keys(KEYS).filter(() => r() < 0.3)
        if (names.length === 0) names.push('width')
        ranges = Object.fromEntries(names.map((name) => [name, KEYS[name]!]))
    }
    const all = Object.entries(ranges)
    // most often from one end to the other: that is where a spring goes past it
    const pick = (): Record<string, number> =>
        Object.fromEntries(
            all.map(([name, [a, b]]) => {
                const k = r()
                return [
                    name,
                    k < 0.35 ? a : k < 0.6 ? b : round(a + r() * (b - a)),
                ]
            })
        )
    const from = pick()
    const end = pick()
    const kind = Math.floor(r() * 5)
    let motion: unknown = end
    let how: unknown
    if (kind <= 1) {
        how = way()
        if (kind === 1)
            how = {
                transition: how,
                velocity: Object.fromEntries(
                    all.map(([name, [a, b]]) => [
                        name,
                        round((r() * 2 - 1) * 6 * (b - a)),
                    ])
                ),
            }
    } else if (kind === 2)
        motion = Object.fromEntries(
            Object.entries(end).map(([name, x]) => [
                name,
                ani.to(x as never, way()),
            ])
        )
    else if (kind === 3)
        motion = ani.sequence([
            ani.to(pick(), way()),
            r() < 0.3 ? ani.set(pick()) : ani.delay(round(r() * 0.2)),
            ani.to(end, way()),
        ])
    else
        motion = ani.loop(
            ani.sequence([ani.to(pick(), way()), ani.to(end, way())]),
            r() < 0.5 ? 3 : Number.POSITIVE_INFINITY
        )
    return {
        from,
        motion,
        how,
        look: look?.[1](),
        // the browser mixes a ratio its own way, and what moves with it is
        // sampled too
        fitted: !['aspectRatio', 'lineHeight'].some((name) => name in from),
        text: `${say.join(', ')}, kind ${kind} from ${JSON.stringify(from)} to ${JSON.stringify(end)}`,
    }
}

const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
const GROUP = 8
const LOOKS_AT = 60
/**
 * How far from the time (ms) the frame engine's picture is taken: the browser
 * rounds its time, and draws what is sampled straight from one 120th of a
 * second to the next.
 */
const NEAR = [-8.4, -1.5, 0, 1.5, 8.4]
/** What is held to its curve all along. */
const FITTED: ReadonlySet<Name> = new Set(['transform', 'opacity'])

/** Motions `first` to `last`, each held at many times of its way. */
async function sweep(first: number, last: number): Promise<string> {
    const bad: { off: number; text: string }[] = []
    const room = createContainer()
    const box = (): HTMLElement => {
        const element = document.createElement('div')
        element.style.cssText = 'position: absolute; width: 100px;'
        room.append(element)
        return element
    }
    let animated = 0
    for (let base = first; base < last; base += GROUP) {
        const group = []
        for (let seed = base; seed < Math.min(last, base + GROUP); seed++) {
            const { from, motion, how, look, fitted, text } = plan(seed)
            const clock = createClock({ frames: 'manual' } as never) as any
            const live: any = ani.value(from, {
                engine: ani.browser,
                reducedMotion: 'ignore',
            } as never)
            const truth: any = ani.value(from, {
                engine: ani.frames,
                clock,
                reducedMotion: 'ignore',
            } as never)
            const drawn = box()
            const real = box()
            live.bind(drawn, look)
            truth.bind(real, look)
            clock.frame(0)
            live.to(motion, how)
            truth.to(motion, how)
            const ways = { seed, text, fitted: fitted && look === undefined }
            group.push({ ...ways, clock, live, truth, drawn, real })
        }
        await frame()
        await frame()
        for (const each of group) {
            const { seed, text, fitted, clock, live, truth, drawn, real } = each
            const animations = drawn.getAnimations()
            if (animations.length > 0) animated++
            let until = 0
            for (const one of animations) {
                one.pause()
                const { delay, duration, endTime } =
                    one.effect!.getComputedTiming()
                until = Math.max(
                    until,
                    endTime === Number.POSITIVE_INFINITY
                        ? delay! + 2.5 * Number(duration)
                        : Number(endTime)
                )
            }
            until = Math.min(until, 9000)
            let worst = { off: 1, text: '' }
            const looks: number[] = []
            for (let i = 0; until > 0 && i <= LOOKS_AT; i++)
                looks.push((until * (i + 0.37)) / (LOOKS_AT + 1))
            // a clock does not go back
            const near = (t: number) => NEAR.map((d) => Math.max(0, t + d))
            const want = new Map<number, string[]>()
            for (const t of looks.flatMap(near).sort((a, b) => a - b)) {
                clock.frame(t)
                want.set(t, shot(real))
            }
            for (const t of looks) {
                for (const one of animations) one.currentTime = t
                const has = shot(drawn)
                const wants = near(t).map((at) => want.get(at)!)
                SHOWN.forEach((name, k) => {
                    const sampled = !fitted || !FITTED.has(name)
                    const off = apart(
                        name,
                        has[k]!,
                        (sampled ? wants : wants.slice(1, 4)).map(
                            (one) => one[k]!
                        )
                    )
                    if (off > worst.off)
                        worst = {
                            off,
                            text: `#${seed} ${name} ${off.toFixed(1)} times too far at ${t.toFixed(0)} of ${until.toFixed(0)} ms: ${has[k]}, not ${wants[2]![k]} | ${text}`,
                        }
                })
            }
            if (worst.text !== '') bad.push(worst)
            live.dispose()
            truth.dispose()
            drawn.remove()
            real.remove()
        }
    }
    if (bad.length > 0)
        throw new Error(
            `${bad.length} of ${last - first}:\n${bad
                .sort((a, b) => b.off - a.off)
                .slice(0, 25)
                .map(({ text }) => text)
                .join('\n')}`
        )
    return `${animated} of ${last - first} by the browser`
}

export const MF2 = (): Promise<string> => sweep(0, 250)
export const MF3 = (): Promise<string> => sweep(250, 500)
