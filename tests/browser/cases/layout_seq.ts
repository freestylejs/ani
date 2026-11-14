// Model-based sequence testing, browser tier (ARCHITECTURE §11.3, P2 task
// 2.A): the same model, generator, executor and invariants as the jsdom tier
// (packages/layout/src/__tests__/sequence), on real layout and real rects, so
// this tier certifies the geometry invariants (I1, I2, I8). The pair matrix
// runs the geometric symbols of K1–K3 at the mid-track offset; the seeded
// sequences run the PR budget (seeds 1–200, every vanilla context). Each case
// stays under the harness's 10 s case limit by running one chunk.
import {
    type Platform,
    runSequence,
} from '../../../packages/layout/src/__tests__/sequence/exec'
import { unexplained } from '../../../packages/layout/src/__tests__/sequence/findings'
import {
    type Case,
    pairCases,
    seededCase,
} from '../../../packages/layout/src/__tests__/sequence/generate'
import { GEOMETRIC } from '../../../packages/layout/src/__tests__/sequence/model'

export const pageOptions = {}
export const knownFailures: Record<string, string> = {}

/** The PR seed budget (ANI_SEQUENCE_SEEDS on PR; the page has no environment). */
const SEEDS = 200

function browserPlatform(): Platform & { dispose(): void } {
    const messages: string[] = []
    const warn = console.warn
    const error = console.error
    console.warn = (...args: unknown[]) => {
        messages.push(args.map(String).join(' '))
    }
    console.error = (...args: unknown[]) => {
        messages.push(args.map(String).join(' '))
    }
    document.body.style.margin = '0'
    const host = document.createElement('div')
    host.style.cssText = 'position: absolute; left: 0; top: 0'
    document.body.append(host)
    return {
        kind: 'browser',
        host,
        place: () => undefined,
        painted(element, root) {
            const r = element.getBoundingClientRect()
            const o = root.getBoundingClientRect()
            return {
                x: r.left - o.left,
                y: r.top - o.top,
                w: r.width,
                h: r.height,
            }
        },
        alpha(element, root) {
            let a = 1
            for (
                let node: HTMLElement | null = element;
                node && node !== root;
                node = node.parentElement
            )
                a *= Number(getComputedStyle(node).opacity)
            return a
        },
        messages: () => messages.splice(0),
        async settle() {
            for (let i = 0; i < 12; i++) await Promise.resolve()
        },
        dispose() {
            console.warn = warn
            console.error = error
            host.remove()
        },
    }
}

async function runChunk(cases: readonly Case[]): Promise<string> {
    const failures: string[] = []
    const known = new Map<string, number>()
    for (const c of cases) {
        const platform = browserPlatform()
        try {
            const result = await runSequence(c.ctx as 'K1', c.ops, platform)
            const real = unexplained(c.ops, result.violations, known)
            if (real.length > 0) {
                const v = real[0]!
                failures.push(
                    `${c.id}: ${v.invariant} ${v.subject} @${v.at}: ${v.detail}\n  ops ${JSON.stringify(c.ops)}`
                )
            }
        } finally {
            platform.dispose()
        }
        if (failures.length >= 3) break
    }
    if (failures.length > 0) throw new Error(failures.join('\n'))
    return `${cases.length} sequences, I1–I8 hold${known.size ? `; known findings ${JSON.stringify([...known])}` : ''}`
}

/** The geometric pairs of `ctx` at the mid-track offset, in `of` chunks. */
function pairs(
    ctx: 'K1' | 'K2' | 'K3',
    part: number,
    of: number
): Promise<string> {
    const cases = pairCases(ctx, ['mid']).filter((c) => {
        const [a, b] = c.id.slice(3).split('@')[0]!.split('×')
        return GEOMETRIC.has(a as never) && GEOMETRIC.has(b as never)
    })
    return runChunk(cases.filter((_, i) => i % of === part))
}

/** Seeds `from..to` of the PR budget, each in its own context (`s mod 4`). */
function seeds(from: number, to: number): Promise<string> {
    // the jsdom tier's mapping (suite.ts): seed s runs in context s mod 4
    const ctxs = ['K1', 'K2', 'K3', 'K4'] as const
    const cases: Case[] = []
    for (let s = from; s <= Math.min(to, SEEDS); s++)
        cases.push(seededCase(ctxs[s % 4]!, s))
    return runChunk(cases)
}

export const SEQ_PAIRS_K1_A = () => pairs('K1', 0, 3)
export const SEQ_PAIRS_K1_B = () => pairs('K1', 1, 3)
export const SEQ_PAIRS_K1_C = () => pairs('K1', 2, 3)
export const SEQ_PAIRS_K2_A = () => pairs('K2', 0, 3)
export const SEQ_PAIRS_K2_B = () => pairs('K2', 1, 3)
export const SEQ_PAIRS_K2_C = () => pairs('K2', 2, 3)
export const SEQ_PAIRS_K3_A = () => pairs('K3', 0, 3)
export const SEQ_PAIRS_K3_B = () => pairs('K3', 1, 3)
export const SEQ_PAIRS_K3_C = () => pairs('K3', 2, 3)
export const SEQ_SEEDS_001 = () => seeds(1, 10)
export const SEQ_SEEDS_011 = () => seeds(11, 20)
export const SEQ_SEEDS_021 = () => seeds(21, 30)
export const SEQ_SEEDS_031 = () => seeds(31, 40)
export const SEQ_SEEDS_041 = () => seeds(41, 50)
export const SEQ_SEEDS_051 = () => seeds(51, 60)
export const SEQ_SEEDS_061 = () => seeds(61, 70)
export const SEQ_SEEDS_071 = () => seeds(71, 80)
export const SEQ_SEEDS_081 = () => seeds(81, 90)
export const SEQ_SEEDS_091 = () => seeds(91, 100)
export const SEQ_SEEDS_101 = () => seeds(101, 110)
export const SEQ_SEEDS_111 = () => seeds(111, 120)
export const SEQ_SEEDS_121 = () => seeds(121, 130)
export const SEQ_SEEDS_131 = () => seeds(131, 140)
export const SEQ_SEEDS_141 = () => seeds(141, 150)
export const SEQ_SEEDS_151 = () => seeds(151, 160)
export const SEQ_SEEDS_161 = () => seeds(161, 170)
export const SEQ_SEEDS_171 = () => seeds(171, 180)
export const SEQ_SEEDS_181 = () => seeds(181, 190)
export const SEQ_SEEDS_191 = () => seeds(191, 200)
