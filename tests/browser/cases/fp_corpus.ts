// Uncaptured-change corpus (P0 0.E, P1 1.C): one real-browser row per former
// trigger-check false positive (strategy/findings.md L4, L5, L7, L8, S3) and
// per benign Ani write (a follower's sibling width, a presence's filter and
// opacity, a ticking text), each judged by the engine's measured check
// (ARCHITECTURE §7.5). Each false-positive row also runs a positive control (a
// real uncaptured change next to the benign one) so it cannot pass because the
// detector went quiet; the true-positive rows warn exactly once, per
// participant, in vanilla and in React.

import * as ani from '@freestylejs/ani-core'
import {
    createManualClock,
    type ManualClock,
} from '@freestylejs/ani-core/testing'
import { createLayoutGroup, layoutRuntime } from '@freestylejs/ani-layout'
import { useFollow } from '@freestylejs/ani-react'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    usePresence,
} from '@freestylejs/ani-react/layout'
import { createElement as h, type ReactNode, useState } from 'react'
import { flushSync } from 'react-dom'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { IosMessagesMenu } from '../../../packages/web/src/components/ios/ios_messages_menu'
import { macrotask, microtasks, mountRoot } from './layout_frames'

const DOCS = 'https://ani.freestylejs.dev/docs/errors#'
/** One `ANI_DEV_LAYOUT_UNCAPTURED` line about the participant `described`. */
const uncaptured = (described: string): RegExp =>
    new RegExp(
        `^\\[ANI_DEV_LAYOUT_UNCAPTURED\\] A layout participant \\(${described}[^)]*\\) .*useLayoutTrigger\\(\\).* ${DOCS}ani_dev_layout_uncaptured$`
    )

const STALE = `[ANI_DEV_LAYOUT_STALE] no valid measurement of what was presented (capture-less or aged flush), so participants that moved appear at their new layout without motion. Call capture() (or update()) in the task that changes the DOM. ${DOCS}ani_dev_layout_stale`

/* ─────────────────────────────── helpers ─────────────────────────────── */

function captureLogs() {
    const logged: string[] = []
    const { warn, error } = console
    const text = (args: unknown[]) => args.map(String).join(' ')
    console.warn = (...args: unknown[]) => void logged.push(text(args))
    console.error = (...args: unknown[]) =>
        void logged.push(`console.error: ${text(args)}`)
    const uncaught = (event: ErrorEvent) =>
        void logged.push(`pageerror: ${event.message}`)
    addEventListener('error', uncaught)
    return {
        logged,
        restore() {
            console.warn = warn
            console.error = error
            removeEventListener('error', uncaught)
        },
    }
}

/** The logs so far are exactly `want` (in order); then forgets them. */
function expectLogs(
    logged: string[],
    want: readonly (string | RegExp)[],
    label: string
): void {
    const got = logged.splice(0)
    const same = (line: string, w: string | RegExp) =>
        typeof w === 'string' ? line === w : w.test(line)
    if (
        got.length === want.length &&
        got.every((line, i) => same(line, want[i]!))
    )
        return
    throw new Error(
        `${label}: logged ${got.length === 0 ? 'nothing' : got.map((l) => `"${l}"`).join(', ')}; want ${want.length === 0 ? 'nothing' : want.map((l) => `"${l}"`).join(', ')}`
    )
}

/** Out-of-commit work: lets the mutation observer and a frame run. */
async function settle(mc: ManualClock, count = 3): Promise<void> {
    for (let i = 0; i < count; i++) {
        mc.frame(16)
        await microtasks()
        await macrotask()
    }
}

function q<T extends HTMLElement = HTMLElement>(
    parent: ParentNode,
    selector: string
): T {
    const element = parent.querySelector<T>(selector)
    if (!element) throw new Error(`${selector} is not rendered`)
    return element
}

function Item({ id }: { id: string }): ReactNode {
    const ref = useLayout<HTMLLIElement>()
    return h('li', { ref, 'data-id': id, style: { height: 40 } })
}

/** Mounts `node`, runs `body` with the logs captured, unmounts. */
async function row(
    node: (clock: ani.Clock) => ReactNode,
    body: (
        host: HTMLElement,
        mc: ManualClock,
        logged: string[]
    ) => Promise<string>
): Promise<string> {
    const logs = captureLogs()
    const mc = createManualClock()
    const view = mountRoot()
    try {
        await view.render(node(mc.clock))
        await settle(mc)
        expectLogs(logs.logged, [], 'mount')
        return await body(view.host, mc, logs.logged)
    } finally {
        view.dispose()
        logs.restore()
    }
}

/* ──────────────────────────────── rows ──────────────────────────────── */

/**
 * L4: an owned write (a CSSOM `translate`) re-serializes a server-rendered
 * style attribute (`top:0` reads back as `top: 0px`) with no authored change.
 */
export async function L4SsrStyleReserialization(): Promise<string> {
    const logs = captureLogs()
    const mc = createManualClock()
    function Styled(): ReactNode {
        const ref = useLayout<HTMLLIElement>()
        return h('li', { ref, style: { top: 0, width: '150%', height: 40 } })
    }
    const app = h(LayoutGroup, { clock: mc.clock }, h('ul', null, h(Styled)))
    const markup = renderToString(app)
    if (!markup.includes('style="top:0;width:150%;height:40px"'))
        throw new Error(`server markup: ${markup}`)
    const container = document.createElement('div')
    container.innerHTML = markup
    document.body.append(container)
    let root: ReturnType<typeof hydrateRoot> | null = null
    try {
        flushSync(() => {
            root = hydrateRoot(container, app)
        })
        await settle(mc)
        expectLogs(logs.logged, [], 'hydration')
        const item = q(container, 'li')
        const serverText = item.getAttribute('style')
        item.style.setProperty('translate', '4px 0px', 'important')
        await settle(mc)
        const rewritten = item.getAttribute('style') ?? ''
        if (rewritten.includes('top:0;'))
            throw new Error(
                `the owned write did not re-serialize: ${rewritten}`
            )
        expectLogs(logs.logged, [], 'owned write on server markup')
        item.style.removeProperty('translate')
        await settle(mc)
        // positive control: a real authored change from no commit still warns
        item.style.width = '50%'
        await settle(mc)
        expectLogs(logs.logged, [uncaptured('li')], 'authored change (control)')
        return `"${serverText}" → "${rewritten}": no warning; control warned once`
    } finally {
        flushSync(() => root?.unmount())
        container.remove()
        logs.restore()
    }
}

/**
 * L5: a gesture's style change on an element it holds is read into the hold
 * every frame (§5.10), so it is no trigger-contract miss.
 */
export async function L5GestureStyleOnHeldElement(): Promise<string> {
    let drive: ReturnType<typeof useLayoutDrive> | null = null
    function Held(): ReactNode {
        drive = useLayoutDrive()
        const ref = useLayout<HTMLLIElement>()
        return h('li', { ref, 'data-held': '', style: { height: 40 } })
    }
    return row(
        (clock) =>
            h(
                LayoutGroup,
                { clock },
                h('ul', null, h(Held), h(Item, { id: 'b' }))
            ),
        async (host, mc, logged) => {
            const held = q(host, '[data-held]')
            const handle = drive!.take(held)
            if (handle.state !== 'held')
                throw new Error(`take(): state ${handle.state}`)
            for (const scale of [0.95, 0.9, 0.85]) {
                held.style.setProperty('--drag-s', String(scale))
                held.style.width = `${scale * 100}%`
                await settle(mc, 1)
            }
            expectLogs(logged, [], 'gesture style on the held element')
            // positive control: its sibling is not held
            q(host, '[data-id="b"]').style.width = '50%'
            await settle(mc)
            expectLogs(logged, [uncaptured('li')], 'sibling change (control)')
            handle.release()
            await settle(mc, 90)
            expectLogs(logged, [], 'release')
            return 'held style frames: no warning; control warned once'
        }
    )
}

/**
 * CP1-J-001: a hold whose mutation batches hold only its own records (no
 * sibling change to evaluate) still re-baselines its participant. After the
 * hold ends, a paint-only change measures the box the hold made and warns
 * nothing; a genuine uncaptured change after that warns exactly once.
 */
export async function HeldOnlyBatchThenPaint(): Promise<string> {
    const untall = tallRule()
    const logs = captureLogs()
    const mc = createManualClock()
    const host = document.createElement('div')
    document.body.append(host)
    const group = createLayoutGroup({ clock: mc.clock })
    try {
        const list = document.createElement('ul')
        const a = document.createElement('li')
        a.dataset.id = 'a'
        a.style.height = '40px'
        list.append(a)
        host.append(list)
        group.add(a)
        await group.update(() => undefined)
        await settle(mc)
        expectLogs(logs.logged, [], 'first flush')
        const handle = group.take(a)
        if (handle.state !== 'held')
            throw new Error(`take(): state ${handle.state}`)
        // the gesture resizes the held element: its batch is held-only
        a.style.width = '50%'
        await settle(mc, 1)
        expectLogs(logs.logged, [], 'held resize')
        void handle.release()
        await settle(mc, 90)
        expectLogs(logs.logged, [], 'release and landing')
        // paint only: a is measured; the box the hold made is its baseline
        a.style.color = 'rgb(200, 0, 0)'
        await settle(mc)
        expectLogs(logs.logged, [], 'paint-only change after the hold')
        // positive control: a genuine uncaptured change warns, once
        a.classList.add(TALL)
        await settle(mc)
        expectLogs(logs.logged, [uncaptured('li')], 'genuine miss (control)')
        a.classList.remove(TALL)
        await settle(mc)
        expectLogs(logs.logged, [], 'second miss (deduplicated)')
        return 'held-only batches: no warning after the hold; the genuine miss warned once'
    } finally {
        group.dispose()
        host.remove()
        logs.restore()
        untall()
    }
}

/**
 * L7: paint-only frames a presence, follower or timeline writes on an inner
 * layer (filter, box-shadow, color, backdrop-filter) move no layout box.
 */
export async function L7PaintOnlyFrames(): Promise<string> {
    function Row(): ReactNode {
        const ref = useLayout<HTMLLIElement>()
        return h(
            'li',
            { ref, style: { height: 40 } },
            h('span', { 'data-layer': '', style: { display: 'block' } }, 'row')
        )
    }
    return row(
        (clock) =>
            h(
                LayoutGroup,
                { clock },
                h('ul', null, h(Row), h(Item, { id: 'b' }))
            ),
        async (host, mc, logged) => {
            const item = q(host, 'li')
            const layer = q(item, '[data-layer]')
            const box = item.getBoundingClientRect()
            for (const blur of [6, 4, 2]) {
                layer.style.filter = `blur(${blur}px)`
                layer.style.boxShadow = `0 ${blur}px 9px #0004`
                layer.style.color = `rgb(${blur * 20}, 0, 0)`
                item.style.backdropFilter = `blur(${blur}px)`
                await settle(mc, 1)
            }
            const after = item.getBoundingClientRect()
            if (after.top !== box.top || after.height !== box.height)
                throw new Error('a paint-only frame moved the participant')
            expectLogs(logged, [], 'paint-only frames')
            // positive control: a box-changing declaration from no commit
            item.style.paddingTop = '12px'
            await settle(mc)
            // the row grew and the row below it moved: one line each
            expectLogs(
                logged,
                [uncaptured('li'), uncaptured('li')],
                'padding change (control)'
            )
            return 'filter/box-shadow/color/backdrop-filter frames: no warning; control warned once per moved participant'
        }
    )
}

/**
 * L8: an AnimatePresence that commits the scope before its first participant
 * registers (inside the participant, or before it in tree order): the mount's
 * capture still precedes its first flush, so no capture-less flush is
 * diagnosed and nothing warns.
 */
export async function L8PresenceBeforeFirstParticipant(): Promise<string> {
    const exit = ani.ani({
        to: { opacity: 0 },
        duration: 0.2,
        timing: ani.timing.linear(),
    })
    function Presence({ id }: { id: string }): ReactNode {
        const presence = usePresence({ present: { opacity: 1 }, exit })
        return h('span', { ref: presence.ref, 'data-row': id })
    }
    function Pill(): ReactNode {
        const ref = useLayout<HTMLDivElement>()
        return h(
            'div',
            { ref, style: { height: 40 } },
            h(
                AnimatePresence,
                { initial: false },
                h(Presence, { key: 'a', id: 'a' })
            )
        )
    }
    const codes: string[] = []
    const stop = layoutRuntime.onDiagnostic((event) => codes.push(event.code))
    try {
        const shapes: Record<string, (clock: ani.Clock) => ReactNode> = {
            inside: (clock) => h(LayoutGroup, { clock }, h(Pill)),
            before: (clock) =>
                h(
                    LayoutGroup,
                    { clock },
                    h(
                        AnimatePresence,
                        { initial: false },
                        h(Presence, { key: 'b', id: 'b' })
                    ),
                    h('ul', null, h(Item, { id: 'c' }))
                ),
        }
        for (const [name, shape] of Object.entries(shapes)) {
            await row(shape, async () => '')
            const lost = codes
                .splice(0)
                .filter((code) => code === 'capture-less-flush')
            if (lost.length > 0)
                throw new Error(
                    `${name}: ${lost.length} capture-less-flush diagnostic(s) on mount`
                )
        }
        // positive control: a flush with no capture is diagnosed and warned
        const logs = captureLogs()
        const element = document.createElement('div')
        document.body.append(element)
        const group = createLayoutGroup({ clock: createManualClock().clock })
        try {
            group.add(element)
            void group.flush()
            await microtasks()
            expectLogs(logs.logged, [STALE], 'flush with no capture (control)')
        } finally {
            group.dispose()
            element.remove()
            logs.restore()
        }
        if (!codes.includes('capture-less-flush'))
            throw new Error(
                'control: a flush with no capture was not diagnosed'
            )
        return 'inside/before: no capture-less flush, no warning; control diagnosed'
    } finally {
        stop()
    }
}

/**
 * S3: a custom property written per frame on an inner layer and consumed only
 * by a paint-only declaration (`transform: scaleX(var())`, as the Island
 * progress bar and Swipe's --right-reveal do) moves no layout box.
 */
export async function S3CustomPropertyFeedingPaint(): Promise<string> {
    function Progress(): ReactNode {
        const ref = useLayout<HTMLLIElement>()
        return h(
            'li',
            { ref, style: { height: 40 } },
            h('span', {
                'data-bar': '',
                style: {
                    display: 'block',
                    height: 4,
                    transformOrigin: '0 0',
                    transform: 'scaleX(var(--progress, 0))',
                },
            })
        )
    }
    return row(
        (clock) =>
            h(
                LayoutGroup,
                { clock },
                h('ul', null, h(Progress), h(Item, { id: 'b' }))
            ),
        async (host, mc, logged) => {
            const item = q(host, 'li')
            const bar = q(item, '[data-bar]')
            const box = item.getBoundingClientRect()
            const barBox = bar.getBoundingClientRect()
            for (const progress of [0.25, 0.5, 0.75]) {
                bar.style.setProperty('--progress', String(progress))
                await settle(mc, 1)
            }
            const after = item.getBoundingClientRect()
            const barAfter = bar.getBoundingClientRect()
            if (after.top !== box.top || after.height !== box.height)
                throw new Error('the custom property moved the participant')
            if (!(barAfter.width > barBox.width))
                throw new Error(
                    `the bar did not paint: ${barBox.width} → ${barAfter.width}`
                )
            expectLogs(logged, [], '--progress frames')
            // positive control: a custom property that feeds a box does warn
            item.style.setProperty('--progress', '1')
            item.style.height = 'calc(40px + var(--progress) * 20px)'
            await settle(mc)
            expectLogs(
                logged,
                [uncaptured('li'), uncaptured('li')],
                'height change (control)'
            )
            return '--progress frames: no warning; control warned once per moved participant'
        }
    )
}

/**
 * An Ani follower writing the width of a participant's sibling moves the
 * participant: an Ani-owned write, so no warning (the check re-baselines).
 */
export async function FollowerSiblingWidth(): Promise<string> {
    let grow: ((width: number) => void) | null = null
    function Bar(): ReactNode {
        const motion = useFollow({ width: 40 })
        grow = (width) => void motion.follower.set({ width })
        return h('div', {
            ref: motion.ref,
            'data-bar': '',
            style: { ...motion.style, flex: 'none', height: 20 },
        })
    }
    function Chip(): ReactNode {
        const ref = useLayout<HTMLDivElement>()
        return h('div', {
            ref,
            'data-chip': '',
            style: { flex: 'none', width: 60, height: 20 },
        })
    }
    return row(
        (clock) =>
            h(
                LayoutGroup,
                { clock },
                h('div', { style: { display: 'flex' } }, h(Bar), h(Chip))
            ),
        async (host, mc, logged) => {
            const chip = q(host, '[data-chip]')
            const before = chip.offsetLeft
            grow!(140)
            // the follower runs on the default clock: real frames
            for (let i = 0; i < 90 && chip.offsetLeft < before + 99; i++) {
                await new Promise((resolve) => requestAnimationFrame(resolve))
                await settle(mc, 1)
            }
            if (chip.offsetLeft < before + 99)
                throw new Error(
                    `the follower did not move the chip: ${before} → ${chip.offsetLeft}`
                )
            const moved = chip.offsetLeft
            expectLogs(logged, [], 'follower width frames')
            // positive control: an authored width on the same sibling warns
            q(host, '[data-bar]').style.width = '10px'
            await settle(mc)
            expectLogs(logged, [uncaptured('div')], 'authored width (control)')
            return `chip ${before} → ${moved} px by follower frames: no warning; control warned once`
        }
    )
}

/**
 * An Ani presence animating `opacity` and a `filter` (through its resolver)
 * inside a participant writes paint only: no warning.
 */
export async function PresenceFilterOpacity(): Promise<string> {
    const clock = createManualClock()
    const enter = ani.ani({
        to: { opacity: 1, blur: 0 },
        duration: 0.2,
        timing: ani.timing.linear(),
    })
    const exit = ani.ani({
        to: { opacity: 0, blur: 8 },
        duration: 0.2,
        timing: ani.timing.linear(),
    })
    function Fade(): ReactNode {
        const presence = usePresence(
            {
                present: { opacity: 1, blur: 0 },
                initial: { opacity: 0, blur: 8 },
                enter,
                exit,
            },
            {
                clock: clock.clock,
                resolver: {
                    blur: (value) => ({
                        key: 'filter',
                        value: `blur(${value}px)`,
                    }),
                },
            }
        )
        return h(
            'span',
            { ref: presence.ref, style: presence.style, 'data-fade': '' },
            'fade'
        )
    }
    function Row(): ReactNode {
        const ref = useLayout<HTMLLIElement>()
        return h(
            'li',
            { ref, style: { height: 40 } },
            h(AnimatePresence, { initial: true }, h(Fade, { key: 'f' }))
        )
    }
    return row(
        (layoutClock) =>
            h(
                LayoutGroup,
                { clock: layoutClock },
                h('ul', null, h(Row), h(Item, { id: 'b' }))
            ),
        async (host, mc, logged) => {
            const fade = q(host, '[data-fade]')
            const filters = new Set<string>()
            for (let i = 0; i < 20; i++) {
                clock.frame(16)
                await settle(mc, 1)
                filters.add(fade.style.filter)
            }
            if (filters.size < 3)
                throw new Error(
                    `the presence did not animate its filter: ${[...filters].join(' | ')}`
                )
            expectLogs(logged, [], 'presence frames')
            // positive control: a box change inside the participant warns
            q(host, 'li').style.height = '60px'
            await settle(mc)
            expectLogs(
                logged,
                [uncaptured('li'), uncaptured('li')],
                'height change (control)'
            )
            return `${filters.size} filter frames: no warning; control warned once per moved participant`
        }
    )
}

/**
 * A text that ticks inside a fixed-size participant changes no box: the
 * check measures (characterData) and finds nothing.
 */
export async function TickingTextInFixedBox(): Promise<string> {
    let tick: ((n: number) => void) | null = null
    function Ticker(): ReactNode {
        const [n, setN] = useState(0)
        tick = (next) => flushSync(() => setN(next))
        return h('span', null, `0:${String(n).padStart(2, '0')}`)
    }
    function Clock(): ReactNode {
        const ref = useLayout<HTMLLIElement>()
        return h(
            'li',
            { ref, style: { width: 120, height: 40, overflow: 'hidden' } },
            h(Ticker)
        )
    }
    return row(
        (clock) =>
            h(
                LayoutGroup,
                { clock },
                h('ul', null, h(Clock), h(Item, { id: 'b' }))
            ),
        async (host, mc, logged) => {
            for (let n = 1; n <= 12; n++) {
                tick!(n)
                await settle(mc, 1)
            }
            expectLogs(logged, [], 'ticking text')
            // positive control: an authored width change of the same box warns
            q(host, 'li').style.width = '240px'
            await settle(mc)
            expectLogs(logged, [uncaptured('li')], 'width change (control)')
            return '12 ticks: no warning; control warned once'
        }
    )
}

/**
 * The Messages context menu (4.D): the lifted bubble is a layout participant
 * and the menu items beside it change highlight (a data attribute and a
 * background) on every pointer or arrow step. Those are paint-only React
 * commits: the check measures and finds no box moved. The positive control is
 * an authored width change of the lifted participant from no commit.
 */
export async function MessagesHighlightIsPaintOnly(): Promise<string> {
    return row(
        (clock) => h(IosMessagesMenu, { clock }),
        async (host, mc, logged) => {
            const bubble = q(host, '[data-message-bubble="m3"]')
            bubble.focus()
            bubble.dispatchEvent(
                new KeyboardEvent('keydown', {
                    key: 'ContextMenu',
                    bubbles: true,
                    cancelable: true,
                })
            )
            await settle(mc, 40)
            expectLogs(logged, [], 'open')
            const sheet = q(host, '[data-messages-sheet]')
            const items = [
                ...sheet.querySelectorAll<HTMLElement>('[data-menu-item]'),
            ]
            let highlighted = 0
            for (const item of items) {
                item.focus()
                await settle(mc, 1)
                if (item.hasAttribute('data-highlighted')) highlighted++
            }
            if (highlighted !== items.length)
                throw new Error(`${highlighted} of ${items.length} highlighted`)
            expectLogs(logged, [], 'highlight sweep')
            // positive control: a box change of the lifted participant, no commit
            q(sheet, '[data-message-lifted]').style.width = '300px'
            await settle(mc)
            expectLogs(logged, [uncaptured('div')], 'width change (control)')
            return `${items.length}-step highlight sweep: no warning; control warned once`
        }
    )
}

/* ─────────────────────────── true positives ─────────────────────────── */

const TALL = 'fp-corpus-tall'
function tallRule(): () => void {
    const style = document.createElement('style')
    style.textContent = `.${TALL}{height:90px !important}`
    document.head.append(style)
    return () => style.remove()
}

/** A vanilla scope, its first flush done; `body` runs with the logs captured. */
async function vanilla(
    build: (host: HTMLElement) => HTMLElement[],
    body: (
        participants: HTMLElement[],
        mc: ManualClock,
        logged: string[]
    ) => Promise<string>
): Promise<string> {
    const logs = captureLogs()
    const mc = createManualClock()
    const host = document.createElement('div')
    document.body.append(host)
    const group = createLayoutGroup({ clock: mc.clock })
    try {
        const participants = build(host)
        for (const element of participants) group.add(element)
        await group.update(() => undefined)
        await settle(mc)
        expectLogs(logs.logged, [], 'first flush')
        return await body(participants, mc, logs.logged)
    } finally {
        group.dispose()
        host.remove()
        logs.restore()
    }
}

/** An uncaptured class change resizing a participant warns once (vanilla). */
export async function UncapturedClassVanilla(): Promise<string> {
    const untall = tallRule()
    try {
        return await vanilla(
            (host) => {
                const list = document.createElement('ul')
                const items = ['a', 'b'].map((id) => {
                    const li = document.createElement('li')
                    li.dataset.id = id
                    li.style.height = '40px'
                    list.append(li)
                    return li
                })
                host.append(list)
                return items
            },
            async ([a], mc, logged) => {
                a!.classList.add(TALL)
                await settle(mc)
                // a grew and b moved down: one line per moved participant
                expectLogs(
                    logged,
                    [uncaptured('li'), uncaptured('li')],
                    'class change'
                )
                a!.classList.remove(TALL)
                await settle(mc)
                expectLogs(logged, [], 'second change (deduplicated)')
                return 'class change: one warning per moved participant, once'
            }
        )
    } finally {
        untall()
    }
}

/** An uncaptured text change growing a participant warns once (vanilla). */
export async function UncapturedTextVanilla(): Promise<string> {
    return vanilla(
        (host) => {
            const box = document.createElement('div')
            box.style.display = 'inline-block'
            const text = document.createElement('span')
            text.textContent = 'a'
            box.append(text)
            host.append(box)
            return [box]
        },
        async ([box], mc, logged) => {
            const node = box!.firstElementChild!.firstChild as Text
            node.nodeValue = 'a much longer label'
            await settle(mc)
            expectLogs(logged, [uncaptured('div')], 'text change')
            node.nodeValue = 'a'
            await settle(mc)
            expectLogs(logged, [], 'second change (deduplicated)')
            return 'text change: warned once'
        }
    )
}

/** An uncaptured class change resizing a participant warns once (React). */
export async function UncapturedClassReact(): Promise<string> {
    const untall = tallRule()
    try {
        return await row(
            (clock) =>
                h(LayoutGroup, { clock }, h('ul', null, h(Item, { id: 'a' }))),
            async (host, mc, logged) => {
                q(host, '[data-id="a"]').classList.add(TALL)
                await settle(mc)
                expectLogs(logged, [uncaptured('li')], 'class change')
                q(host, '[data-id="a"]').classList.remove(TALL)
                await settle(mc)
                expectLogs(logged, [], 'second change (deduplicated)')
                return 'class change: warned once'
            }
        )
    } finally {
        untall()
    }
}

/**
 * A commit that renders only a text inside a participant (no participant, no
 * trigger) grows it: one warning naming useLayoutTrigger() (React).
 */
export async function UncapturedTextReact(): Promise<string> {
    let label: ((text: string) => void) | null = null
    function Label(): ReactNode {
        const [text, setText] = useState('a')
        label = (next) => flushSync(() => setText(next))
        return h('span', null, text)
    }
    function Chip(): ReactNode {
        const ref = useLayout<HTMLDivElement>()
        return h(
            'div',
            { ref, 'data-chip': '', style: { display: 'inline-block' } },
            h(Label)
        )
    }
    return row(
        (clock) => h(LayoutGroup, { clock }, h('div', null, h(Chip))),
        async (_host, mc, logged) => {
            label!('a much longer label')
            await settle(mc)
            expectLogs(logged, [uncaptured('div')], 'text commit')
            label!('a')
            await settle(mc)
            expectLogs(logged, [], 'second change (deduplicated)')
            return 'text commit: warned once'
        }
    )
}
