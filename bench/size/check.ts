// The size gate: real-consumer bundles of the five O4 entries, minified with
// the production condition, against budget.json (measured + 3 %, ratchet-only).
//
//   node bench/size/check.ts            gate: exit 1 when an entry exceeds its budget, or a budget
//                                       was raised over the merge base's without approval (baseline.ts)
//   node bench/size/check.ts --update   lower budgets (never raises; see budget.ts)
//
// ANI_SIZE_INJECT=<percent> appends an incompressible payload of that gzip
// size to every entry (the mutant of the gate).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { readBaseline, runGit } from './baseline.ts'
import {
    type Budget,
    ceilBudget,
    entryFor,
    evaluate,
    ratchetProblems,
} from './budget.ts'
import { measure, REPO_ROOT, SCENARIOS, type Size } from './measure.ts'

const BUDGET_FILE = join(REPO_ROOT, 'bench/size/budget.json')

/** A deterministic, nearly incompressible payload (base64 of PRNG bytes). */
export function payload(bytes: number): string {
    let seed = 0x9e3779b9
    const raw = Buffer.alloc(bytes)
    for (let i = 0; i < bytes; i++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
        raw[i] = seed >>> 24
    }
    return `\nglobalThis.__size_payload__ = "${raw.toString('base64')}"\n`
}

/**
 * Bisects the payload until the bundle is `percent` above `base` (within
 * 0.3 %). By default that is the gzip size; with `both`, it is the larger of
 * the gzip and brotli growths, so a payload meant to stay under a budget stays
 * under both (base64 of random bytes compresses less under brotli than under
 * gzip, relative to a small minified bundle).
 */
export async function injected(
    scenario: (typeof SCENARIOS)[number],
    base: Size,
    percent: number,
    measureBy: 'gzip' | 'both' = 'gzip'
): Promise<Size> {
    const growth = (size: Size): number =>
        measureBy === 'gzip'
            ? size.gzip / base.gzip - 1
            : Math.max(size.gzip / base.gzip, size.brotli / base.brotli) - 1
    const target = percent / 100
    const tolerance = 0.003
    let low = 0
    let high = Math.ceil((base.gzip * target * 4) / 3) * 2 + 64
    let best = await measure(scenario, { extra: payload(high) })
    for (let i = 0; i < 14; i++) {
        const middle = Math.floor((low + high) / 2)
        const size = await measure(scenario, { extra: payload(middle) })
        best = size
        if (Math.abs(growth(size) - target) <= tolerance) return size
        if (growth(size) < target) low = middle
        else high = middle
    }
    return best
}

export async function main(argv: string[]): Promise<number> {
    const update = argv.includes('--update')
    const inject = Number(process.env.ANI_SIZE_INJECT ?? 0)
    const budget = JSON.parse(readFileSync(BUDGET_FILE, 'utf8')) as Budget
    const sizes: Record<string, Size> = {}
    for (const scenario of SCENARIOS) {
        const base = await measure(scenario)
        sizes[scenario.name] =
            inject > 0 ? await injected(scenario, base, inject) : base
    }
    const verdicts = evaluate(sizes, budget)
    const rows = verdicts.map((v) => {
        const size = sizes[v.name]
        const delta = size
            ? (size.gzip / (budget[v.name]?.measured.gzip ?? size.gzip) - 1) *
              100
            : 0
        return `${v.ok ? 'ok  ' : 'FAIL'} ${v.name.padEnd(18)} gzip ${String(v.gzip).padStart(6)} / ${String(v.budgetGzip).padStart(6)}  brotli ${String(v.brotli).padStart(6)} / ${String(v.budgetBrotli).padStart(6)}  (${delta >= 0 ? '+' : ''}${delta.toFixed(1)} % vs measured)${v.reason ? `  ${v.reason}` : ''}`
    })
    process.stdout.write(`${rows.join('\n')}\n`)
    const baseline = readBaseline(process.env, runGit)
    process.stdout.write(`${baseline.notice}\n`)
    const problems = baseline.error
        ? [baseline.error]
        : ratchetProblems(
              budget,
              (path) => {
                  const full = join(REPO_ROOT, path)
                  return existsSync(full) ? readFileSync(full, 'utf8') : null
              },
              baseline.budget
          )
    for (const problem of problems)
        process.stdout.write(`FAIL ratchet ${problem}\n`)
    if (update) {
        const next: Budget = { ...budget }
        for (const scenario of SCENARIOS) {
            const size = sizes[scenario.name] as Size
            const old = budget[scenario.name]
            const fresh = entryFor(size)
            if (
                old &&
                (fresh.budget.gzip > old.budget.gzip ||
                    fresh.budget.brotli > old.budget.brotli)
            ) {
                process.stderr.write(
                    `${scenario.name}: a budget rises only with an owner-approved changeset line; not raised\n`
                )
                continue
            }
            next[scenario.name] = fresh
        }
        writeFileSync(BUDGET_FILE, `${JSON.stringify(next, null, 4)}\n`)
        void ceilBudget
    }
    return verdicts.every((v) => v.ok) && problems.length === 0 ? 0 : 1
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
    process.exit(await main(process.argv.slice(2)))
}
