// Test-only harness of the adapter ordering matrix (P2 2.B, logic W3): the
// component set, a recording wrapper around the real layout group, and the
// invariants every ordering must keep. It adds nothing to the public surface.

import * as a from '@freestylejs/ani-core'
import type { LayoutGroupOptions, LayoutOptions } from '@freestylejs/ani-layout'
import { layoutRuntime } from '@freestylejs/ani-layout'
import { type ReactElement, type ReactNode, StrictMode, Suspense } from 'react'
import { createPortal } from 'react-dom'
import {
    createManualClock,
    type ManualClock,
} from '../../../../core/src/testing/index'
import { act, mount } from '../../__tests__/helpers'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '..'

export { tallies } from './ordering_tally'

import { type Tally, tallies } from './ordering_tally'

/** Every console output and engine diagnostic of one case. */
export interface Noise {
    readonly console: string[]
    readonly diagnostics: string[]
    stop(): void
}

export function listen(
    spies: ReadonlyArray<{ mock: { calls: unknown[][] } }>
): Noise {
    const diagnostics: string[] = []
    const off = layoutRuntime.onDiagnostic((event) => {
        diagnostics.push(event.code)
    })
    return {
        get console() {
            return spies.flatMap((spy) =>
                spy.mock.calls.map((c) => String(c[0]))
            )
        },
        diagnostics,
        stop: off,
    }
}

/* ───────────────────────── the component set ───────────────────────── */

/** The six sibling units of logic W3. */
export const UNITS = ['P', 'X', 'Y', 'Q', 'Z', 'N'] as const
export type Unit = (typeof UNITS)[number]

export const motion = {
    present: { opacity: 1 },
    exit: a.ani({
        to: { opacity: 0 },
        duration: 0.2,
        timing: a.timing.linear(),
    }),
}

export const AUTHORED = 'color: red;'

export interface Env {
    readonly mc: ManualClock
    readonly clock: a.Clock
    /** A second container (same document) the portal unit renders into. */
    readonly host: HTMLElement
    /** While set, the Suspense unit suspends on it. */
    gate: Promise<void> | null
}

export function PresenceRow({ id, env }: { id: string; env: Env }): ReactNode {
    const presence = usePresence(motion, { clock: env.clock })
    return <span ref={presence.ref} data-unit={id} style={presence.style} />
}

export function Participant({
    id,
    ...options
}: { id: string } & LayoutOptions): ReactNode {
    const ref = useLayout<HTMLDivElement>(options)
    return <div ref={ref} data-unit={id} style={{ color: 'red' }} />
}

/** A presence child that is also a layout participant (the toast shape). */
export function PresenceParticipant({
    id,
    env,
}: {
    id: string
    env: Env
}): ReactNode {
    const presence = usePresence(motion, { clock: env.clock })
    const ref = useLayout<HTMLSpanElement>({ ref: presence.ref })
    return <span ref={ref} data-unit={id} style={presence.style} />
}

function SuspendingParticipant({ env }: { env: Env }): ReactNode {
    if (env.gate) throw env.gate
    return <Participant id="Z" />
}

/** The outer presence child; it holds the nested AnimatePresence (P2). */
export function NestedPresence({ env }: { env: Env }): ReactNode {
    const presence = usePresence(motion, { clock: env.clock })
    return (
        <span ref={presence.ref} data-unit="N" style={presence.style}>
            <AnimatePresence initial={false}>
                <PresenceRow key="inner" id="N.inner" env={env} />
            </AnimatePresence>
        </span>
    )
}

function unit(name: Unit, env: Env): ReactNode {
    switch (name) {
        case 'P':
            return (
                <AnimatePresence key="P" initial={false}>
                    <PresenceRow key="p" id="P" env={env} />
                </AnimatePresence>
            )
        case 'X':
            return <Participant key="X" id="X" />
        case 'Y':
            return <Participant key="Y" id="Y" />
        case 'Q':
            return createPortal(<Participant id="Q" />, env.host, 'Q')
        case 'Z':
            return (
                <Suspense key="Z" fallback={<i data-unit="Z.fallback" />}>
                    <SuspendingParticipant env={env} />
                </Suspense>
            )
        case 'N':
            return (
                <AnimatePresence key="N" initial={false}>
                    <NestedPresence key="n" env={env} />
                </AnimatePresence>
            )
    }
}

export function tree(
    order: readonly Unit[],
    env: Env,
    strict: boolean,
    group: LayoutGroupOptions = {}
): ReactElement {
    const inner = (
        <LayoutGroup clock={env.clock} {...group}>
            <div data-root="true">{order.map((name) => unit(name, env))}</div>
        </LayoutGroup>
    )
    return strict ? <StrictMode>{inner}</StrictMode> : <>{inner}</>
}

export function permutations<T>(items: readonly T[]): T[][] {
    if (items.length <= 1) return [[...items]]
    return items.flatMap((item, index) =>
        permutations([...items.slice(0, index), ...items.slice(index + 1)]).map(
            (rest) => [item, ...rest]
        )
    )
}

/** Every ordered triple `abc` of units that occur in this order (a before b before c) in `order`. */
export function orderedTriples<T extends string>(
    order: readonly T[]
): string[] {
    const found: string[] = []
    for (let i = 0; i < order.length; i++) {
        for (let j = i + 1; j < order.length; j++) {
            for (let k = j + 1; k < order.length; k++) {
                found.push(`${order[i]}>${order[j]}>${order[k]}`)
            }
        }
    }
    return found
}

/**
 * The PR tier of the ordering matrix: the identity and its reverse (together
 * they cover every ordered pair), then, greedily and deterministically (most
 * uncovered triples first, ties to the earliest permutation), orders until every
 * ordered triple of units occurs in some order. Layout effects run in tree
 * order, so what an ordering can break is the relative order of two or three
 * units; the full 720 run when `ANI_ORDERING_FULL=1`.
 */
export function coveringFamily<T extends string>(all: readonly T[][]): T[][] {
    const uncovered = new Set(all.flatMap((order) => orderedTriples(order)))
    const family: T[][] = []
    const take = (order: T[]): void => {
        family.push(order)
        for (const triple of orderedTriples(order)) uncovered.delete(triple)
    }
    take([...all[0]!])
    take([...all[0]!].reverse())
    while (uncovered.size > 0) {
        let best = all[0]!
        let bestGain = -1
        for (const order of all) {
            const gain = orderedTriples(order).filter((t) =>
                uncovered.has(t)
            ).length
            if (gain > bestGain) {
                best = order
                bestGain = gain
            }
        }
        take([...best])
    }
    return family
}

/* ───────────────────────── scenarios and invariants ───────────────────────── */

export const settle = async (turns = 3): Promise<void> => {
    for (let i = 0; i < turns; i++) await act(async () => undefined)
}

export type Scenario = 'initial' | 'reveal' | 'toggle'

export interface Observation {
    readonly tallies: readonly Tally[]
    /** `style` attribute of every participant after the unmount. */
    readonly styles: string[]
    readonly participants: number
}

/**
 * Mounts the set in `order`, settles, unmounts, settles. `reveal` mounts with
 * the Suspense unit suspended and resolves it later; `toggle` mounts an empty
 * group first and mounts the set in a later commit.
 */
export async function run(
    order: readonly Unit[],
    strict: boolean,
    scenario: Scenario
): Promise<Observation> {
    tallies.length = 0
    const mc = createManualClock()
    const host = document.createElement('div')
    document.body.append(host)
    const env: Env = { mc, clock: mc.clock, host, gate: null }
    let release: () => void = () => undefined
    if (scenario === 'reveal') {
        env.gate = new Promise<void>((resolve) => {
            release = resolve
        })
    }
    const view = await mount(
        scenario === 'toggle' ? tree([], env, strict) : tree(order, env, strict)
    )
    await settle()
    if (scenario === 'toggle') {
        await view.rerender(tree(order, env, strict))
        await settle()
    }
    if (scenario === 'reveal') {
        env.gate = null
        release()
        await settle()
    }
    const participants = [
        ...document.querySelectorAll<HTMLElement>(
            '[data-unit="X"],[data-unit="Y"],[data-unit="Q"],[data-unit="Z"]'
        ),
    ]
    const snapshot = tallies.map((t) => ({ ...t, calls: [...t.calls] }))
    await view.unmount()
    await settle()
    host.remove()
    return {
        tallies: snapshot,
        styles: participants.map((el) => el.getAttribute('style') ?? ''),
        participants: participants.length,
    }
}

/** The invariants of one case; returns the failures (empty when it holds). */
export function violations(
    observation: Observation,
    noise: Noise,
    expectedParticipants: number
): string[] {
    const failures: string[] = []
    if (observation.participants !== expectedParticipants) {
        failures.push(
            `participants mounted ${observation.participants}, expected ${expectedParticipants}`
        )
    }
    // a StrictMode ref replay keeps a participant's registration (§7.3): one
    // `add` per participant, however often React replays the ref
    const adds = observation.tallies.reduce((sum, t) => sum + t.adds, 0)
    if (adds !== expectedParticipants) {
        failures.push(`registrations ${adds}, expected ${expectedParticipants}`)
    }
    for (const tally of observation.tallies) {
        if (tally.afterDispose > 0) {
            failures.push(
                `${tally.afterDispose} call(s) into a disposed group: ${tally.calls.join(' ')}`
            )
        }
        if (tally.captureLess > 0) {
            failures.push(
                `I4: ${tally.captureLess} capture-less flush(es): ${tally.calls.join(' ')}`
            )
        }
        if (tally.captures !== tally.flushes) {
            failures.push(
                `captures ${tally.captures} != flushes ${tally.flushes}: ${tally.calls.join(' ')}`
            )
        }
    }
    for (const style of observation.styles) {
        if (style !== AUTHORED.replace(/;$/, ';')) {
            failures.push(`I5: style after unmount ${JSON.stringify(style)}`)
        }
    }
    if (noise.console.length > 0)
        failures.push(`I7: console ${noise.console.join(' | ')}`)
    if (noise.diagnostics.length > 0) {
        failures.push(`I7: diagnostics ${noise.diagnostics.join(',')}`)
    }
    return failures
}
