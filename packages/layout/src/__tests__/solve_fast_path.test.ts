import { timing } from '@freestylejs/ani-core/adapter'
import { describe, expect, it } from 'vitest'
import {
    type Box,
    IDENTITY_MAP,
    invert,
    type Map2,
    mapBox,
    poseFor,
} from '../geometry'
import { resolveMotion } from '../motion'
import {
    createTrack,
    drawnBoxes,
    type Solved,
    type SolveNode,
    solve,
    type Track,
} from '../solve'

/**
 * L4: the simple frame path is inlined. The reference is that path as it was
 * written with the geometry helpers (drawn boxes, `onto(cssOf)`, the parent's
 * inverse and `poseFor`); every field of every solved node must be
 * bit-identical to it, across nesting, inner maps, overrides and degenerate
 * boxes.
 */
function onto(css: Box, drawn: Box): Map2 {
    const kx = css.w > 0 ? drawn.w / css.w : 1
    const ky = css.h > 0 ? drawn.h / css.h : 1
    return {
        x: { k: kx, b: drawn.x - kx * css.x },
        y: { k: ky, b: drawn.y - ky * css.y },
    }
}

function reference(nodes: readonly SolveNode[]) {
    const drawn = drawnBoxes(nodes)
    const fulls = nodes.map((node, i) =>
        onto(mapBox(invert(node.inner), node.box), drawn[i]!)
    )
    return nodes.map((node, i) => {
        const parent = node.parent >= 0 ? fulls[node.parent]! : IDENTITY_MAP
        const local = mapBox(invert(parent), drawn[i]!)
        return {
            drawn: drawn[i]!,
            pose: poseFor(local, node.box, node.ox, node.oy),
            map: fulls[i]!,
        }
    })
}

function lcg(seed: number) {
    let s = seed >>> 0
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0
        return s / 2 ** 32
    }
}

const motions = [
    resolveMotion([{ duration: 0.4, timing: timing.easeOut() }]),
    resolveMotion([{ duration: 0.3, delay: 0.05, timing: timing.easeInOut() }]),
    resolveMotion([{ type: 'spring', duration: 0.5, bounce: 0.25 }]),
    resolveMotion([{ type: 'spring', duration: 0.35, bounce: -0.4 }]),
]

function frame(next: () => number, n: number): SolveNode[] {
    const r = (lo: number, hi: number) => lo + (hi - lo) * next()
    const nodes: SolveNode[] = []
    for (let i = 0; i < n; i++) {
        const w = next() < 0.05 ? 0 : r(1, 300)
        const h = next() < 0.05 ? 0 : r(1, 300)
        const box = { x: r(-500, 1500), y: r(-500, 1500), w, h }
        const a = { x: box.x + r(-50, 50), y: box.y + r(-50, 50), w, h }
        const b = {
            x: a.x + r(-400, 400),
            y: a.y + r(-400, 400),
            w: r(1, 300),
            h: r(1, 300),
        }
        const fx = next() < 0.5 ? 0.5 : r(0, 1)
        const fy = next() < 0.5 ? 0.5 : r(0, 1)
        const inner: Map2 =
            next() < 0.5
                ? IDENTITY_MAP
                : {
                      x: { k: r(0.25, 3), b: r(-40, 40) },
                      y: { k: r(0.25, 3), b: r(-40, 40) },
                  }
        const motion = motions[Math.floor(next() * motions.length)]!
        const velocity =
            next() < 0.5
                ? null
                : {
                      x: r(-3000, 3000),
                      y: r(-3000, 3000),
                      w: r(-500, 500),
                      h: r(-500, 500),
                  }
        const made = createTrack(b, a, velocity, fx, fy, true, motion, null)
        const track: Track | null =
            next() < 0.15 || typeof made === 'string' ? null : made
        const held = next() < 0.1
        nodes.push({
            parent: i === 0 || next() < 0.4 ? -1 : Math.floor(next() * i),
            a,
            box,
            ox: box.x + fx * box.w,
            oy: box.y + fy * box.h,
            fx,
            fy,
            inner,
            track,
            elapsed: r(-0.1, 1.2),
            follow: -1,
            fade: null,
            radius: null,
            override: held
                ? {
                      box: {
                          x: r(-100, 900),
                          y: r(-100, 900),
                          w: r(1, 200),
                          h: r(1, 200),
                      },
                      velocity: { x: 0, y: 0, w: 0, h: 0 },
                  }
                : null,
        })
    }
    return nodes
}

describe('solve: the inlined simple frame path (L4)', () => {
    it('is bit-identical to the helper composition on random nested frames', () => {
        const next = lcg(0x50e)
        for (let run = 0; run < 400; run++) {
            const nodes = frame(next, 1 + Math.floor(next() * 24))
            const want = reference(nodes)
            const got = solve(nodes)
            expect(got).toHaveLength(nodes.length)
            got.forEach((s, i) => {
                const w = want[i]!
                for (const k of ['x', 'y', 'w', 'h'] as const)
                    expect(Object.is(s.drawn[k], w.drawn[k])).toBe(true)
                for (const k of ['tx', 'ty', 'sx', 'sy'] as const)
                    expect(Object.is(s.pose[k], w.pose[k])).toBe(true)
                for (const axis of ['x', 'y'] as const)
                    for (const k of ['k', 'b'] as const)
                        expect(Object.is(s.map[axis][k], w.map[axis][k])).toBe(
                            true
                        )
                expect(s.opacity).toBeNull()
                expect(s.radius).toBeNull()
            })
        }
    })

    it('rewrites the records it is handed, in place, and returns them in node order', () => {
        const nodes = frame(lcg(7), 6)
        const into = nodes.map(() => ({}) as Solved)
        const got = solve(nodes, into)
        got.forEach((s, i) => expect(s).toBe(into[i]))
    })
})
