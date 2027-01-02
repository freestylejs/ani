// @ts-nocheck temporary audit probes (rehearsal/judge)
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup, createPresence, layoutRuntime } from '@freestylejs/ani-layout'

export const pageOptions = {}
export const knownFailures: Record<string, string> = {}
export const caseTimeouts: Record<string, number> = {}
const raf = () => new Promise((r) => requestAnimationFrame(r))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const r1 = (x) => Math.round(x * 100) / 100
const say = (o) => {
    throw new Error(`OBS ${typeof o === 'string' ? o : JSON.stringify(o)}`)
}
const make = (css, parent = document.body, text = '') => {
    const el = document.createElement('div')
    el.style.cssText = css
    el.textContent = text
    parent.append(el)
    return el
}
const rect = (el) => {
    const r = el.getBoundingClientRect()
    return [r1(r.left), r1(r.top), r1(r.width), r1(r.height)]
}
const linear = () => ani.curve({ duration: 0.5, ease: 'linear' })

function rng(seed) {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
const QUIRKS = [
    'box-sizing:border-box;padding:7px 3px 5px 9px;border:3px solid #333',
    'padding:6px;border:1.5px solid',
    'translate:13px -7px',
    'translate:10% 20%',
    'translate:calc(5% + 10px) 4px',
    'scale:1.3',
    'scale:0.7 1.2',
    'transform:translate(11px, 5px)',
    'transform:scale(0.8)',
    'transform-origin:0 0',
    'transform-origin:100% 20%;scale:0.9',
    'transform-origin:12px 90%',
    'border-radius:12px',
    'border-radius:20px 4px 10px 0px / 8px 20px 6px 2px;',
    'border-radius:30%',
    'overflow:auto',
    'overflow:hidden',
    'overflow:scroll',
    'direction:rtl;overflow:scroll',
    'writing-mode:vertical-rl',
    'position:relative;left:4px;top:-3px',
    'position:sticky;top:10px',
    'contain:layout',
    'container-type:inline-size',
    'filter:blur(0px)',
    'perspective:500px',
    'will-change:transform',
    'translate:5px 5px 0px',
    'rotate:0deg',
    'outline:2px solid;margin:4px 9px',
    'float:left',
    'display:inline-block',
    'display:flex;gap:5px;flex-wrap:wrap',
    'display:grid;grid-template-columns:1fr 1fr',
    'aspect-ratio:3/2;height:auto',
]

const PROPS = ['marginLeft', 'marginTop', 'width', 'height', 'borderWidth', 'padding', 'scale', 'translate', 'transformOrigin', 'boxSizing', 'PREPEND', 'scrollTop', 'left', 'overflow', 'display']
function plan(seed, zoom) {
    const r = rng(seed)
    const nodes = []
    const grow = (parent, depth) => {
        const n = 1 + Math.floor(r() * 3)
        for (let i = 0; i < n; i++) {
            const id = nodes.length
            const css = [`width:${Math.round(40 + r() * 240)}px`, `height:${Math.round(40 + r() * 160)}px`]
            for (let q = Math.floor(r() * 3); q > 0; q--) css.push(QUIRKS[Math.floor(r() * QUIRKS.length)])
            if (zoom && r() < 0.15) css.push('zoom:1.25')
            const k = r()
            const opts = {}
            if (k < 0.15) opts.layout = 'position'
            else if (k < 0.25) opts.layout = 'size'
            if (r() < 0.1) opts.layoutAnchor = { x: 0.5, y: 0.5 }
            nodes.push({ id, parent, css, part: r() < 0.75, opts })
            if (depth < 2 && r() < 0.6) grow(id, depth + 1)
        }
    }
    grow(-1, 0)
    const changes = []
    for (let c = 1 + Math.floor(r() * 3); c > 0; c--) {
        const p = PROPS[Math.floor(r() * PROPS.length)]
        const u = r()
        const v = { marginLeft: `${Math.round(u * 120)}px`, marginTop: `${Math.round(u * 90)}px`, width: `${Math.round(30 + u * 200)}px`, height: `${Math.round(30 + u * 120)}px`, borderWidth: '8px', padding: '2px 14px', scale: u < 0.5 ? '1.1' : 'none', translate: u < 0.5 ? '9px 3px' : 'none', transformOrigin: '30% 70%', boxSizing: 'border-box', scrollTop: Math.round(u * 60), left: `${Math.round(u * 40)}px`, overflow: u < 0.5 ? 'visible' : 'auto', display: u < 0.5 ? 'flex' : 'block' }[p]
        changes.push({ on: nodes[Math.floor(r() * nodes.length)].id, p, v })
    }
    return { root: `position:relative;width:700px;height:1600px;${r() < 0.2 ? 'direction:rtl' : ''}`, nodes, changes }
}
/** What is wrong with a plan, or null. */
function wrong(spec) {
    const root = make(spec.root)
    const els = new Map([[-1, root]])
    for (const n of spec.nodes) els.set(n.id, make(n.css.join(';'), els.get(n.parent)))
    const mc = createManualClock()
    const snaps = new Map()
    const group = createLayoutGroup({ clock: mc.clock, transition: linear(), reducedMotion: 'ignore', onSnap: (el, reason) => snaps.set(el, reason) })
    const parts = spec.nodes.filter((n) => n.part).map((n) => ({ ...n, el: els.get(n.id) }))
    for (const p of parts) group.add(p.el, p.opts)
    void group.update(() => {})
    mc.frame(16)
    const at = () => parts.map((p) => rect(p.el))
    const before = at()
    void group.update(() => {
        for (const c of spec.changes) {
            const el = els.get(c.on)
            if (!el) continue
            if (c.p === 'PREPEND') el.parentElement.prepend(el)
            else if (c.p === 'scrollTop') el.parentElement.scrollTop = c.v
            else el.style[c.p] = c.v
        }
    })
    const first = at()
    for (let t = 0; t < 15; t++) mc.frame(16)
    const mid = at()
    for (let t = 0; t < 40; t++) mc.frame(16)
    const final = at()
    const left = parts.map((p) => p.el.getAttribute('style'))
    group.dispose()
    const after = at()
    const out = []
    parts.forEach((p, i) => {
        const bad = (a, b, lim) => a.some((x, j) => Math.abs(x - b[j]) > lim)
        const snapped = [...snaps.keys()].some((s) => s.contains(p.el))
        // one whose position or size is not to move takes its children along
        let loose = false
        if (p.opts.layout || p.opts.layoutAnchor && !globalThis.ANCHOR) loose = true
        if (!snapped && !loose && bad(first[i], before[i], 1.2)) out.push({ kind: 't0', id: p.id, before: before[i], first: first[i], after: after[i] })
        if (!snapped && !loose && spec.nodes.every((n) => !n.opts.layout && !n.opts.layoutAnchor))
            mid[i].forEach((x, j) => {
                const lo = Math.min(before[i][j], after[i][j])
                const hi = Math.max(before[i][j], after[i][j])
                if (x < lo - 1.5 || x > hi + 1.5) out.push({ kind: 'mid', id: p.id, before: before[i], mid: mid[i], after: after[i] })
            })
        if (bad(final[i], after[i], 0.1)) out.push({ kind: 'end', id: p.id, final: final[i], after: after[i] })
        if (/important/.test(left[i])) out.push({ kind: 'left', id: p.id, style: left[i] })
    })
    root.remove()
    return out.length ? out : null
}
function shrink(spec, kind) {
    const still = (s) => {
        const w = wrong(s)
        return w && w.some((x) => x.kind === kind)
    }
    let best = spec
    for (let again = true; again; ) {
        again = false
        const tries = []
        for (const n of best.nodes) {
            const gone = new Set([n.id])
            for (const m of best.nodes) if (gone.has(m.parent)) gone.add(m.id)
            tries.push({ ...best, nodes: best.nodes.filter((m) => !gone.has(m.id)), changes: best.changes.filter((c) => !gone.has(c.on)) })
        }
        best.changes.forEach((_, i) => tries.push({ ...best, changes: best.changes.filter((_, k) => k !== i) }))
        for (const n of best.nodes) {
            const put = (m) => ({ ...best, nodes: best.nodes.map((x) => (x.id === n.id ? m : x)) })
            n.css.slice(2).forEach((_, i) => tries.push(put({ ...n, css: n.css.filter((_, k) => k !== i + 2) })))
            if (n.part) tries.push(put({ ...n, part: false }))
            if (Object.keys(n.opts).length) tries.push(put({ ...n, opts: {} }))
        }
        if (best.root.includes('rtl')) tries.push({ ...best, root: best.root.replace('direction:rtl', '') })
        for (const t of tries)
            if (t.nodes.length && still(t)) {
                best = t
                again = true
                break
            }
    }
    return best
}
function sweep(from, to, zoom) {
    const found = []
    let bad = 0
    const t0 = performance.now()
    for (let seed = from; seed < to && performance.now() - t0 < 40000; seed++) {
        const spec = plan(seed, zoom)
        const w = wrong(spec)
        if (!w) continue
        bad++
        if (found.length >= 12) continue
        const small = shrink(spec, w[0].kind)
        const key = JSON.stringify(small.nodes.map((n) => [n.css.slice(2), n.part, n.opts])) + small.changes.map((c) => c.p)
        if (found.some((f) => f.key === key)) continue
        found.push({ key, seed, small, w: wrong(small) })
    }
    say(`seeds ${from}-${to} bad ${bad}\n    ${found.map((f) => `#${f.seed} ${JSON.stringify(f.w.slice(0, 2))}\n        ${f.small.root}\n        ${f.small.nodes.map((n) => `${n.id}<${n.parent} ${n.part ? 'P' : '-'} ${JSON.stringify(n.opts)} ${n.css.join(';')}`).join('\n        ')}\n        ${JSON.stringify(f.small.changes)}`).join('\n    ')}`)
}
export const P_SWEEP_ANCHOR = () => {
    globalThis.ANCHOR = true
    return sweep(6000, 8000, false)
}
export const P_SWEEP_A = () => sweep(4000, 6000, false)
export const P_SWEEP_ZOOM = () => sweep(3000, 3600, true)
for (const n of ['P_SWEEP_ANCHOR', 'P_SWEEP_A', 'P_SWEEP_ZOOM']) caseTimeouts[n] = 90000
