// False-positive corpus (P0 0.E): one real-browser row per trigger-check false
// positive fixed in the React adapter (strategy/findings.md L4, L5, L7, L8),
// and one for S3, still open. Each fixed row also runs a positive control (a
// real uncaptured change next to the benign one) so it cannot pass because the
// detector went quiet. Task 1.C replaces the React heuristic with the engine's
// measured check and is judged against these same rows.

import * as ani from '@freestylejs/ani-core'
import {
    createManualClock,
    type ManualClock,
} from '@freestylejs/ani-core/testing'
import { createLayoutGroup, layoutRuntime } from '@freestylejs/ani-layout'
import {
    AnimatePresence,
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    usePresence,
} from '@freestylejs/ani-react/layout'
import { createElement as h, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { macrotask, microtasks, mountRoot } from './layout_frames'

const DOCS = 'https://ani.freestylejs.dev/docs/errors#'
const UNCAPTURED = `[ANI_DEV_LAYOUT_UNCAPTURED] The DOM around layout participants changed in a commit that rendered none of them, so nothing was captured and the change did not animate. Render a participant, LayoutGroup or AnimatePresence in that commit (put the LayoutGroup inside the component that owns the state), or wrap the change in useLayoutGroup().update(fn). ${DOCS}ani_dev_layout_uncaptured`

const STALE = `[ANI_DEV_LAYOUT_STALE] no valid measurement of what was presented (capture-less or aged flush), so participants that moved appear at their new layout without motion. Call capture() (or update()) in the task that changes the DOM. ${DOCS}ani_dev_layout_stale`

/**
 * S3 is open: the row asserts today's exact warning, so it fails loudly when
 * task 1.C lands its fix (then delete the entry and expect no logs).
 */
const knownFailure = {
    S3: { owner: '1.C', finding: 'S3', warning: UNCAPTURED, count: 1 },
} as const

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
    want: readonly string[],
    label: string
): void {
    const got = logged.splice(0)
    if (got.length === want.length && got.every((line, i) => line === want[i]))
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
        expectLogs(logs.logged, [UNCAPTURED], 'authored change (control)')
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
            expectLogs(logged, [UNCAPTURED], 'sibling change (control)')
            handle.release()
            await settle(mc, 90)
            expectLogs(logged, [], 'release')
            return 'held style frames: no warning; control warned once'
        }
    )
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
            layer.style.paddingTop = '12px'
            await settle(mc)
            expectLogs(logged, [UNCAPTURED], 'padding change (control)')
            return 'filter/box-shadow/color/backdrop-filter frames: no warning; control warned once'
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
 * S3 (open, owner 1.C): a custom property written per frame on an inner layer
 * and consumed only by a paint-only declaration (`transform: scaleX(var())`,
 * as the Island progress bar and Swipe's --right-reveal do) is flagged.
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
            const { owner, finding, warning, count } = knownFailure.S3
            const got = logged.filter((line) => line === warning).length
            if (got === 0) {
                throw new Error(
                    `knownFailure ${finding} (owner ${owner}) no longer reproduces: "${warning}" was not logged. Fixed? Delete knownFailure.S3 and expect no logs.`
                )
            }
            expectLogs(
                logged,
                Array.from({ length: count }, () => warning),
                `knownFailure ${finding} (owner ${owner})`
            )
            return `KNOWN FAILURE asserted: ${finding}/${owner} ANI_DEV_LAYOUT_UNCAPTURED×${count}; the participant did not move`
        }
    )
}
