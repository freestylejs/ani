// Model-based sequence testing, context K6 (ARCHITECTURE §11.3, P2 task 2.A):
// a React 18.3 tree hydrated from its server markup (built against React 18.3
// through VARIANTS in run.ts; vitest cannot load React 18, whose react-dom
// resolves React 19). The server-serialized style attributes meet the engine's
// owned writes (L4) under the generated ops. Invariants I4–I8 on real layout.
import { ani } from '@freestylejs/ani-core/next'
import { createManualClock } from '@freestylejs/ani-core/testing'
import {
    type LayoutDiagnostic,
    type LayoutDriveHandle,
    layoutRuntime,
} from '@freestylejs/ani-layout/next'
import {
    LayoutGroup,
    useLayout,
    useLayoutDrive,
    useLayoutTrigger,
} from '@freestylejs/ani-react/next/layout'
import {
    type CSSProperties,
    createElement as h,
    type ReactNode,
    useState,
} from 'react'
import { flushSync } from 'react-dom'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { unexplained } from '../../../packages/layout/src/__tests__/sequence/findings'
import {
    type Case,
    pairCases,
    seededCase,
} from '../../../packages/layout/src/__tests__/sequence/generate'
import {
    createWorld,
    step,
} from '../../../packages/layout/src/__tests__/sequence/model'
import {
    FRAME_MS,
    FRAME_OPS,
    type Op,
    RELEASE_V,
    type Violation,
} from '../../../packages/layout/src/__tests__/sequence/types'

export const pageOptions = {}
export const knownFailures: Record<string, string> = {}

interface Item {
    readonly name: string
    w: number
    tall: boolean
}

const settle = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve()
}

function styleOf(it: Item, y: number): CSSProperties {
    return {
        position: 'absolute',
        boxSizing: 'border-box',
        transformOrigin: '50% 50%',
        left: 0,
        top: y,
        width: it.w,
        height: it.tall ? 70 : 40,
    }
}

async function runK6(ops: readonly Op[]): Promise<Violation[]> {
    const violations: Violation[] = []
    let at = -1
    const fail = (invariant: string, subject: string, detail: string) =>
        violations.push({ invariant, subject, at, detail })
    const messages: string[] = []
    const warn = console.warn
    const error = console.error
    console.warn = (...args: unknown[]) =>
        void messages.push(args.map(String).join(' '))
    console.error = (...args: unknown[]) =>
        void messages.push(args.map(String).join(' '))
    const diagnostics: LayoutDiagnostic[] = []
    const off = layoutRuntime.onDiagnostic((e) => diagnostics.push(e))
    const mc = createManualClock()
    const world = createWorld('K6')
    let items: Item[] = [
        { name: 'a', w: 200, tall: false },
        { name: 'b', w: 200, tall: false },
    ]
    let set: ((next: Item[]) => void) | null = null
    let drive: ReturnType<typeof useLayoutDrive> | null = null
    const layout = (list: Item[]) => {
        let y = 0
        return list.map((it) => {
            const top = y
            y += (it.tall ? 70 : 40) + 10
            return top
        })
    }
    function Row({ it, y }: { it: Item; y: number }): ReactNode {
        const ref = useLayout<HTMLDivElement>({ radius: false })
        return h('div', { ref, 'data-seq': it.name, style: styleOf(it, y) })
    }
    function Scene(): ReactNode {
        const [list, setList] = useState(items)
        set = setList
        useLayoutTrigger()
        drive = useLayoutDrive()
        const ys = layout(list)
        return h(
            'div',
            { style: { position: 'relative', width: 800, height: 600 } },
            list.map((it, i) => h(Row, { key: it.name, it, y: ys[i]! }))
        )
    }
    const app = h(
        LayoutGroup,
        {
            clock: mc.clock,
            transition: ani.curve({ duration: 0.25, ease: 'out' }),
        },
        h(Scene)
    )
    const container = document.createElement('div')
    container.innerHTML = renderToString(app)
    // the server render's own notice (useLayoutEffect on the server) is the
    // test's SSR step, not the hydrated tree's: the logs start at hydration
    messages.length = 0
    document.body.append(container)
    const el = (name: string) =>
        container.querySelector<HTMLElement>(`[data-seq="${name}"]`)!
    const drain = (context: string) => {
        for (const m of messages.splice(0))
            fail('I7', '-', `${context}: warning ${m.slice(0, 200)}`)
        for (const e of diagnostics.splice(0)) {
            if (e.code === 'runtime-disabled' && world.mode === 'snap') continue
            if (e.code === 'capture-less-flush' || e.code === 'capture-aged')
                fail('I4', '-', `${context}: ${e.code}`)
            fail(
                'I7',
                e.element?.getAttribute('data-seq') ?? '-',
                `${context}: diagnostic ${e.code}`
            )
        }
    }
    const drives = new Map<
        string,
        {
            handle: LayoutDriveHandle
            origin: { x: number; y: number }
            offset: { x: number; y: number }
            held: boolean
        }
    >()
    let quietAt = 0
    const root = flushSync(() => hydrateRoot(container, app))
    try {
        await settle()
        drain('hydrate')
        for (let i = 0; i < ops.length; i++) {
            at = i
            const op = ops[i]!
            const [name, target, arg] = op
            if (!step(world, op)) break
            const commit = async (next: Item[]) => {
                items = next
                flushSync(() => set!(next))
                await settle()
                quietAt = mc.now + 400
            }
            if (name === 'c.class')
                await commit(
                    items.map((it) =>
                        it.name === target ? { ...it, tall: !it.tall } : it
                    )
                )
            else if (name === 'c.resize')
                await commit(
                    items.map((it) =>
                        it.name === target
                            ? { ...it, w: it.w === 200 ? 150 : 200 }
                            : it
                    )
                )
            else if (name === 'take') {
                const r = el(target!).getBoundingClientRect()
                drives.set(target!, {
                    handle: drive!.take(el(target!)),
                    origin: {
                        x: r.left + r.width / 2,
                        y: r.top + r.height / 2,
                    },
                    offset: { x: 0, y: 0 },
                    held: world.mode === 'animate',
                })
            } else if (name === 'move') {
                const d = drives.get(target!)!
                const k = world.ps.get(target!)!.moves
                d.offset = { x: 7 * k, y: 4 * k * (k % 2 === 0 ? 1 : -1) }
                d.handle.move(d.offset)
            } else if (name === 'release') {
                const d = drives.get(target!)!
                d.handle.release(RELEASE_V[arg ?? 0]!)
                d.held = false
            } else if (name === 'kill') {
                layoutRuntime.setMode(world.mode)
                if (world.mode === 'snap')
                    for (const d of drives.values()) d.held = false
            } else if (FRAME_OPS.has(name)) {
                mc.frame(FRAME_MS[name as 'f60'])
                await settle()
                // I8 and I6
                for (const [n, d] of drives) {
                    if (!d.held) {
                        if (d.handle.state === 'held')
                            fail('I6', n, 'held after its terminal op')
                        continue
                    }
                    if (d.handle.state !== 'held')
                        fail('I6', n, `handle ${d.handle.state}, model held`)
                    const r = el(n).getBoundingClientRect()
                    const e = Math.max(
                        Math.abs(
                            r.left + r.width / 2 - d.origin.x - d.offset.x
                        ),
                        Math.abs(r.top + r.height / 2 - d.origin.y - d.offset.y)
                    )
                    if (!(e <= 1))
                        fail('I8', n, `held origin off by ${e.toFixed(3)} px`)
                    const it = items.find((x) => x.name === n)!
                    if (mc.now > quietAt && !(Math.abs(r.width - it.w) <= 0.5))
                        fail('I8', n, `held width ${r.width} ≠ ${it.w}`)
                }
            }
            await settle()
            drain(`op ${i} ${JSON.stringify(op)}`)
        }
        at = ops.length
        for (const d of drives.values())
            if (d.handle.state === 'held') d.handle.cancel()
        for (let k = 0; k < 240 && mc.pending > 0; k++) {
            mc.frame(FRAME_MS.f60)
            await settle()
        }
        drain('settle')
        // I5: each element's declarations are its props' alone
        const ys = layout(items)
        const probe = document.createElement('div')
        items.forEach((it, i) => {
            const s = styleOf(it, ys[i]!)
            probe.removeAttribute('style')
            for (const [k, v] of Object.entries(s))
                (probe.style as unknown as Record<string, string>)[k] =
                    typeof v === 'number' ? `${v}px` : String(v)
            const want = [...Array(probe.style.length)]
                .map(
                    (_, j) =>
                        `${probe.style.item(j)}:${probe.style.getPropertyValue(probe.style.item(j))}`
                )
                .sort()
                .join(';')
            const e = el(it.name)
            const got = [...Array(e.style.length)]
                .map(
                    (_, j) =>
                        `${e.style.item(j)}:${e.style.getPropertyValue(e.style.item(j))}`
                )
                .sort()
                .join(';')
            if (got !== want)
                fail('I5', it.name, `idle "${got}" ≠ props "${want}"`)
        })
    } finally {
        root.unmount()
        container.remove()
        off()
        layoutRuntime.setMode('animate')
        console.warn = warn
        console.error = error
    }
    return violations
}

async function runChunk(cases: readonly Case[]): Promise<string> {
    const failures: string[] = []
    const known = new Map<string, number>()
    for (const c of cases) {
        const real = unexplained(c.ops, await runK6(c.ops), known)
        if (real.length > 0) {
            const v = real[0]!
            failures.push(
                `${c.id}: ${v.invariant} ${v.subject} @${v.at}: ${v.detail}\n  ops ${JSON.stringify(c.ops)}`
            )
            if (failures.length >= 3) break
        }
    }
    if (failures.length > 0) throw new Error(failures.join('\n'))
    return `${cases.length} hydrated React 18.3 sequences, I4–I8 hold${known.size ? `; known findings ${JSON.stringify([...known])}` : ''}`
}

const PAIRS = () => pairCases('K6', ['now', 'mid'])
export const SEQ_K6_PAIRS_A = () =>
    runChunk(PAIRS().filter((_, i) => i % 2 === 0))
export const SEQ_K6_PAIRS_B = () =>
    runChunk(PAIRS().filter((_, i) => i % 2 === 1))
export const SEQ_K6_SEEDS = () =>
    runChunk(Array.from({ length: 40 }, (_, i) => seededCase('K6', i + 1)))
