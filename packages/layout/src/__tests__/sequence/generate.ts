/**
 * Generation (design note §3): the all-pairs matrix, seeded sequences, the
 * delta-debugging shrinker and the regression-row printer. Pure and
 * vitest-free; the jsdom entry files and the browser case share it.
 */

import { rng } from '../oracle'
import { unexplained } from './findings'
import {
    ALPHABET,
    cloneWorld,
    createWorld,
    normalize,
    step,
    targets,
    type World,
} from './model'
import {
    type ContextId,
    FRAME_OPS,
    type Op,
    type OpName,
    type Violation,
} from './types'

/** Frames between the two ops of a pair: same task, or mid-track (40 % of 0.3 s). */
export const OFFSETS: Readonly<Record<'now' | 'mid', number>> = {
    now: 0,
    mid: 7,
}

/** The default target per context: drive ops act on `drive`, commits on `commit`. */
const DEFAULTS: Readonly<Record<ContextId, { drive: string; commit: string }>> =
    {
        K1: { drive: 'b', commit: 'b' },
        K2: { drive: 'P', commit: 'r1' },
        K3: { drive: 'L0', commit: 'L0' },
        K4: { drive: 'b', commit: 'a' },
        K5: { drive: 'a', commit: 'a' },
        K6: { drive: 'a', commit: 'a' },
    }

const DRIVE: ReadonlySet<OpName> = new Set<OpName>([
    'take',
    'move',
    'release',
    'cancel',
])

/** An op for `name` in `world`, with its precondition prefix (empty when none is needed). */
function instantiate(
    ctx: ContextId,
    world: World,
    name: OpName,
    arg?: number
): Op[] {
    if (
        FRAME_OPS.has(name) ||
        ['capture', 'reduced', 'kill', 'hidden', 'scale'].includes(name)
    )
        return name === 'capture' ? [['capture'], ['flush']] : [[name]]
    const prefer = DRIVE.has(name) ? DEFAULTS[ctx].drive : DEFAULTS[ctx].commit
    let options = targets(world, name)
    const prefix: Op[] = []
    if (
        options.length === 0 &&
        (name === 'move' || name === 'release' || name === 'cancel')
    ) {
        const lead = targets(world, 'take')
        const t = lead.includes(prefer)
            ? prefer
            : lead.find((n) => world.ps.get(n)?.spec.parent === null)
        if (!t) return []
        prefix.push(['take', t], ['move', t], ['f60'])
        const probe = cloneWorld(world)
        for (const op of prefix) step(probe, op)
        options = targets(probe, name)
    }
    // R-D: c.bare meets the §7.5 check's hold bookkeeping. Under a live
    // hold, the held node first resizes in place (the gesture style of the
    // L5 corpus row); with no hold, a whole hold with that resize runs and
    // lands first (the held-only batch, then the hold's end).
    if (name === 'c.bare') {
        const held = [...world.ps.values()].find((p) => p.hold === 'held')
        const d = DEFAULTS[ctx].drive
        const gesture: Op[] = held
            ? [['c.resize', held.spec.name]]
            : targets(world, 'take').includes(d)
              ? [
                    ['take', d],
                    ['c.resize', d],
                    ['f60'],
                    ['release', d, 0],
                    ['f60'],
                ]
              : []
        const probe = cloneWorld(world)
        for (const op of gesture) step(probe, op)
        const bare = targets(probe, 'c.bare')
        if (bare.length === 0) return []
        const target = bare.includes(DEFAULTS[ctx].commit)
            ? DEFAULTS[ctx].commit
            : bare[0]!
        return [...gesture, ['c.bare', target]]
    }
    if (options.length === 0 && name === 'mount') {
        const lead = targets(world, 'unmount')
        if (lead[0]) prefix.push(['unmount', lead[0]])
        options = ['pill']
    }
    if (options.length === 0) return []
    let target = options.includes(prefer) ? prefer : options[0]!
    // a handoff or a drive op on a departed default goes to the current lead
    if (!options.includes(prefer) && DRIVE.has(name)) {
        const top = options.find((n) => world.ps.get(n)?.spec.parent === null)
        if (top) target = top
    }
    const op: Op =
        name === 'release' ? [name, target, arg ?? 2] : [name, target]
    return [...prefix, op]
}

/** Applies `ops` to a model world (repair semantics: disabled ops are skipped). */
function advance(world: World, ops: readonly Op[]): void {
    for (const op of ops) step(world, op)
}

export interface Case {
    readonly id: string
    readonly ctx: ContextId
    readonly ops: Op[]
}

/** The ordered pairs of `ctx`'s alphabet at each offset (§11.3 pair matrix). */
export function pairCases(
    ctx: ContextId,
    offsets: readonly ('now' | 'mid')[]
): Case[] {
    const out: Case[] = []
    const alphabet = ALPHABET[ctx]
    for (const a of alphabet)
        for (const b of alphabet)
            for (const offset of offsets) {
                const world = createWorld(ctx)
                const first = instantiate(ctx, world, a)
                if (first.length === 0) continue
                advance(world, first)
                const gap: Op[] = Array.from(
                    { length: OFFSETS[offset] },
                    () => ['f60'] as Op
                )
                advance(world, gap)
                const second = instantiate(ctx, world, b)
                if (second.length === 0) continue
                const raw: Op[] = [
                    ...first,
                    ...gap,
                    ...second,
                    ['f60'],
                    ['f60'],
                    ['f60'],
                ]
                out.push({
                    id: `${ctx}:${a}×${b}@${offset}`,
                    ctx,
                    ops: normalize(ctx, raw),
                })
            }
    return out
}

const CLASSES: readonly [number, readonly OpName[]][] = [
    [0.4, ['f60', 'f60', 'f60', 'f120', 'f120', 'jank']],
    [0.2, ['take', 'move', 'move', 'release', 'cancel']],
    [
        0.2,
        [
            'c.class',
            'c.resize',
            'c.move',
            'c.centred',
            'c.bare',
            'enter',
            'exit',
            'mount',
            'unmount',
            'handoff',
        ],
    ],
    [
        0.2,
        [
            'capture',
            'c.style',
            'reduced',
            'kill',
            'hidden',
            'key',
            'scale',
            'strict',
        ],
    ],
]

/** A seeded sequence of 8–30 ops for `ctx` (design note §3). */
export function seededCase(ctx: ContextId, seed: number): Case {
    const random = rng(seed)
    const length = 8 + Math.floor(random() * 23)
    const world = createWorld(ctx)
    const alphabet = new Set(ALPHABET[ctx])
    const raw: Op[] = []
    let guard = 0
    while (raw.length < length && guard++ < length * 20) {
        let r = random()
        let pool: readonly OpName[] = CLASSES[0]![1]
        for (const [weight, names] of CLASSES) {
            if (r < weight) {
                pool = names
                break
            }
            r -= weight
        }
        const name = pool[Math.floor(random() * pool.length)]!
        if (!alphabet.has(name)) continue
        const options = targets(world, name)
        if (options.length === 0) continue
        const target = options[Math.floor(random() * options.length)]!
        let op: Op
        if (name === 'capture') {
            raw.push(['capture'], ['flush'])
            continue
        }
        if (
            FRAME_OPS.has(name) ||
            ['reduced', 'kill', 'hidden', 'scale'].includes(name)
        )
            op = [name]
        else if (name === 'release')
            op = [name, target, Math.floor(random() * 3)]
        else op = [name, target]
        if (step(world, op)) raw.push(op)
    }
    raw.push(['f60'], ['f60'], ['f60'])
    return { id: `${ctx}:seed=${seed}`, ctx, ops: normalize(ctx, raw) }
}

/**
 * The generated tiers' hang detector (ms). Their work is sized by the seed
 * budget, not by a timeout: under coverage instrumentation and a shared host a
 * PR-budget tier runs past vitest's 60 s default without hanging (CP3 gate:
 * 60–86 s with --coverage, 15–25 s without). Like the default, it judges
 * nothing about speed.
 */
export const SEQUENCE_TIMEOUT_MS = 900_000

/** The PR/nightly seed budget (`ANI_SEQUENCE_SEEDS`, decision P-RUNS). */
export function seedBudget(env: Record<string, string | undefined>): {
    readonly seeds: number
    readonly only: number | null
} {
    const one = env.ANI_SEQUENCE_SEED
    if (one !== undefined && one !== '') return { seeds: 1, only: Number(one) }
    const n = Number(env.ANI_SEQUENCE_SEEDS ?? '')
    return {
        seeds: Number.isFinite(n) && n > 0 ? Math.floor(n) : 200,
        only: null,
    }
}

/**
 * Delta debugging (Zeller's ddmin) over the op list. A candidate is repaired
 * by `normalize` and counts as failing only when the same invariant fails on
 * the same participant. At most `cap` replays.
 */
export async function shrink(
    ctx: ContextId,
    ops: readonly Op[],
    target: Violation,
    run: (ops: Op[]) => Promise<readonly Violation[]>,
    cap = 300
): Promise<Op[]> {
    let replays = 0
    const same = async (candidate: Op[]): Promise<boolean> => {
        if (replays >= cap) return false
        replays += 1
        const normal = normalize(ctx, candidate)
        // a known finding is not the failure being shrunk
        const violations = unexplained(normal, await run(normal), new Map())
        return violations.some(
            (v) =>
                v.invariant === target.invariant && v.subject === target.subject
        )
    }
    let current = [...ops]
    let n = 2
    while (current.length >= 2 && replays < cap) {
        const size = Math.ceil(current.length / n)
        let reduced = false
        for (let i = 0; i < n && !reduced; i++) {
            const complement = [
                ...current.slice(0, i * size),
                ...current.slice((i + 1) * size),
            ]
            if (complement.length === 0) continue
            if (await same(complement)) {
                current = complement
                n = Math.max(n - 1, 2)
                reduced = true
            }
        }
        if (!reduced) {
            if (n >= current.length) break
            n = Math.min(n * 2, current.length)
        }
    }
    // parameter pass: slow releases, plain frames
    for (let i = 0; i < current.length && replays < cap; i++) {
        const op = current[i]!
        let simpler: Op | null = null
        if (op[0] === 'release' && (op[2] ?? 0) > 0)
            simpler = ['release', op[1], 0] as Op
        if (op[0] === 'f120' || op[0] === 'jank') simpler = ['f60']
        if (!simpler) continue
        const candidate = [
            ...current.slice(0, i),
            simpler,
            ...current.slice(i + 1),
        ]
        if (await same(candidate)) current = candidate
    }
    return normalize(ctx, current)
}

/** A paste-ready regression row and its replay command (design note §3). */
export function printRow(c: Case, ops: readonly Op[], v: Violation): string {
    const name = `SEQ-${c.id.replace(/[^A-Za-z0-9=×@:.-]/g, '')}: ${v.invariant} ${v.subject}`
    const seed = /seed=(\d+)/.exec(c.id)?.[1]
    const replay = seed
        ? `ANI_SEQUENCE_SEED=${seed} npx vitest run packages/layout/src/__tests__/sequence`
        : `npx vitest run packages/layout/src/__tests__/sequence -t '${c.id}'`
    return `it(${JSON.stringify(name)}, () => row(${JSON.stringify(c.ctx)}, ${JSON.stringify(ops)}))\n// ${v.detail}\n// replay: ${replay}`
}
