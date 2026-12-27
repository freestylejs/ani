// In-page helpers shared by the v3 layout rows: a manual-clock harness,
// absolutely positioned nodes, page boxes, frame stepping and oracle checks.
import {
    createManualClock,
    type ManualClock,
} from '@freestylejs/ani-core/testing'
import {
    createLayoutGroup,
    type LayoutGroup,
    type LayoutGroupOptions,
    type LayoutOptions,
    type LayoutReport,
} from '@freestylejs/ani-layout/next'
import {
    maxDiff,
    type OBox,
} from '../../../packages/layout/src/__tests__/oracle'

/** Per-frame tolerance against the oracle (ARCHITECTURE §11). */
export const TOL = 0.5

export function pageBox(element: Element): OBox {
    const r = element.getBoundingClientRect()
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }
}

/** Rendered box in view space (`getBoundingClientRect()`, ARCHITECTURE §3.2, §11.1). */
export function viewBox(element: Element): OBox {
    const r = element.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height }
}

export function shiftBox(box: OBox, dx: number, dy: number): OBox {
    return { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h }
}

export function node(parent: HTMLElement, css: string): HTMLElement {
    const element = document.createElement('div')
    element.style.cssText = `position: absolute; box-sizing: border-box; ${css}`
    parent.append(element)
    return element
}

export interface Harness {
    readonly mc: ManualClock
    readonly group: LayoutGroup
    readonly root: HTMLElement
    add(element: HTMLElement, options?: LayoutOptions): void
    dispose(): void
}

export function harness(
    options: Omit<LayoutGroupOptions, 'clock'> = {}
): Harness {
    document.body.style.margin = '0'
    const root = document.createElement('div')
    root.style.cssText = 'position: relative; width: 900px; height: 700px;'
    document.body.append(root)
    const mc = createManualClock()
    const group = createLayoutGroup({ ...options, clock: mc.clock })
    const removes: (() => void)[] = []
    return {
        mc,
        group,
        root,
        add(element, layoutOptions) {
            removes.push(group.add(element, layoutOptions))
        },
        dispose() {
            for (const remove of removes) remove()
            group.dispose()
            root.remove()
        },
    }
}

/** Microtask turns: promise reactions (run reports, presence) settle. */
export async function settleMicrotasks(): Promise<void> {
    for (let i = 0; i < 5; i++) await Promise.resolve()
}

/**
 * Runs frames of `frameMs` until `done()` or `limit`, checking every frame.
 * A track from rest starts at its flush (§4.5) and its first frame advances
 * by the time since it, so frame k (from 0) after a flush at a frame instant
 * shows elapsed (k + 1)·dt.
 */
export async function frames(
    mc: ManualClock,
    limit: number,
    check: (elapsed: number, index: number) => void,
    done: () => boolean = () => false,
    frameMs = 16
): Promise<number> {
    let count = 0
    for (; count < limit && !done(); count++) {
        mc.frame(frameMs)
        check(((count + 1) * frameMs) / 1000, count)
        await settleMicrotasks()
    }
    return count
}

export function expectAt(
    element: Element,
    want: OBox,
    label: string,
    tolerance = TOL
): number {
    const got = pageBox(element)
    const error = maxDiff(got, want)
    if (!(error <= tolerance)) {
        throw new Error(
            `${label}: drawn ${JSON.stringify(got)} differs from ${JSON.stringify(want)} by ${error.toFixed(3)} px`
        )
    }
    return error
}

export function expectViewAt(
    element: Element,
    want: OBox,
    label: string,
    tolerance = TOL
): number {
    const got = viewBox(element)
    const error = maxDiff(got, want)
    if (!(error <= tolerance)) {
        throw new Error(
            `${label}: drawn ${JSON.stringify(got)} differs from ${JSON.stringify(want)} by ${error.toFixed(3)} px`
        )
    }
    return error
}

export function report(promise: Promise<LayoutReport>): {
    value: LayoutReport | null
} {
    const holder: { value: LayoutReport | null } = { value: null }
    void promise.then((r) => {
        holder.value = r
    })
    return holder
}

/** On-screen corner radii (x, y per corner) of an element under its scale. */
export function screenRadii(element: HTMLElement): number[] {
    const style = getComputedStyle(element)
    const box = pageBox(element)
    const sx = box.w / element.offsetWidth
    const sy = box.h / element.offsetHeight
    return [
        style.borderTopLeftRadius,
        style.borderTopRightRadius,
        style.borderBottomRightRadius,
        style.borderBottomLeftRadius,
    ].flatMap((value) => {
        const parts = value.split(' ')
        const resolve = (part: string, size: number) =>
            Number.parseFloat(part) * (part.includes('%') ? size / 100 : 1)
        const x = resolve(parts[0]!, element.offsetWidth)
        const y = resolve(parts[1] ?? parts[0]!, element.offsetHeight)
        return [x * sx, y * sy]
    })
}

export function silenceWarnings(): {
    readonly messages: string[]
    restore(): void
} {
    // biome-ignore lint/suspicious/noConsole: capture the expected development warnings
    const original = console.warn
    const messages: string[] = []
    console.warn = (...args: unknown[]) => {
        messages.push(args.map(String).join(' '))
    }
    return {
        messages,
        restore() {
            console.warn = original
        },
    }
}

/** A 900 × 700 positioned stage on a zero-margin body, for a case's nodes. */
export function stage(): HTMLElement {
    document.body.style.margin = '0'
    const root = document.createElement('div')
    root.style.cssText = 'position: relative; width: 900px; height: 700px;'
    document.body.append(root)
    return root
}

/** Bytes as KiB, one decimal. */
export function kib(bytes: number): string {
    return `${(bytes / 1024).toFixed(1)} KiB`
}

/** A grid of absolutely positioned tiles, each a participant of `group`. */
export interface MoverGridShape {
    readonly count: number
    readonly columns: number
    /** Slot pitch, px. */
    readonly pitch: number
    /** Tile edge, px. */
    readonly tile: number
}

/**
 * `count` tiles in reading order, every one moved by a reversal of their slots
 * (no tile keeps its slot when `count` is even). Slot strings are formatted
 * once, so a measured mutation allocates nothing of its own.
 */
export class MoverGrid {
    readonly tiles: HTMLElement[] = []
    readonly removers: (() => void)[] = []
    private readonly forward: { left: string; top: string }[]
    private readonly backward: { left: string; top: string }[]

    constructor(
        root: HTMLElement,
        private readonly group: LayoutGroup,
        readonly shape: MoverGridShape
    ) {
        const slot = (s: number) => ({
            left: `${(s % shape.columns) * shape.pitch}px`,
            top: `${Math.floor(s / shape.columns) * shape.pitch}px`,
        })
        this.forward = Array.from({ length: shape.count }, (_, i) => slot(i))
        this.backward = Array.from({ length: shape.count }, (_, i) =>
            slot(shape.count - 1 - i)
        )
        for (let i = 0; i < shape.count; i++) {
            const tile = document.createElement('div')
            tile.style.cssText = `position: absolute; width: ${shape.tile}px; height: ${shape.tile}px; left: ${this.forward[i]!.left}; top: ${this.forward[i]!.top}`
            root.append(tile)
            this.tiles.push(tile)
            this.removers.push(group.add(tile, { radius: false }))
        }
    }

    /** Moves every tile to its reversed (or its own) slot; no capture, no flush. */
    place(reversed: boolean): void {
        const to = reversed ? this.backward : this.forward
        for (let i = 0; i < this.tiles.length; i++) {
            const style = this.tiles[i]!.style
            style.left = to[i]!.left
            style.top = to[i]!.top
        }
    }

    /** capture() → place() → flush(). */
    commit(reversed: boolean): Promise<LayoutReport> {
        this.group.capture()
        this.place(reversed)
        return this.group.flush()
    }
}
