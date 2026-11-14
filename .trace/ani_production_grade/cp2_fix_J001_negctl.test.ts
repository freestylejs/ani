// @vitest-environment jsdom
// CP2-J-001 re-judgment controls (scripted, in-memory perturbations of the
// painted observations; the engine and the oracle are untouched). Run by copying
// this file into packages/layout/src/__tests__/sequence/ and
//   npx vitest run --testTimeout=600000 packages/layout/src/__tests__/sequence/zz_negctl.test.ts
// Output: cp2_fix_J001_negctl.log (NEGCTL_OUT=<that log>).
//
// 1. The tribunal's control: generated case `K2:take×c.class@mid`; while rider
//    r1 has a non-identity size scale (painted size ≠ its authored size), add
//    20 px to its observed x. Must fail I2/I8.
// 2. A landing-retarget corruption: K1 release with velocity, seven frames of
//    landing, a commit that moves b's A (c.move) and its flush; every observed
//    frame of b after the retargeting flush is shifted 2 px in x. Must fail I2.
// 3. Controls without perturbation: both cases pass.
import { writeFileSync } from 'node:fs'
import { expect, it, vi } from 'vitest'
import { runSequence } from './exec'
import { pairCases } from './generate'
import { createJsdomPlatform } from './jsdom'
import { normalize } from './model'
import type { Box, Op } from './types'

vi.mock('../../dev', async (original) =>
    (await import('./jsdom')).mockDev(original)
)

type Perturb = (el: HTMLElement, box: Box) => Box

async function run(
    ctx: 'K1' | 'K2',
    ops: readonly Op[],
    perturb: Perturb | null
): Promise<{ violations: string[]; delivered: number }> {
    const platform = createJsdomPlatform()
    let delivered = 0
    const painted = platform.painted.bind(platform)
    const wrapped = {
        ...platform,
        painted(el: HTMLElement, root: HTMLElement): Box {
            const box = painted(el, root)
            if (!perturb) return box
            const out = perturb(el, box)
            if (out !== box) delivered += 1
            return out
        },
    }
    const result = await runSequence(ctx, ops, wrapped, {})
    platform.dispose()
    return {
        violations: result.violations.map(
            (v) => `${v.invariant} ${v.subject} @${v.at} ${v.detail.slice(0, 220)}`
        ),
        delivered,
    }
}

it('CP2-J-001 negative controls', async () => {
    const lines: string[] = []
    // 1. the tribunal's control
    const generated = pairCases('K2', ['now', 'mid']).find(
        (c) => c.id === 'K2:take×c.class@mid'
    )
    if (!generated) throw new Error('K2:take×c.class@mid not generated')
    lines.push(`case ${generated.id}: ${JSON.stringify(generated.ops)}`)
    const clean1 = await run('K2', generated.ops, null)
    lines.push(`  unperturbed: ${clean1.violations.length} violation(s)`)
    const scaled: Perturb = (el, box) => {
        if (el.getAttribute('data-seq') !== 'r1') return box
        const w = Number.parseFloat(el.style.width)
        const h = Number.parseFloat(el.style.height)
        const nonIdentity =
            Math.abs(box.w - w) > 1e-6 || Math.abs(box.h - h) > 1e-6
        return nonIdentity ? { ...box, x: box.x + 20 } : box
    }
    const p1 = await run('K2', generated.ops, scaled)
    lines.push(
        `  r1 x +20 px while its size scale is not identity: ${p1.delivered} perturbed observations, ${p1.violations.length} violation(s)`
    )
    for (const v of p1.violations.slice(0, 6)) lines.push(`    ${v}`)

    // 2. a landing-retarget corruption
    const f: Op = ['f60']
    const landing = normalize('K1', [
        ['take', 'b'],
        ['release', 'b', 2],
        f,
        f,
        f,
        f,
        f,
        f,
        f,
        ['capture'],
        ['c.move', 'b'],
        ['flush'],
        f,
        f,
        f,
    ])
    lines.push(`case K1 landing retarget: ${JSON.stringify(landing)}`)
    const clean2 = await run('K1', landing, null)
    lines.push(`  unperturbed: ${clean2.violations.length} violation(s)`)
    for (const v of clean2.violations.slice(0, 3)) lines.push(`    ${v}`)
    // b is observed 2 px right from the first frame after the retargeting
    // flush (op 11); the executor observes b at captures and at every frame
    let afterFlush = false
    let frameCount = 0
    const retarget: Perturb = (el, box) => {
        if (el.getAttribute('data-seq') !== 'b') return box
        frameCount += 1
        // observations of b: one per frame (7 landing frames + 3 after) and
        // one at the capture; the 9th observation is the capture, the 10th
        // the first frame after the retargeting flush
        if (frameCount >= 10) afterFlush = true
        return afterFlush ? { ...box, x: box.x + 2 } : box
    }
    const p2 = await run('K1', landing, retarget)
    lines.push(
        `  b x +2 px after the retargeting flush: ${p2.delivered} perturbed observations, ${p2.violations.length} violation(s)`
    )
    for (const v of p2.violations.slice(0, 6)) lines.push(`    ${v}`)
    if (process.env.NEGCTL_OUT)
        writeFileSync(process.env.NEGCTL_OUT, `${lines.join('\n')}\n`, {
            flag: 'a',
        })
    expect(clean1.violations).toEqual([])
    expect(clean2.violations).toEqual([])
    expect(p1.violations.length).toBeGreaterThan(0)
    expect(p2.violations.length).toBeGreaterThan(0)
})
