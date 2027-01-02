// @ts-nocheck
// Random motions of `@freestylejs/ani-core` drawn by the browser, held against
// the frame engine's at the same time (core ARCHITECTURE.md C-6.5), and what
// the library says a browser takes of a number against what it does.
import { ani, createClock } from '@freestylejs/ani-core'
import { createContainer } from './assert'

export const caseTimeouts: Record<string, number> = {
    JF1: 90_000,
    JF2: 90_000,
}

const camel = (name: string) =>
    name.replace(/-(.)/g, (_, c: string) => c.toUpperCase())

function random(seed: number): () => number {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

const SHOWN = ['transform','opacity','filter','width','height','borderTopLeftRadius','paddingTop','paddingLeft','backgroundColor','clipPath','zIndex','left','top','boxShadow','marginLeft','fontWeight','order','flexGrow','flexBasis','outlineOffset','columnGap','letterSpacing','fontSize','minWidth','borderTopWidth','borderTopColor','backgroundPosition','backgroundImage','gridTemplateRows','--jx'] as const
type Name = (typeof SHOWN)[number]
/** How far a number may be from the frame engine's: what it is held to, and what the text rounds. */
const WITHIN: Partial<Record<Name, number>> = {
    opacity: 0.004,
    backgroundColor: 1.5,
    filter: 0.15,
    zIndex: 1.01,
    gridTemplateRows: 1,
    fontWeight: 1.01,
    order: 1.01,
    flexGrow: 0.02,
}
const shot = (element: Element): string[] => {
    const style = getComputedStyle(element)
    return SHOWN.map((name) => (name.startsWith('--') ? style.getPropertyValue(name) : name === 'gridTemplateRows' ? (element as any).getBoundingClientRect().height + '' : (style as any)[name]) as string)
}
const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi
const canvas = document.createElement('canvas')
canvas.width = canvas.height = 1
const g = canvas.getContext('2d', { willReadFrequently: true })!
function seenOf(css: string): number[] {
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 1, 1)
    g.fillStyle = css
    g.fillRect(0, 0, 1, 1)
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3)
}
/** What a computed value says, in numbers. */
function numbersOf(name: Name, text: string): number[] {
    if (name === 'transform')
        return [
            ...new DOMMatrixReadOnly(
                text === 'none' ? '' : text
            ).toFloat64Array(),
        ]
    const numbers = (text.match(NUMBER) ?? []).map(Number)
    // colors by what is seen of them
    const colors: number[] = []
    const rest = text.replace(/(?:oklab|rgba?|color)\([^()]*\)/g, (c) => {
        colors.push(...seenOf(c))
        return ''
    })
    if (colors.length > 0)
        return [...(rest.match(NUMBER) ?? []).map(Number), ...colors.map((x) => x / 10)]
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
    marginLeft: [-50, 50],
    fontWeight: [1, 1000],
    order: [-3, 9],
    flexGrow: [0, 3],
    outlineOffset: [-5, 5],
    columnGap: [0, 20],
    letterSpacing: [-2, 8],
    top: [-30, 30],
    fontSize: [0, 40],
    height: [0, 200],
    minWidth: [0, 50],
    borderTopWidth: [0, 12],
    zIndex: [0, 8],
    opacity: [0, 1],
    translateX: [-100, 100],
    scaleY: [0, 1],
}
const LOOKS: readonly (readonly [any, () => unknown])[] = [
    [{ y: [-10, 20], b: [0, 30], c: 'color' }, () => ani.style({ boxShadow: ani.css`0px ${'y'}px ${'b'}px ${'c'}` } as never)],
    [{ y: [-10, 20], b: [0, 30], c: 'color' }, () => ani.style({ boxShadow: ani.css`${'c'} 0px ${'y'}px ${'b'}px` } as never)],
    [{ w: [0, 20], c: 'color' }, () => ani.style({ borderTop: ani.css`${'w'}px solid ${'c'}` } as never)],
    [{ borderTopColor: 'color' }, () => undefined],
    [{ backgroundColor: 'color', opacity: [0, 1] }, () => undefined],
    [{ h: [0, 1] }, () => ani.style({ gridTemplateRows: ani.css`${'h'}fr` } as never)],
    [{ p: [-40, 40], q: [0, 1] }, () => ani.style({ transform: ani.css`translateX(${'p'}px) rotate(${'p'}deg) scale(${'q'})`, opacity: ani.css`${'q'}` } as never)],
    [{ p: [0, 1] }, () => ani.style({ opacity: ani.css`${'p'}`, width: ani.css`calc(${'p'} * 300px)` } as never)],
    [{ p: [0, 10] }, () => ani.style({ zIndex: ani.css`${'p'}`, transform: ani.css`translateY(${'p'}px)` } as never)],
    [{ p: [0, 10] }, () => ani.style({ zIndex: ani.css`${'p'}`, opacity: ani.css`calc(${'p'} / 10)`, order: ani.css`-${'p'}` } as never)],
    [{ a: [0, 40], r: [0, 20] }, () => ani.style({ clipPath: ani.css`inset(${'a'}px ${'a'}px round ${'r'}px ${'r'}px)` } as never)],
    [{ a: [0, 40], r: [0, 20] }, () => ani.style({ clipPath: ani.css`ellipse(${'a'}px ${'r'}px at 50% ${'a'}%)` } as never)],
    [{ p: [0, 100] }, () => ani.style({ opacity: ani.css`${'p'}%`, filter: ani.css`opacity(${'p'}%) blur(${'p'}px)` } as never)],
    [{ x: [-20, 20], y: [0, 100] }, () => ani.style({ backgroundPosition: ani.css`${'x'}px ${'y'}%`, marginLeft: ani.css`-${'x'}px` } as never)],
    [{ x: [-20, 20] }, () => ani.style({ transform: ani.css`translate(-${'x'}px, calc(50% - ${'x'}px)) rotate(-${'x'}deg)` } as never)],
    [{ x: [0, 30] }, () => ani.style({ '--jx': ani.css`${'x'}px`, left: ani.css`${'x'}px` } as never)],
    [{ x: [0, 30], c: 'color' }, () => ani.style({ backgroundImage: ani.css`linear-gradient(${'c'} ${'x'}%, red)` } as never)],
    [{ x: [0, 30] }, () => ani.style({ fontWeight: ani.css`${'x'}`, flexGrow: ani.css`${'x'}`, flexBasis: ani.css`${'x'}px` } as never)],
    [{ x: [0, 30] }, () => ani.style({ borderRadius: ani.css`${'x'}px ${'x'}% / ${'x'}px`, padding: ani.css`${'x'}px 2px` } as never)],
]
const COLORS = ['#000', '#fff', 'red', '#0000ff', '#00ff0080', 'transparent', 'rebeccapurple']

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
        const names = Object.keys(KEYS).filter(() => r() < 0.2)
        if (names.length === 0) names.push('height')
        ranges = Object.fromEntries(names.map((name) => [name, KEYS[name]!]))
    }
    let first = false
    const all = Object.entries(ranges)
    // most often from one end to the other: that is where a spring goes past it
    const pick = (): Record<string, number> =>
        Object.fromEntries(
            all.map(([name, range]) => {
                const k = r()
                if ((range as any) === 'color') {
                    const c = COLORS[Math.floor(k * COLORS.length)]!
                    return [name, first ? ani.color(c) : c] as any
                }
                const [a, b] = range
                return [
                    name,
                    k < 0.35 ? a : k < 0.6 ? b : round(a + r() * (b - a)),
                ]
            })
        )
    first = true
    const from = pick()
    first = false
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
                    all.filter(([, q]) => (q as any) !== 'color').map(([name, [a, b]]) => [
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
        element.style.cssText = 'position: absolute; width: 100px; border: 1px solid; border-width: 1px 0 0 0;'
        const inner = document.createElement('div')
        inner.style.cssText = 'overflow:hidden;min-height:0'
        inner.innerHTML = '<div style="height:50px"></div>'
        element.append(inner)
        element.style.display = 'grid'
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
                .slice(0, 30)
                .map(({ text }) => text)
                .join('\n')}`
        )
    return `${animated} of ${last - first} by the browser`
}

export const JF1 = (): Promise<string> => sweep(9000, 9250)
export const JF2 = (): Promise<string> => sweep(9250, 9500)
