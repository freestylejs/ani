import { createElement as h, useState } from 'react'
// @ts-expect-error -- bundle.ts loads `.css` as text; tsc has no declaration for it
import LAB_CSS from '../../../packages/web/src/app/ios/style.css'
import {
    CREATOR_APPS,
    IosAppFolder,
} from '../../../packages/web/src/components/ios/ios_app_folder'
import { IosAppStore } from '../../../packages/web/src/components/ios/ios_app_store'
import { IosMessagesMenu } from '../../../packages/web/src/components/ios/ios_messages_menu'
import { IosSwipeActions } from '../../../packages/web/src/components/ios/ios_swipe_actions'
import { STORE_ITEMS } from '../../../packages/web/src/components/ios/store_shared'
import {
    DragFixture,
    SwitchFixture,
} from '../../../packages/web/src/components/layout_examples'
import {
    CardFixture,
    FolderFixture,
} from '../../../packages/web/src/components/layout_fixtures'
import { nextFrame, waitFor } from './assert'
import { mountRoot } from './layout_frames'

/**
 * WebKit coarsens `performance.now()` and `event.timeStamp` to 1 ms, so a
 * write made synchronously inside the event can read up to 1 ms before the
 * event's own stamp. A difference within that resolution is a zero latency;
 * anything below it is still an invalid measurement. The two stamps are
 * floating-point offsets from the time origin, so their difference carries
 * rounding error (WebKit measured −1.000000000001819): a sub-microsecond
 * tolerance absorbs it.
 */
const CLOCK_RESOLUTION_MS = 1
const FLOAT_TOLERANCE_MS = 1e-6
function settleClock(latency: number): number {
    return latency < 0 && latency >= -CLOCK_RESOLUTION_MS - FLOAT_TOLERANCE_MS
        ? 0
        : latency
}

function StatefulSwitch() {
    const [on, setOn] = useState<readonly boolean[]>([false, false, false])
    return h(SwitchFixture, {
        on,
        onToggle: (index: number) =>
            setOn((current) =>
                current.map((value, i) => (i === index ? !value : value))
            ),
    })
}

function StatefulProductScenes() {
    const [folderOpen, setFolderOpen] = useState(false)
    const [cardOpen, setCardOpen] = useState<number | null>(null)
    return h(
        'div',
        null,
        h(
            'button',
            {
                type: 'button',
                'data-qualification-action': 'folder',
                onClick: () => setFolderOpen((open) => !open),
            },
            'Toggle folder'
        ),
        h(FolderFixture, { open: folderOpen }),
        h(
            'button',
            {
                type: 'button',
                'data-qualification-action': 'card',
                onClick: () =>
                    setCardOpen((open) => (open === null ? 0 : null)),
            },
            'Toggle card'
        ),
        h(CardFixture, { open: cardOpen })
    )
}

function required<T>(value: T | null, message: string): T {
    if (value === null) throw new Error(message)
    return value
}

function percentile(values: readonly number[], q: number): number {
    if (values.length === 0) throw new Error('no cadence samples')
    const sorted = [...values].sort((a, b) => a - b)
    const index = Math.min(
        sorted.length - 1,
        Math.max(0, Math.ceil(q * sorted.length) - 1)
    )
    return sorted[index]!
}

async function timestamps(count: number): Promise<number[]> {
    const out: number[] = []
    for (let i = 0; i < count; i++) out.push(await nextFrame())
    return out
}

declare global {
    interface Window {
        aniPointerInput: (
            kind: 'move' | 'down' | 'up',
            x?: number,
            y?: number
        ) => Promise<void>
        /** Set by the runner's `--frame-rate`: the simulated refresh rate. */
        __aniSimulatedHz?: number
    }
}

/* ───────────── the proxy record: samples, p50/p95, tier, refresh label ───────────── */

/** Every bed measures at least this many samples per metric (4.C, perf W6). */
const TRIALS = 30
const TIER =
    'production proxy: wall clock, advisory (G4); not input-to-photon, not display presentation'

/** The qualification cases run long: 30 trials per bed, each a real animation. */
export const caseTimeouts: Record<string, number> = {
    EVENT_DOM_RESPONSE_PROXY: 120_000,
    RAF_CADENCE_PROXY: 60_000,
    BED_FOLDER: 120_000,
    BED_CARD: 120_000,
    BED_APP_FOLDER: 120_000,
    BED_SWIPE_RELEASE: 120_000,
    BED_DRAG_REORDER: 120_000,
    BED_APP_STORE: 120_000,
    BED_MESSAGES_MENU: 240_000,
}

interface Metric {
    readonly unit: 'ms'
    readonly samples: number
    readonly p50: number
    readonly p95: number
    readonly max: number
}

function metric(values: readonly number[]): Metric {
    if (values.length === 0) throw new Error('a metric with no samples')
    if (values.some((v) => !Number.isFinite(v))) {
        throw new Error(`a non-finite sample in ${values.join(',')}`)
    }
    return {
        unit: 'ms',
        samples: values.length,
        p50: percentile(values, 0.5),
        p95: percentile(values, 0.95),
        max: Math.max(...values),
    }
}

/** The refresh this page ran at: simulated (the runner's `--frame-rate`) or native. */
function refresh(): { label: string; simulatedHz: number | null } {
    const hz = window.__aniSimulatedHz ?? null
    return hz === null
        ? {
              label: 'native browser rAF (not a display refresh rate)',
              simulatedHz: null,
          }
        : {
              label: `simulated ${hz} Hz (timer-driven rAF replacement; not display presentation)`,
              simulatedHz: hz,
          }
}

/**
 * One qualification record: a readable line and `json=` for the report. The
 * 2-interval figure is the tentative input target of NATIVE_QUALITY.md,
 * reported, never gated: a wall-clock proxy cannot block (G4).
 */
function record(
    bed: string,
    scene: string,
    metrics: Record<string, Metric>,
    notes: readonly string[] = []
): string {
    const { label, simulatedHz } = refresh()
    for (const [name, m] of Object.entries(metrics)) {
        if (m.samples < TRIALS) {
            throw new Error(
                `${bed}: ${name} has ${m.samples} samples, need ${TRIALS}`
            )
        }
    }
    const interval = metrics.frame_interval_ms?.p50
    const parts = [
        `bed=${bed}`,
        `scene=${scene}`,
        `tier=${TIER}`,
        `refresh=${label}`,
        ...Object.entries(metrics).map(
            ([name, m]) =>
                `${name}: samples=${m.samples} p50=${m.p50.toFixed(2)} p95=${m.p95.toFixed(2)} max=${m.max.toFixed(2)}`
        ),
        ...(interval !== undefined && metrics.event_to_first_dom_write_ms
            ? [
                  `event_p95_vs_2_intervals=${metrics.event_to_first_dom_write_ms.p95 <= 2 * interval ? 'within' : 'above'} (tentative target, informational)`,
              ]
            : []),
        ...notes,
        ...(stampSources.size > 0
            ? [`input_timestamp=${[...stampSources].join(' | ')}`]
            : []),
        `dpr=${devicePixelRatio}`,
    ]
    const data = JSON.stringify({
        bed,
        scene,
        tier: 'production-proxy',
        refresh: simulatedHz === null ? 'native' : `simulated-${simulatedHz}`,
        metrics,
    })
    return `${parts.join('; ')}; json=${data}`
}

const stampSources = new Set<string>()

/**
 * The input's timestamp in `performance.now()` time: the event's own
 * `timeStamp` where the browser reports it in that timebase, else (WebKit
 * stamps native events in another timebase) the time the listener ran, which
 * leaves out the browser's input queue. The record names the source.
 */
function inputStamp(event: Event): number {
    const now = performance.now()
    if (Math.abs(event.timeStamp - now) < 60_000) {
        stampSources.add('event.timeStamp')
        return event.timeStamp
    }
    stampSources.add(
        'listener time (event.timeStamp is not in performance.now() time)'
    )
    return now
}

function intervalsOf(sampled: readonly number[]): number[] {
    return sampled.slice(1).map((t, i) => t - sampled[i]!)
}

/**
 * Waits until nothing under `root` has mutated, and no Web Animation runs
 * under it (a native run, C-5.8, writes nothing in flight), for `quiet` frames.
 */
async function settle(root: HTMLElement, quiet = 6): Promise<void> {
    let mutations = 0
    const observer = new MutationObserver((records) => {
        mutations += records.length
    })
    observer.observe(root, {
        subtree: true,
        attributes: true,
        childList: true,
        characterData: true,
    })
    try {
        let still = 0
        for (let i = 0; i < 400 && still < quiet; i++) {
            await nextFrame()
            mutations += observer.takeRecords().length
            const animations = root.getAnimations({ subtree: true })
            const running = animations.some(
                (a) => a.playState === 'running' || a.pending
            )
            if (mutations === 0 && !running) still++
            else still = 0
            mutations = 0
        }
        if (still < quiet) throw new Error('the scene never settled')
    } finally {
        observer.disconnect()
    }
}

interface ClickBed {
    readonly bed: string
    readonly scene: string
    /** The scene root the first DOM write is looked for under. */
    readonly root: HTMLElement
    /** The measured input: a click on this element. */
    target(): HTMLElement
    /** Returns the scene to rest after a trial, when a click does not toggle. */
    reset?(): Promise<void>
}

/**
 * 30 scripted clicks: event to first DOM write (the click's own timestamp to
 * the first mutation record under the scene), and the rAF intervals of the
 * frames that follow, across every trial.
 */
async function clickTrials(bed: ClickBed): Promise<string> {
    const latencies: number[] = []
    const intervals: number[] = []
    for (let trial = 0; trial < TRIALS; trial++) {
        await settle(bed.root)
        let first: number | null = null
        const observer = new MutationObserver((records) => {
            if (first === null && records.length > 0) first = performance.now()
        })
        observer.observe(bed.root, {
            subtree: true,
            attributes: true,
            childList: true,
        })
        const target = bed.target()
        let stamp = Number.NaN
        target.addEventListener(
            'click',
            (event) => {
                stamp = inputStamp(event)
            },
            { capture: true, once: true }
        )
        target.click()
        const frames = await timestamps(14)
        observer.takeRecords()
        observer.disconnect()
        if (first === null) {
            throw new Error(
                `${bed.bed}: trial ${trial} wrote nothing to the DOM`
            )
        }
        const latency = settleClock(first - stamp)
        if (!(latency >= 0 && latency < 1000)) {
            throw new Error(
                `${bed.bed}: invalid event-to-DOM latency ${latency}`
            )
        }
        latencies.push(latency)
        intervals.push(...intervalsOf(frames))
        if (bed.reset) {
            await settle(bed.root)
            await bed.reset()
        }
    }
    return record(bed.bed, bed.scene, {
        event_to_first_dom_write_ms: metric(latencies),
        frame_interval_ms: metric(intervals),
    })
}

function stateful(
    name: string,
    render: (on: boolean, toggle: () => void) => ReturnType<typeof h>
) {
    return function Stateful() {
        const [on, setOn] = useState(false)
        return h(
            'div',
            { 'data-qualification-bed': name },
            render(on, () => setOn((v) => !v))
        )
    }
}

const StatefulFolder = stateful('folder', (on, toggle) =>
    h(
        'div',
        null,
        h(
            'button',
            {
                type: 'button',
                'data-qualification-action': 'toggle',
                onClick: toggle,
            },
            'Toggle folder'
        ),
        h(FolderFixture, { open: on })
    )
)

const StatefulCard = stateful('card', (on, toggle) =>
    h(
        'div',
        null,
        h(
            'button',
            {
                type: 'button',
                'data-qualification-action': 'toggle',
                onClick: toggle,
            },
            'Toggle card'
        ),
        h(CardFixture, { open: on ? 0 : null })
    )
)

function action(view: { host: HTMLElement }, selector: string): HTMLElement {
    return required(
        view.host.querySelector<HTMLElement>(selector),
        `${selector} missing`
    )
}

/** An isolated stage like the lab's (the route's own CSS, no clock override). */
function labStage(): HTMLElement {
    if (!document.querySelector('style[data-ios-lab-css]')) {
        const style = document.createElement('style')
        style.setAttribute('data-ios-lab-css', '')
        style.textContent = LAB_CSS as string
        document.head.append(style)
    }
    document.body.style.margin = '0'
    return document.body
}

function labScene(id: string, children: ReturnType<typeof h>, light = false) {
    return h(
        'main',
        { className: 'ios-lab-isolated', 'data-ios-lab': 'isolated' },
        h(
            'div',
            {
                className: `ios-lab-scene ${light ? 'is-light' : 'is-dark'}`,
                'data-ios-scene': id,
            },
            children
        )
    )
}

function svgImage(width: number, height: number, fill: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${fill}"/></svg>`
    return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/* ───────────────────── bed 1: the switch (cadence and event) ───────────────────── */

export async function RAF_CADENCE_PROXY(): Promise<string> {
    const view = mountRoot()
    let observer: MutationObserver | null = null
    try {
        await view.render(h(StatefulSwitch))
        await nextFrame()

        const button = required(
            view.host.querySelector<HTMLButtonElement>('button[role="switch"]'),
            'switch button missing'
        )
        const knob = required(
            view.host.querySelector<HTMLElement>('[data-lk="switch-0"]'),
            'switch layout participant missing'
        )
        let styleMutations = 0
        observer = new MutationObserver((records) => {
            styleMutations += records.length
        })
        observer.observe(knob, {
            attributes: true,
            attributeFilter: ['style'],
        })

        // one sustained run: 30+ toggles back to back, a frame sample after each
        const intervals: number[] = []
        for (let i = 0; i < 3; i++) {
            button.click()
            const sampled = await timestamps(31)
            intervals.push(...intervalsOf(sampled))
        }
        styleMutations += observer.takeRecords().length
        if (styleMutations === 0) {
            throw new Error('product switch produced no layout style mutations')
        }
        return record(
            'switch',
            'SwitchFixture toggle (cadence while it animates)',
            { frame_interval_ms: metric(intervals) },
            [`product_style_mutations=${styleMutations}`]
        )
    } finally {
        observer?.disconnect()
        view.dispose()
    }
}

export async function EVENT_DOM_RESPONSE_PROXY(): Promise<string> {
    const view = mountRoot()
    try {
        await view.render(h(StatefulSwitch))
        await nextFrame()
        return await clickTrials({
            bed: 'switch',
            scene: 'SwitchFixture toggle',
            root: view.host,
            target: () => action(view, 'button[role="switch"]'),
        })
    } finally {
        view.dispose()
    }
}

/* ───────────────────────── beds 2 and 3: folder and card ───────────────────────── */

async function fixtureBed(
    bed: string,
    scene: string,
    component: () => ReturnType<typeof h>
): Promise<string> {
    const view = mountRoot()
    try {
        await view.render(h(component))
        await nextFrame()
        return await clickTrials({
            bed,
            scene,
            root: view.host,
            target: () => action(view, '[data-qualification-action="toggle"]'),
        })
    } finally {
        view.dispose()
    }
}

export const BED_FOLDER = (): Promise<string> =>
    fixtureBed(
        'folder',
        'FolderFixture open/close (shared surface, nested icons)',
        StatefulFolder
    )

export const BED_CARD = (): Promise<string> =>
    fixtureBed(
        'card',
        'CardFixture open/close (App Store card, nested ids)',
        StatefulCard
    )

/* ───────────────── bed 4: the iOS app folder (real lab component) ───────────────── */

export async function BED_APP_FOLDER(): Promise<string> {
    labStage()
    const view = mountRoot()
    try {
        const items = CREATOR_APPS.map((item, i) => ({
            id: item.id,
            label: item.label,
            iconSrc: svgImage(
                120,
                120,
                ['#5b8def', '#f29d4b', '#58b368', '#c75fd1', '#e5534b'][i % 5]!
            ),
        }))
        await view.render(
            labScene(
                'ios-app-folder',
                h(IosAppFolder, { items, onSelect: () => undefined })
            )
        )
        await nextFrame()
        const open = () => action(view, '[data-folder-open]')
        const dialog = action(view, 'dialog')
        return await clickTrials({
            bed: 'ios-app-folder',
            scene: 'IosAppFolder: open the folder preview (Escape returns it to rest)',
            root: view.host,
            target: open,
            reset: async () => {
                dialog.dispatchEvent(
                    new KeyboardEvent('keydown', {
                        key: 'Escape',
                        bubbles: true,
                        cancelable: true,
                    })
                )
                await settle(view.host)
            },
        })
    } finally {
        view.dispose()
    }
}

/* ───── beds 5 and 6: drags: input to first write, release to first moving frame ───── */

interface DragSpec {
    readonly bed: string
    readonly scene: string
    /** Mutations are looked for under this element. */
    readonly root: HTMLElement
    /** The dragged element: its box is what "moving" means. */
    readonly surface: HTMLElement
    /** Where the pointer goes down, and each of the six moves' offset. */
    plan(): { x: number; y: number; dx: number; dy: number }
    readonly notes: readonly string[]
}

/** A Pan's mouse slop (G-4.1): the first move at this distance begins the drag. */
const MOUSE_SLOP_PX = 6

/**
 * 30 real-mouse drags (the runner's `aniPointerInput`, Playwright's mouse): the
 * timestamp of the first pointermove at the Pan's slop to the first DOM write,
 * the pointerup's timestamp to the first DOM write after release, and to the first frame at
 * which the dragged box differs from the held box (the release's first moving
 * frame: an upper bound, by at most one frame, as the read follows the frame's
 * writes).
 */
async function dragTrials(spec: DragSpec): Promise<string> {
    const { root, surface } = spec
    const moveLatency: number[] = []
    const releaseWrite: number[] = []
    const releaseLatency: number[] = []
    const intervals: number[] = []
    const origin = (): { x: number; y: number } => {
        const box = surface.getBoundingClientRect()
        return { x: box.left, y: box.top }
    }
    for (let trial = 0; trial < TRIALS; trial++) {
        await settle(root)
        const { x, y, dx, dy } = spec.plan()
        await window.aniPointerInput('move', x, y)
        await window.aniPointerInput('down')

        // The input that writes is the first move at the Pan's mouse slop
        // (6 px, G-4.1): moves inside it are not a drag yet and write nothing.
        let moveStamp = Number.NaN
        const onMove = (event: PointerEvent) => {
            if (
                Number.isNaN(moveStamp) &&
                Math.hypot(event.clientX - x, event.clientY - y) >=
                    MOUSE_SLOP_PX
            )
                moveStamp = inputStamp(event)
        }
        surface.addEventListener('pointermove', onMove, { capture: true })
        let firstMove: number | null = null
        const writes = new MutationObserver((records) => {
            if (firstMove === null && records.length > 0)
                firstMove = performance.now()
        })
        writes.observe(root, { subtree: true, attributes: true })
        for (let step = 1; step <= 6; step++) {
            await window.aniPointerInput('move', x + step * dx, y + step * dy)
        }
        // the write lands on the next frames: wait for it (bounded)
        for (let wait = 0; wait < 6 && firstMove === null; wait++) {
            await nextFrame()
        }
        writes.takeRecords()
        writes.disconnect()
        surface.removeEventListener('pointermove', onMove, { capture: true })
        if (firstMove === null)
            throw new Error(
                `${spec.bed} trial ${trial}: the drag wrote nothing (move stamp ${moveStamp}, active ${document.activeElement?.tagName})`
            )
        const toWrite = settleClock(firstMove - moveStamp)
        if (!(toWrite >= 0 && toWrite < 1000)) {
            throw new Error(`invalid event-to-DOM latency ${toWrite}`)
        }
        moveLatency.push(toWrite)
        await timestamps(2)

        let upStamp = Number.NaN
        window.addEventListener(
            'pointerup',
            (event) => {
                upStamp = inputStamp(event)
            },
            { capture: true, once: true }
        )
        let firstRelease: number | null = null
        const after = new MutationObserver((records) => {
            if (firstRelease === null && records.length > 0)
                firstRelease = performance.now()
        })
        after.observe(root, { subtree: true, attributes: true })
        const held = origin()
        // a native run (C-5.8) answers the release with Web Animations, not
        // a DOM write: the first animation the release starts is its first
        // write (one already there before the lift does not count)
        const before = new Set(root.getAnimations({ subtree: true }))
        const animated = () =>
            root.getAnimations({ subtree: true }).some((a) => !before.has(a))
        await window.aniPointerInput('up')
        if (firstRelease === null && animated())
            firstRelease = performance.now()
        let firstMoving: number | null = null
        const released: number[] = []
        for (let frame = 0; frame < 14; frame++) {
            const at = await nextFrame()
            if (firstRelease === null && animated()) firstRelease = at
            released.push(at)
            const now = origin()
            if (
                firstMoving === null &&
                Math.hypot(now.x - held.x, now.y - held.y) > 0.05
            ) {
                firstMoving = at
            }
        }
        after.takeRecords()
        after.disconnect()
        if (firstRelease === null)
            throw new Error(
                `${spec.bed} trial ${trial}: the release wrote nothing`
            )
        if (firstMoving === null)
            throw new Error(
                `${spec.bed} trial ${trial}: nothing moved after the release`
            )
        const relWrite = firstRelease - upStamp
        const relMoving = firstMoving - upStamp
        if (
            !(
                relWrite >= 0 &&
                relWrite < 1000 &&
                relMoving >= 0 &&
                relMoving < 1000
            )
        ) {
            throw new Error(
                `invalid release latency (write ${relWrite}, moving frame ${relMoving})`
            )
        }
        releaseWrite.push(relWrite)
        releaseLatency.push(relMoving)
        intervals.push(...intervalsOf(released))
    }
    return record(
        spec.bed,
        spec.scene,
        {
            event_to_first_dom_write_ms: metric(moveLatency),
            release_to_first_dom_write_ms: metric(releaseWrite),
            release_to_first_moving_frame_ms: metric(releaseLatency),
            frame_interval_ms: metric(intervals),
        },
        [
            'input=scripted real mouse (Playwright), timestamped by the page',
            'first_moving_frame=first rAF frame whose box differs from the held box (upper bound, at most one frame late); release_to_first_dom_write is the first write of any kind, or the start of a native run’s animations',
            ...spec.notes,
        ]
    )
}

/** Bed 5: a swipe row on `SwipeRowEngine` (core `Channel` springs, not the layout drive): labelled as such. */
export async function BED_SWIPE_RELEASE(): Promise<string> {
    labStage()
    const view = mountRoot()
    try {
        await view.render(
            labScene(
                'swipe-actions',
                h(IosSwipeActions, { onAction: () => undefined })
            )
        )
        await nextFrame()
        const root = action(view, '[data-swipe-root]')
        const surface = action(view, '[data-swipe-surface]')
        return await dragTrials({
            bed: 'swipe-actions',
            scene: 'IosSwipeActions: drag 72 px with the real mouse, release',
            root,
            surface,
            plan() {
                const box = surface.getBoundingClientRect()
                const rootBox = root.getBoundingClientRect()
                // the part of the row surface that shows
                const x =
                    (Math.max(box.left, rootBox.left) +
                        Math.min(box.right, rootBox.right)) /
                    2
                // an open row is dragged back, a closed one is opened
                const direction = box.left - rootBox.left < -1 ? 1 : -1
                return {
                    x,
                    y: box.top + box.height / 2,
                    dx: direction * 12,
                    dy: 0,
                }
            },
            notes: [
                'engine=SwipeRowEngine (closed-form spring channels on the Ani clock), not the layout drive: the release metric here is the row engine, not layout take/move/release',
            ],
        })
    } finally {
        view.dispose()
    }
}

/**
 * Bed 6: the showcase drag list, built on the layout drive
 * (`useLayoutDrive`: `take`, `move`, `release(velocity)`): the authoritative
 * source of the release-to-first-moving-frame metric. A row is dragged 24 px
 * (inside its slot, so no reorder) and released.
 */
export async function BED_DRAG_REORDER(): Promise<string> {
    const view = mountRoot()
    try {
        function Harness() {
            const [order, setOrder] = useState([0, 1, 2, 3])
            return h(DragFixture, { order, onReorder: setOrder })
        }
        await view.render(h(Harness))
        await nextFrame()
        const row = action(view, '[data-drag-row="0"]')
        return await dragTrials({
            bed: 'drag-reorder',
            scene: 'DragFixture (useLayoutDrive take/move/release): drag a row 24 px, release',
            root: view.host,
            surface: row,
            plan() {
                const box = row.getBoundingClientRect()
                return {
                    x: box.left + box.width / 2,
                    y: box.top + box.height / 2,
                    dx: 0,
                    dy: 4,
                }
            },
            notes: [
                'engine=layout drive (take/move/release): the authoritative release_to_first_moving_frame source',
            ],
        })
    } finally {
        view.dispose()
    }
}

/* ───────── beds 7 to 9: the 4.D iOS beds (App Store, Messages menu; the folder is bed 4) ───────── */

/** Bed 7: the App Store: open a card (shared layout, presence), close it by its button. */
export async function BED_APP_STORE(): Promise<string> {
    labStage()
    const view = mountRoot()
    try {
        const fills = ['#5b8def', '#f29d4b', '#58b368', '#c75fd1', '#e5534b']
        const items = STORE_ITEMS.map((item, i) => ({
            ...item,
            imageSrc: svgImage(
                item.imageWidth ?? 800,
                item.imageHeight ?? 1000,
                fills[i % fills.length]!
            ),
        }))
        await view.render(
            labScene(
                'app-store',
                h(IosAppStore, {
                    items,
                    avatarSrc: svgImage(64, 64, '#8e8e93'),
                }),
                true
            )
        )
        await nextFrame()
        const root = action(view, '[data-ios-store]')
        return await clickTrials({
            bed: 'app-store',
            scene: 'IosAppStore: open the first card (its close button returns it to rest)',
            root,
            target: () => action(view, '[data-store-card]'),
            reset: async () => {
                action(view, '[data-store-close]').click()
                await settle(root)
            },
        })
    } finally {
        view.dispose()
    }
}

/**
 * Bed 8: the Messages context menu. Three input-to-write metrics through one
 * trial: the context-menu key (keyboard open: event to first DOM write), a
 * real-mouse drag onto an item after a real 600 ms hold (the highlight's
 * event to first DOM write), and the release on an item (release to first DOM
 * write, and to the first frame the bubble leaves the lifted copy's box: the
 * layout handoff's release). The hold is a timer, not a measured input: the
 * long press itself has no input event of its own to time. It is 600 ms
 * against LongPress's default 0.5 s: the margin keeps the press from racing
 * the threshold under load.
 */
export async function BED_MESSAGES_MENU(): Promise<string> {
    labStage()
    const view = mountRoot()
    try {
        await view.render(
            labScene(
                'messages',
                h(IosMessagesMenu, { onChoose: () => undefined }),
                true
            )
        )
        await nextFrame()
        const root = action(view, '[data-ios-messages]')
        const bubble = () => action(view, '[data-message-bubble="m3"]')
        const sheet = () => action(view, '[data-messages-sheet]')
        const keyOpen: number[] = []
        const highlight: number[] = []
        const releaseWrite: number[] = []
        const releaseMoving: number[] = []
        const intervals: number[] = []
        const firstWrite = (watch: HTMLElement) => {
            const state: { at: number | null } = { at: null }
            const observer = new MutationObserver((records) => {
                if (state.at === null && records.length > 0)
                    state.at = performance.now()
            })
            observer.observe(watch, {
                subtree: true,
                attributes: true,
                childList: true,
            })
            return {
                read: () => {
                    observer.takeRecords()
                    observer.disconnect()
                    return state.at
                },
            }
        }
        const finite = (value: number, label: string) => {
            if (!(value >= 0 && value < 1000))
                throw new Error(`invalid ${label} latency ${value}`)
            return value
        }
        for (let trial = 0; trial < TRIALS; trial++) {
            // keyboard: the context-menu key opens the menu
            await settle(root)
            const target = bubble()
            target.focus({ preventScroll: true })
            let keyStamp = Number.NaN
            target.addEventListener(
                'keydown',
                (event) => {
                    keyStamp = inputStamp(event)
                },
                { capture: true, once: true }
            )
            const opened = firstWrite(root)
            target.dispatchEvent(
                new KeyboardEvent('keydown', {
                    key: 'ContextMenu',
                    bubbles: true,
                    cancelable: true,
                })
            )
            const frames = await timestamps(14)
            const openWrite = opened.read()
            if (openWrite === null)
                throw new Error(
                    `trial ${trial}: the context-menu key wrote nothing`
                )
            keyOpen.push(finite(openWrite - keyStamp, 'key-to-DOM'))
            intervals.push(...intervalsOf(frames))
            sheet().dispatchEvent(
                new KeyboardEvent('keydown', {
                    key: 'Escape',
                    bubbles: true,
                    cancelable: true,
                })
            )
            await settle(root)

            // pointer: hold, drag onto Copy, release
            const box = bubble().getBoundingClientRect()
            await window.aniPointerInput(
                'move',
                box.left + box.width / 2,
                box.top + box.height / 2
            )
            await window.aniPointerInput('down')
            await new Promise((done) => setTimeout(done, 600))
            await settle(root)
            const copy = action(view, '[data-menu-item="action:copy"]')
            const c = copy.getBoundingClientRect()
            let moveStamp = Number.NaN
            window.addEventListener(
                'pointermove',
                (event) => {
                    moveStamp = inputStamp(event)
                },
                { capture: true, once: true }
            )
            const moved = firstWrite(root)
            await window.aniPointerInput(
                'move',
                c.left + c.width / 2,
                c.top + c.height / 2
            )
            for (
                let wait = 0;
                wait < 6 && !copy.hasAttribute('data-highlighted');
                wait++
            )
                await nextFrame()
            const moveWrite = moved.read()
            if (moveWrite === null)
                throw new Error(
                    `trial ${trial}: the drag onto Copy wrote nothing`
                )
            highlight.push(finite(moveWrite - moveStamp, 'drag-to-DOM'))
            await timestamps(2)

            let upStamp = Number.NaN
            // the write observer starts inside the pointerup's capture phase, so a
            // late write of something still settling cannot count as the release's
            let released: ReturnType<typeof firstWrite> | null = null
            window.addEventListener(
                'pointerup',
                (event) => {
                    upStamp = inputStamp(event)
                    released = firstWrite(root)
                },
                { capture: true, once: true }
            )
            const lifted = action(view, '[data-message-lifted]')
            const held = lifted.getBoundingClientRect()
            await window.aniPointerInput('up')
            let firstMoving: number | null = null
            const afterFrames: number[] = []
            for (let frame = 0; frame < 14; frame++) {
                const at = await nextFrame()
                afterFrames.push(at)
                // the bubble returns to the list; until then the lifted copy holds
                const live =
                    view.host.querySelector<HTMLElement>(
                        '[data-message-bubble="m3"]'
                    ) ?? lifted
                const now = live.getBoundingClientRect()
                if (
                    firstMoving === null &&
                    Math.hypot(now.left - held.left, now.top - held.top) > 0.05
                )
                    firstMoving = at
            }
            const releaseAt =
                (released as ReturnType<typeof firstWrite> | null)?.read() ??
                null
            if (releaseAt === null)
                throw new Error(`trial ${trial}: the release wrote nothing`)
            if (firstMoving === null)
                throw new Error(
                    `trial ${trial}: nothing moved after the release`
                )
            releaseWrite.push(finite(releaseAt - upStamp, 'release-to-DOM'))
            releaseMoving.push(
                finite(firstMoving - upStamp, 'release-to-moving')
            )
            intervals.push(...intervalsOf(afterFrames))
        }
        return record(
            'messages-menu',
            'IosMessagesMenu: ContextMenu key; real-mouse hold 600 ms, drag onto Copy, release',
            {
                event_to_first_dom_write_ms: metric(keyOpen),
                drag_highlight_to_first_dom_write_ms: metric(highlight),
                release_to_first_dom_write_ms: metric(releaseWrite),
                release_to_first_moving_frame_ms: metric(releaseMoving),
                frame_interval_ms: metric(intervals),
            },
            [
                'event_to_first_dom_write=the ContextMenu keydown (synthetic) to the first write; the 500 ms (library default) long-press hold is a bed timer and not measured',
                'engine=layout shared element handoff plus presence (no drive): the release metric is the bubble leaving the lifted copy box, not the layout drive source',
            ]
        )
    } finally {
        view.dispose()
    }
}

export async function PRODUCT_SCENE_COVERAGE_OBSERVATION(): Promise<string> {
    const view = mountRoot()
    let observer: MutationObserver | null = null
    try {
        await view.render(h(StatefulProductScenes))
        await nextFrame()

        const folderButton = required(
            view.host.querySelector<HTMLButtonElement>(
                '[data-qualification-action="folder"]'
            ),
            'folder qualification action missing'
        )
        const cardButton = required(
            view.host.querySelector<HTMLButtonElement>(
                '[data-qualification-action="card"]'
            ),
            'card qualification action missing'
        )
        let folderStyleMutations = 0
        let cardStyleMutations = 0
        observer = new MutationObserver((records) => {
            for (const record of records) {
                const target = record.target
                if (!(target instanceof HTMLElement)) continue
                const layoutKey = target.dataset.lk ?? ''
                const layoutId = target.dataset.layoutId ?? ''
                if (layoutKey.startsWith('folder-')) folderStyleMutations++
                if (layoutId.startsWith('card-')) cardStyleMutations++
            }
        })
        observer.observe(view.host, {
            subtree: true,
            attributes: true,
            attributeFilter: ['style'],
        })

        folderButton.click()
        await waitFor(
            () => folderStyleMutations > 0,
            2000,
            'folder product layout observation'
        )
        cardButton.click()
        await waitFor(
            () => cardStyleMutations > 0,
            2000,
            'card product layout observation'
        )

        return [
            'bounded product-scene observation; not full native-scene certification',
            'reuses FolderFixture and CardFixture from the web showcase fixtures',
            'scene=FolderFixture + CardFixture',
            `folder_style_mutations=${folderStyleMutations}`,
            `card_style_mutations=${cardStyleMutations}`,
            'no performance threshold applied',
        ].join('; ')
    } finally {
        observer?.disconnect()
        view.dispose()
    }
}
