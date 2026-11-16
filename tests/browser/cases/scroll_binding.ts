// The native scroller binding (packages/gesture/ARCHITECTURE.md G-7.5, D-G33,
// D-G35) in real engines, on the one Maps-like fixture of the reference binding
// (packages/web/src/components/ios/scroll_binding): a sheet with a Pan without
// an axis, holding a real `overflow: auto` list whose `touch-action: none` is
// the binding's own author CSS.
//
// The rows are §7.5's list:
// - A   (a) `touch-action: auto` (the control) gets a `pointercancel` within
//       100 ms; the binding gets none and its Pan every move.
// - B   (b) after 60 frames written by script, `scrollTop` equals the
//       clamped model within SCROLL_ECHO_PX.
// - B_PRIME_* (b′) no self-cancel: 120 frames of scripted momentum at
//       fractions .13/.37/.5/.77 cause no `set` or `stop`; one external 2 px
//       change causes exactly one reaction. DPR 1, 2 and 3 through Chromium's
//       device-metrics emulation (Playwright's `deviceScaleFactor`, which
//       Chromium implements with `Emulation.setDeviceMetricsOverride`); HOST at
//       the host's DPR (headless WebKit: 2 on a Retina Mac). The ECHO0 rows
//       are the mutation: with SCROLL_ECHO_PX = 0 the same run self-cancels.
// - C   (c) a real wheel and a real PageDown scroll the list natively, and
//       the next touch resyncs with no jump.
// - D   (d) at every event sheet + list + overscroll = finger travel within
//       0.5 px (the handoff record and the DOM), and a reversal returns.
// - E   (e) a slow down-drag across the top of the list into the sheet: each
//       event's output step is at most the finger's step + 1 px.
// - F   (f) a real wheel during deceleration stops it at once.
// - G   (g) idle writes nothing (also around a real touch tap); detach
//       restores the lease, the transforms and the listeners.
//
// Input: Chromium drives real touch through the DevTools protocol (`aniTouch`).
// Playwright's WebKit can only tap (`touchscreen.tap`), so its drags are
// SYNTHETIC `PointerEvent`s (pointer capture stubbed on the sheet), labelled in
// each result; A needs a native pan and is skipped there.
import {
    Pan,
    ScrollModel,
    type ScrollModelOptions,
} from '@freestylejs/ani-gesture'
import {
    type HandoffRecord,
    mountSheetList,
    SCROLL_ECHO_PX,
    type ScrollAxis,
    SheetListBinding,
    type SheetListBindingOptions,
    type SheetListFixture,
} from '../../../packages/web/src/components/ios/scroll_binding'
import { nextFrame } from './assert'

declare global {
    interface Window {
        // aniTouch and aniTouchTap are declared with the gesture cases
        aniWheel: (
            x: number,
            y: number,
            deltaX: number,
            deltaY: number
        ) => Promise<void>
        aniKey: (key: string) => Promise<void>
    }
}

const TOUCH = { hasTouch: true }
export const pageOptions = {
    A: TOUCH,
    B: TOUCH,
    B_PRIME_DPR1: { ...TOUCH, deviceScaleFactor: 1 },
    B_PRIME_DPR2: { ...TOUCH, deviceScaleFactor: 2 },
    B_PRIME_DPR3: { ...TOUCH, deviceScaleFactor: 3 },
    B_PRIME_HOST: { ...TOUCH, hostScreen: true },
    B_PRIME_ECHO0_DPR1: { ...TOUCH, deviceScaleFactor: 1 },
    B_PRIME_ECHO0_DPR2: { ...TOUCH, deviceScaleFactor: 2 },
    B_PRIME_ECHO0_DPR3: { ...TOUCH, deviceScaleFactor: 3 },
    B_PRIME_ECHO0_HOST: { ...TOUCH, hostScreen: true },
    C: TOUCH,
    D: TOUCH,
    E: TOUCH,
    F: TOUCH,
    G: TOUCH,
}
export const knownFailures: Record<string, string> = {}
const NO_DRAG =
    "Playwright's WebKit has touchscreen.tap only: no touch drag, so no native pan to cancel (the control) and no real touch drag under the binding"
const EMULATION =
    "device-metrics emulation is Chromium's (CDP Emulation.setDeviceMetricsOverride); WebKit runs B_PRIME_HOST at the host DPR"
export const engineSkips = {
    A: { webkit: NO_DRAG, firefox: NO_DRAG },
    B_PRIME_DPR1: { webkit: EMULATION, firefox: EMULATION },
    B_PRIME_DPR2: { webkit: EMULATION, firefox: EMULATION },
    B_PRIME_DPR3: { webkit: EMULATION, firefox: EMULATION },
    B_PRIME_ECHO0_DPR1: { webkit: EMULATION, firefox: EMULATION },
    B_PRIME_ECHO0_DPR2: { webkit: EMULATION, firefox: EMULATION },
    B_PRIME_ECHO0_DPR3: { webkit: EMULATION, firefox: EMULATION },
}

const chromium = /Chrome\//.test(navigator.userAgent)
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function frames(count: number): Promise<void> {
    for (let i = 0; i < count; i++) await nextFrame()
}

/* ─────────────────────────────── input ─────────────────────────────── */

interface Point {
    readonly x: number
    readonly y: number
}

interface Driver {
    readonly label: string
    /** A one-finger drag: down at `path[0]`, a move per point `stepMs` apart, lifted at the last. */
    drag(path: readonly Point[], stepMs: number, lift?: boolean): Promise<void>
}

/** Real touch through the DevTools protocol, with the events' own times. */
const cdpTouch: Driver = {
    label: 'CDP touch',
    async drag(path, stepMs, lift = true) {
        const steps: Parameters<Window['aniTouch']>[0] = path.map((p, i) => ({
            type: i === 0 ? ('start' as const) : ('move' as const),
            points: [{ id: 1, x: p.x, y: p.y }],
            t: i * stepMs,
        }))
        if (lift)
            steps.push({ type: 'end', points: [], t: path.length * stepMs })
        await window.aniTouch(steps, Date.now() / 1000)
        await nextFrame()
    },
}

/**
 * SYNTHETIC pointer events, one move per animation frame: the library's side
 * in an engine Playwright cannot drag (capture stubbed on the sheet: the
 * engine has no such pointer).
 */
function syntheticTouch(sheet: HTMLElement): Driver {
    return {
        label: 'SYNTHETIC pointer events',
        async drag(path) {
            Object.assign(sheet, {
                setPointerCapture: () => undefined,
                releasePointerCapture: () => undefined,
                hasPointerCapture: () => false,
            })
            const fire = (type: string, p: Point) => {
                const target = document.elementFromPoint(p.x, p.y) ?? sheet
                target.dispatchEvent(
                    new PointerEvent(type, {
                        pointerId: 41,
                        pointerType: 'touch',
                        isPrimary: true,
                        clientX: p.x,
                        clientY: p.y,
                        buttons: type === 'pointerup' ? 0 : 1,
                        bubbles: true,
                        cancelable: true,
                        composed: true,
                    })
                )
            }
            try {
                fire('pointerdown', path[0]!)
                for (const point of path.slice(1)) {
                    await nextFrame()
                    fire('pointermove', point)
                }
                // lifted where and right after it last moved, as a flick ends
                fire('pointerup', path.at(-1)!)
            } finally {
                for (const key of [
                    'setPointerCapture',
                    'releasePointerCapture',
                    'hasPointerCapture',
                ])
                    Reflect.deleteProperty(sheet, key)
            }
            await nextFrame()
        },
    }
}

/** A vertical path from `y` in `count` steps of `step` px. */
function line(x: number, y: number, step: number, count: number): Point[] {
    return Array.from({ length: count + 1 }, (_, i) => ({ x, y: y + i * step }))
}

/* ────────────────────────────── fixture ────────────────────────────── */

/** The DOM at one handoff event: the sheet's drawn offset, `scrollTop`, and the finger as a capture listener saw it. */
interface Shown {
    readonly sheet: number
    readonly scroll: number
    readonly finger: number
}

interface Bed {
    readonly fixture: SheetListFixture
    readonly binding: SheetListBinding
    readonly driver: Driver
    readonly records: HandoffRecord[]
    /** The DOM read right after each handoff record. */
    readonly shown: Shown[]
    /** Every `scrollTop` the binding wrote, with the value read back at once. */
    readonly writes: { written: number; read: number }[]
    readonly interruptions: string[]
    frameCount: number
    /** A point inside the list. */
    readonly at: Point
    /** The sheet's drawn offset (its transform's translation). */
    sheetY(): number
    remove(): void
}

function sheetY(sheet: HTMLElement): number {
    return new DOMMatrixReadOnly(getComputedStyle(sheet).transform).m42
}

function bed(options: Partial<SheetListBindingOptions> = {}): Bed {
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:0;top:0'
    document.body.append(host)
    const fixture = mountSheetList({}, host)
    let finger = Number.NaN
    const onMove = (event: PointerEvent) => void (finger = event.clientY)
    window.addEventListener('pointermove', onMove, true)
    const records: HandoffRecord[] = []
    const shown: Shown[] = []
    const writes: { written: number; read: number }[] = []
    const interruptions: string[] = []
    const result = {
        fixture,
        records,
        shown,
        writes,
        interruptions,
        frameCount: 0,
    }
    const binding = new SheetListBinding({
        sheet: fixture.sheet,
        scroller: fixture.scroller,
        content: fixture.content,
        travel: fixture.travel,
        ...options,
        observer: {
            handoff: (record) => {
                records.push(record)
                shown.push({
                    sheet: sheetY(fixture.sheet),
                    scroll: fixture.scroller.scrollTop,
                    finger,
                })
            },
            wrote: (written) =>
                void writes.push({ written, read: fixture.scroller.scrollTop }),
            frame: () => void (result.frameCount += 1),
            interrupted: (cause, scrollTop) =>
                void interruptions.push(`${cause} ${scrollTop}`),
        },
    })
    binding.attach()
    const box = fixture.scroller.getBoundingClientRect()
    return Object.assign(result, {
        binding,
        driver: chromium ? cdpTouch : syntheticTouch(fixture.sheet),
        at: { x: box.left + box.width / 2, y: box.top + box.height * 0.75 },
        sheetY: () => sheetY(fixture.sheet),
        remove() {
            window.removeEventListener('pointermove', onMove, true)
            binding.detach()
            fixture.remove()
            host.remove()
        },
    })
}

/** Waits until `read` is unchanged for 6 frames (native smooth scrolling ends), at most 3 s. */
async function steady(read: () => number): Promise<number> {
    let last = read()
    let same = 0
    const end = performance.now() + 3000
    while (same < 6 && performance.now() < end) {
        await nextFrame()
        const now = read()
        same = now === last ? same + 1 : 0
        last = now
    }
    return last
}

/* ─────────────────────────────── cases ─────────────────────────────── */

/**
 * (a) Chromium CDP touch: with `touch-action: auto` on the list (the
 * control, no binding stylesheet) the browser pans and sends `pointercancel`
 * within 100 ms of the press; with the binding there are 0 cancels and the
 * Pan gets every move after it began.
 */
export async function A(): Promise<string> {
    const run = async (control: boolean) => {
        const host = document.createElement('div')
        host.style.cssText = 'position:fixed;left:0;top:0'
        document.body.append(host)
        const fixture = mountSheetList({ withoutBindingCss: control }, host)
        let changes = 0
        let moves = 0
        let down = Number.NaN
        let cancelAt = Number.NaN
        let cancels = 0
        const onDown = (event: PointerEvent) => void (down = event.timeStamp)
        const onMove = () => void (moves += 1)
        const onCancel = (event: PointerEvent) => {
            cancels += 1
            cancelAt = event.timeStamp
        }
        window.addEventListener('pointerdown', onDown, true)
        window.addEventListener('pointermove', onMove, true)
        window.addEventListener('pointercancel', onCancel, true)
        // the control: the recipe's Pan on the sheet over a list the browser
        // may pan (the binding refuses such a list)
        const pan = control
            ? new Pan({ onChange: () => void (changes += 1) })
            : null
        const binding = control
            ? null
            : new SheetListBinding({
                  sheet: fixture.sheet,
                  scroller: fixture.scroller,
                  content: fixture.content,
                  travel: fixture.travel,
                  observer: { handoff: () => void (changes += 1) },
              })
        pan?.attach(fixture.sheet)
        binding?.attach()
        try {
            const box = fixture.scroller.getBoundingClientRect()
            await cdpTouch.drag(
                line(box.left + 100, box.top + 400, -10, 20),
                16
            )
            await wait(150)
            return { cancels, latency: cancelAt - down, moves, changes }
        } finally {
            window.removeEventListener('pointerdown', onDown, true)
            window.removeEventListener('pointermove', onMove, true)
            window.removeEventListener('pointercancel', onCancel, true)
            pan?.attach(null)
            binding?.detach()
            fixture.remove()
            host.remove()
        }
    }
    const control = await run(true)
    if (control.cancels !== 1 || !(control.latency <= 100))
        throw new Error(
            `control: ${control.cancels} pointercancel, ${control.latency} ms after the press`
        )
    const bound = await run(false)
    if (bound.cancels !== 0)
        throw new Error(`binding: ${bound.cancels} pointercancel`)
    // the first move (10 px, past the 4 px slop) begins the Pan; every later
    // move is one change
    if (bound.moves < 10 || bound.changes !== bound.moves - 1)
        throw new Error(
            `binding: ${bound.changes} changes for ${bound.moves} moves`
        )
    return `CDP touch: control (touch-action auto) pointercancel ${control.latency.toFixed(1)} ms after the press; binding 0 cancels, ${bound.changes} changes for the ${bound.moves - 1} moves after the begin`
}

/** A fast finger-up flick on the list. */
async function flick(b: Bed): Promise<void> {
    await b.driver.drag(line(b.at.x, b.at.y, chromium ? -30 : -45, 8), 8)
}

/**
 * (b) After a flick, at each of 60 frames written by script, `scrollTop`
 * reads the clamped model within SCROLL_ECHO_PX.
 */
export async function B(): Promise<string> {
    const b = bed()
    try {
        await flick(b)
        const start = b.frameCount
        let worst = 0
        while (b.frameCount - start < 60) {
            if (!b.binding.moving)
                throw new Error(
                    `momentum ended after ${b.frameCount - start} frames`
                )
            await nextFrame()
            const max =
                b.fixture.scroller.scrollHeight -
                b.fixture.scroller.clientHeight
            const model = Math.min(Math.max(b.binding.listOffset, 0), max)
            worst = Math.max(
                worst,
                Math.abs(b.fixture.scroller.scrollTop - model)
            )
        }
        if (worst > SCROLL_ECHO_PX)
            throw new Error(`scrollTop off the model by ${worst} px`)
        return `${b.driver.label}: 60 momentum frames, scrollTop within ${worst.toFixed(3)} px of the clamped model (≤ ${SCROLL_ECHO_PX}), DPR ${devicePixelRatio}`
    } finally {
        b.remove()
    }
}

const FRACTIONS = [0.13, 0.37, 0.5, 0.77]
const MOMENTUM_FRAMES = 120

/**
 * A list model whose momentum is scripted: after a release with a velocity it
 * steps 1 px per frame with the fractions .13, .37, .5, .77 in turn, and it
 * records every `set` and `stop` made while that momentum runs.
 */
class ScriptedList implements ScrollAxis {
    private readonly real: ScrollModel
    private frame = -1
    private base = 0
    recording = false
    readonly calls: string[] = []

    constructor(options: ScrollModelOptions) {
        this.real = new ScrollModel(options)
    }

    get offset(): number {
        return this.frame < 0
            ? this.real.offset
            : this.base + this.frame + FRACTIONS[this.frame % 4]!
    }

    get settled(): boolean {
        return this.frame < 0 && this.real.settled
    }

    drag(delta: number, options?: { readonly overscroll?: boolean }): number {
        return this.real.drag(delta, options)
    }

    release(velocity: number, now: number): void {
        this.real.release(0, now)
        if (velocity === 0) return
        this.base = Math.floor(this.real.offset) + 1
        this.frame = 0
        this.recording = true
    }

    step(now: number): number {
        if (this.frame < 0) return this.real.step(now)
        this.frame += 1
        return this.offset
    }

    stop(): void {
        if (this.recording) this.calls.push('stop')
        this.freeze()
        this.real.stop()
    }

    set(offset: number): void {
        if (this.recording) this.calls.push('set')
        this.frame = -1
        this.real.set(offset)
    }

    setBounds(min: number, max: number, now: number): void {
        this.real.setBounds(min, max, now)
    }

    private freeze(): void {
        if (this.frame >= 0) this.real.set(this.offset)
        this.frame = -1
    }
}

interface NoSelfCancel {
    readonly dpr: number
    /** `set`/`stop` calls during the 120 frames. */
    readonly during: string[]
    /** Calls caused by one external 2 px change. */
    readonly external: string[]
    /** max |read − written| over the frames, and the distinct read-back fractions. */
    readonly echo: number
    readonly fractions: string
    readonly label: string
}

async function noSelfCancel(echoPx: number): Promise<NoSelfCancel> {
    let list: ScriptedList | null = null
    const b = bed({
        echoPx,
        createModel: (options, role) =>
            role === 'list'
                ? (list = new ScriptedList(options))
                : new ScrollModel(options),
    })
    try {
        const model = list as ScriptedList | null
        if (!model) throw new Error('no list model')
        await b.driver.drag(line(b.at.x, b.at.y, -20, 6), 8)
        if (!model.recording) throw new Error('no momentum started')
        const from = 0
        const start = b.frameCount
        while (
            b.frameCount - start < MOMENTUM_FRAMES &&
            model.calls.length === 0
        )
            await nextFrame()
        // the scroll events of the last writes
        await frames(2)
        const during = [...model.calls]
        // the scripted momentum's writes: the fractional ones (the drag's are whole)
        const momentum = b.writes
            .slice(from)
            .filter(({ written }) => written !== Math.floor(written))
        const momentumFrames = b.frameCount - start
        let echo = 0
        const fractions = new Set<string>()
        for (const { written, read } of momentum) {
            echo = Math.max(echo, Math.abs(read - written))
            fractions.add((read - Math.floor(read)).toFixed(3))
        }
        let external: string[] = []
        if (during.length === 0) {
            const last = momentum.at(-1)!.written
            b.fixture.scroller.scrollTop = last + 2
            await frames(3)
            external = model.calls.slice(during.length)
        }
        if (during.length === 0 && momentumFrames < MOMENTUM_FRAMES)
            throw new Error(`only ${momentumFrames} momentum frames`)
        return {
            dpr: devicePixelRatio,
            during,
            external,
            echo,
            fractions: [...fractions].sort().join(' '),
            label: b.driver.label,
        }
    } finally {
        b.remove()
    }
}

async function bPrime(dpr: number | null): Promise<string> {
    const r = await noSelfCancel(SCROLL_ECHO_PX)
    if (dpr !== null && r.dpr !== dpr)
        throw new Error(`devicePixelRatio ${r.dpr}, expected ${dpr}`)
    if (r.during.length > 0)
        throw new Error(
            `self-cancel: ${r.during.join(',')} during momentum (echo up to ${r.echo} px)`
        )
    if (r.external.join(',') !== 'set')
        throw new Error(
            `one external 2 px change caused ${r.external.join(',') || 'nothing'}`
        )
    return `${r.label}: DPR ${r.dpr}: ${MOMENTUM_FRAMES} frames, 0 set/stop; read-back differs from the write by ≤ ${r.echo.toFixed(3)} px (fractions read: ${r.fractions}); one external +2 px → one set`
}

/** The mutation of (b′): with SCROLL_ECHO_PX = 0 the same run must self-cancel. */
async function bPrimeEcho0(dpr: number | null): Promise<string> {
    const r = await noSelfCancel(0)
    if (dpr !== null && r.dpr !== dpr)
        throw new Error(`devicePixelRatio ${r.dpr}, expected ${dpr}`)
    if (r.during.length === 0)
        throw new Error(
            `the SCROLL_ECHO_PX = 0 mutant survives at DPR ${r.dpr}: no self-cancel (read-back exact to ${r.echo} px)`
        )
    return `${r.label}: DPR ${r.dpr}: the mutant self-cancels (${r.during.join(',')}) on a read-back ${r.echo.toFixed(3)} px off its write: (b′) fails with SCROLL_ECHO_PX = 0`
}

export const B_PRIME_DPR1 = () => bPrime(1)
export const B_PRIME_DPR2 = () => bPrime(2)
export const B_PRIME_DPR3 = () => bPrime(3)
export const B_PRIME_HOST = () => bPrime(null)
export const B_PRIME_ECHO0_DPR1 = () => bPrimeEcho0(1)
export const B_PRIME_ECHO0_DPR2 = () => bPrimeEcho0(2)
export const B_PRIME_ECHO0_DPR3 = () => bPrimeEcho0(3)
export const B_PRIME_ECHO0_HOST = () => bPrimeEcho0(null)

/**
 * (c) A real wheel and a real PageDown scroll the list natively (the binding
 * writes nothing), and the next touch starts from the native position.
 */
export async function C(): Promise<string> {
    const b = bed()
    const scroller = b.fixture.scroller
    try {
        const before = scroller.scrollTop
        await window.aniWheel(b.at.x, b.at.y, 0, 300)
        const wheeled = await steady(() => scroller.scrollTop)
        if (!(wheeled > before + 50))
            throw new Error(`the wheel scrolled ${before} → ${wheeled}`)
        scroller.focus()
        await window.aniKey('PageDown')
        const paged = await steady(() => scroller.scrollTop)
        if (!(paged > wheeled + 100))
            throw new Error(`PageDown scrolled ${wheeled} → ${paged}`)
        if (b.writes.length > 0)
            throw new Error(
                `the binding wrote ${b.writes.length} times during native scrolling`
            )
        await b.driver.drag(line(b.at.x, b.at.y, -10, 4), 16)
        if (b.records.length === 0) throw new Error('the touch did not drag')
        let expected = paged
        let jump = 0
        b.records.forEach((record, i) => {
            expected -= record.list
            jump = Math.max(jump, Math.abs(b.shown[i]!.scroll - expected))
        })
        if (jump > SCROLL_ECHO_PX)
            throw new Error(
                `the next touch jumped ${jump} px from the native position ${paged}`
            )
        return `${b.driver.label} + real wheel and keyboard: wheel ${before} → ${wheeled}, PageDown → ${paged}, 0 binding writes; the next touch went on from ${paged} to ${b.shown.at(-1)!.scroll} (≤ ${jump.toFixed(3)} px from native + finger)`
    } finally {
        b.remove()
    }
}

/**
 * (d) Up across the handoff (the sheet from 120 px to its top bound, then the
 * list), then back down: at every event sheet + list + overscroll equals the
 * finger's increment, and the DOM's sheet and scroll deltas sum to the
 * finger's travel, within 0.5 px; the reversal returns both to the start.
 */
export async function D(): Promise<string> {
    const b = bed({ sheetOffset: 120 })
    const dom = b.shown
    try {
        const start = {
            sheet: b.sheetY(),
            scroll: b.fixture.scroller.scrollTop,
        }
        const up = line(b.at.x, b.at.y, -8, 40)
        // back down to where the Pan began (one 8 px move after the press)
        const down = line(b.at.x, up.at(-1)!.y, 8, 39).slice(1)
        await b.driver.drag([...up, ...down], 16)
        if (b.records.length < 10)
            throw new Error(`${b.records.length} handoff events`)
        let worstShare = 0
        let worstDom = 0
        let overscroll = 0
        let handoffs = 0
        let taker: 'sheet' | 'list' | '' = ''
        b.records.forEach((r, i) => {
            worstShare = Math.max(
                worstShare,
                Math.abs(r.sheet + r.list + r.overscroll - r.delta)
            )
            overscroll += r.overscroll
            // a handoff: the part moves from one consumer to the other
            const now =
                r.list === 0 ? (r.sheet === 0 ? taker : 'sheet') : 'list'
            if (taker && now !== taker) handoffs += 1
            taker = now
            const shown = dom[i]!
            const travel =
                shown.sheet -
                start.sheet -
                (shown.scroll - start.scroll) +
                overscroll
            worstDom = Math.max(worstDom, Math.abs(travel - r.travel))
        })
        if (worstShare > 0.5 || worstDom > 0.5)
            throw new Error(
                `sheet + list + overscroll off the finger by ${worstShare} px (records), ${worstDom} px (DOM)`
            )
        // the finger's travel at the last event (0 unless the begin coalesced)
        const travel = b.records.at(-1)!.travel
        const end = dom.at(-1)!
        const back = Math.max(
            Math.abs(end.sheet - start.sheet - Math.max(travel, 0)),
            Math.abs(end.scroll - start.scroll - Math.max(-travel, 0))
        )
        if (back > 0.5 || Math.abs(travel) > 8)
            throw new Error(
                `the reversal ended ${back} px away (finger travel ${travel})`
            )
        if (handoffs < 2)
            throw new Error(`${handoffs} handoffs (up and back expected)`)
        return `${b.driver.label}: ${b.records.length} events (${handoffs} at the handoff): share error ≤ ${worstShare} px, DOM error ≤ ${worstDom.toFixed(3)} px; the reversal returned within ${back.toFixed(3)} px`
    } finally {
        b.remove()
    }
}

/**
 * (e) A slow down-drag across the top of the list (scrolled to 40 px) into
 * the sheet: each event's output step, the sheet's and the list's drawn
 * motion together, is at most the finger's step + 1 px.
 */
export async function E(): Promise<string> {
    const b = bed()
    b.fixture.scroller.scrollTop = 41
    await frames(2)
    const dom = b.shown
    try {
        const path: Point[] = [b.at]
        for (let i = 0; i < 60; i++)
            path.push({ x: b.at.x, y: path.at(-1)!.y + (i % 2 ? 1 : 3) })
        const start = {
            sheet: b.sheetY(),
            scroll: b.fixture.scroller.scrollTop,
        }
        await b.driver.drag(path, 16)
        let previous = { ...start, finger: Number.NaN }
        let worst = Number.NEGATIVE_INFINITY
        let handoff = -1
        b.records.forEach((r, i) => {
            const shown = dom[i]!
            const output =
                shown.sheet - previous.sheet - (shown.scroll - previous.scroll)
            // the finger's step as an independent capture listener saw it
            // (the first change: the Pan's own increment from its begin)
            const finger = i === 0 ? r.delta : shown.finger - previous.finger
            previous = shown
            // the handoff: the first sheet motion after the list's
            if (
                handoff < 0 &&
                r.sheet !== 0 &&
                i > 0 &&
                b.records.slice(0, i + 1).some((x) => x.list !== 0)
            )
                handoff = i
            worst = Math.max(worst, Math.abs(output) - Math.abs(finger))
        })
        if (handoff < 0)
            throw new Error('the list never handed over to the sheet')
        if (worst > 1)
            throw new Error(
                `an output step exceeded the finger's by ${worst} px`
            )
        const end = dom.at(-1)!
        return `${b.driver.label}: ${b.records.length} events, the handoff at event ${handoff + 1} (list 41 → 0, sheet → ${end.sheet.toFixed(1)} px); output step − finger step ≤ ${worst.toFixed(3)} px (≤ 1)`
    } finally {
        b.remove()
    }
}

/** (f) A real wheel on the list during deceleration stops it at once. */
export async function F(): Promise<string> {
    const b = bed()
    try {
        await flick(b)
        await frames(5)
        if (!b.binding.moving) throw new Error('no deceleration to stop')
        await window.aniWheel(b.at.x, b.at.y, 0, 120)
        await frames(2)
        const stopped = b.interruptions.at(0) ?? ''
        if (!stopped.startsWith('wheel'))
            throw new Error(`interruptions: ${b.interruptions.join(', ')}`)
        const written = b.writes.length
        await frames(20)
        if (b.writes.length !== written || b.binding.moving)
            throw new Error(
                `${b.writes.length - written} writes after the wheel`
            )
        return `${b.driver.label} + real wheel: the deceleration stopped at the wheel (${stopped}); 0 binding writes in the next 20 frames`
    } finally {
        b.remove()
    }
}

/**
 * (g) Nothing writes while idle, also around a real touch tap; detach
 * restores the lease (`touch-action`), both transforms and the listeners.
 */
export async function G(): Promise<string> {
    const host = document.createElement('div')
    host.style.cssText = 'position:fixed;left:0;top:0'
    document.body.append(host)
    const fixture = mountSheetList({}, host)
    const before = {
        inline: fixture.sheet.style.touchAction,
        computed: getComputedStyle(fixture.sheet).touchAction,
        sheet: fixture.sheet.style.transform,
        content: fixture.content.style.transform,
    }
    const interruptions: string[] = []
    let writes = 0
    const binding = new SheetListBinding({
        sheet: fixture.sheet,
        scroller: fixture.scroller,
        content: fixture.content,
        travel: fixture.travel,
        observer: {
            wrote: () => void (writes += 1),
            interrupted: (cause) => void interruptions.push(cause),
        },
    })
    const mutations: MutationRecord[] = []
    const watch = new MutationObserver((records) => mutations.push(...records))
    try {
        binding.attach()
        const leased = getComputedStyle(fixture.sheet).touchAction
        if (leased !== 'none')
            throw new Error(`the lease shows touch-action ${leased}`)
        const box = fixture.scroller.getBoundingClientRect()
        const at = { x: box.left + 120, y: box.top + 300 }
        const idle = async (what: string) => {
            await frames(3)
            watch.takeRecords()
            mutations.length = 0
            const from = writes
            watch.observe(host, {
                subtree: true,
                attributes: true,
                childList: true,
                characterData: true,
            })
            await frames(30)
            mutations.push(...watch.takeRecords())
            watch.disconnect()
            if (mutations.length > 0 || writes !== from)
                throw new Error(
                    `${what}: ${mutations.length} DOM mutations, ${writes - from} scrollTop writes`
                )
        }
        await idle('after attach')
        await window.aniTouchTap(at.x, at.y)
        await idle('after a real touch tap')
        const driver = chromium ? cdpTouch : syntheticTouch(fixture.sheet)
        await driver.drag(line(at.x, at.y, -12, 10), 16)
        while (binding.moving) await nextFrame()
        await idle('after a drag and its momentum')
        binding.detach()
        // the Pan's detach (and the lease's restore) runs in a microtask (G-3.5)
        await Promise.resolve()
        const after = {
            inline: fixture.sheet.style.touchAction,
            computed: getComputedStyle(fixture.sheet).touchAction,
            sheet: fixture.sheet.style.transform,
            content: fixture.content.style.transform,
        }
        if (JSON.stringify(after) !== JSON.stringify(before))
            throw new Error(
                `after detach ${JSON.stringify(after)}, before attach ${JSON.stringify(before)}`
            )
        interruptions.length = 0
        const written = writes
        await window.aniWheel(at.x, at.y, 0, 100)
        fixture.scroller.scrollTop += 50
        await driver.drag(line(at.x, at.y, -12, 4), 16)
        await frames(3)
        if (interruptions.length > 0 || writes !== written)
            throw new Error(
                `still bound after detach: ${interruptions.join(',')}; ${writes - written} writes`
            )
        return `${driver.label} + real touch tap: 0 mutations and 0 writes over 30 idle frames (after attach, after a tap, after momentum); detach restored touch-action ${after.inline || '(none inline)'} / ${after.computed} and both transforms, and removed the listeners`
    } finally {
        watch.disconnect()
        binding.detach()
        fixture.remove()
        host.remove()
    }
}
