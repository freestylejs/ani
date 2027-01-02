// @ts-nocheck temporary audit probes (rehearsal/judge): a change under the threshold on an element drawn much larger than its box
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup } from '@freestylejs/ani-layout'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}

/** A 600 px panel closes to 20 px; on the way its box becomes `d` px wider. */
export async function S_SUB() {
    const rows = {}
    const hs = hush()
    for (const [name, from, to, d] of [['600 to 20, +0.9', 600, 20, 0.9], ['600 to 20, +0.5', 600, 20, 0.5], ['600 to 20, +1.1', 600, 20, 1.1], ['400 to 2, +0.9', 400, 2, 0.9], ['20 to 600, +0.9', 20, 600, 0.9], ['200 to 100, +0.9', 200, 100, 0.9]]) for (const axis of ['width', 'height']) {
        const mc = createManualClock()
        const g = createLayoutGroup({ clock: mc.clock, transition: linear(0.4), reducedMotion: 'ignore' })
        const el = make(`position:absolute;left:20px;top:20px;width:60px;height:60px;${axis}:${from}px`)
        g.add(el)
        void g.update(() => {})
        mc.frame(16)
        void g.update(() => { el.style[axis] = `${to}px` })
        mc.frames(3)
        const a = rect(el)
        void g.update(() => { el.style[axis] = `${to + d}px` })
        const b = rect(el)
        mc.frame(16)
        const c = rect(el)
        mc.frames(60)
        rows[`${name} ${axis}`] = { before: a.join(), after: b.join(), jump: r1(Math.max(...a.map((x, i) => Math.abs(x - b[i])))), next: c.join(), end: rect(el).join() }
        g.dispose()
        el.remove()
    }
    hs.restore()
    say(rows)
}

/** As a page does it: a grid whose column is a share of a page that is being made narrower by 7 px a step, while a card closes. Real clock. */
export async function S_SUB_PAGE() {
    const hs = hush()
    const g = createLayoutGroup({ transition: linear(0.5), reducedMotion: 'ignore' })
    const root = make('position:absolute;left:0;top:0;width:900px;height:300px')
    const el = make('width:70%;height:80px', root)
    g.add(el)
    void g.update(() => {})
    await raf()
    await raf()
    const rows = []
    void g.update(() => { el.style.width = '3%' })
    let most = 0
    for (let i = 1; i < 14; i++) {
        await raf()
        await sleep(1)
        const a = rect(el)
        void g.update(() => { root.style.width = `${900 - i * 20}px` })
        const b = rect(el)
        const j = Math.max(...a.map((x, k) => Math.abs(x - b[k])))
        most = Math.max(most, j)
        rows.push(`${a[2]} -> ${b[2]}`)
    }
    await sleep(700)
    g.dispose()
    root.remove()
    hs.restore()
    say({ most: r1(most), rows })
}


/** The browser's layout engine, retargeted: where each box goes on from, by its offset and its keyframes alone (no rect is asked for). */
export async function W_TRUE() {
    const bad = []
    const hs = hush()
    let checked = 0
    let moving = 0
    const num = (s) => { const p = String(s).split(' ').map(parseFloat); return [p[0] || 0, p[1] ?? 0] }
    const pose = (e) => {
        const a = e.getAnimations().find((x) => x.effect.getKeyframes().some((k) => k.translate !== undefined))
        if (!a) return null
        const t = a.effect.getComputedTiming()
        const ks = a.effect.getKeyframes().filter((k) => k.translate !== undefined)
        const p = t.progress ?? 0
        let i = 0
        while (i < ks.length - 2 && ks[i + 1].computedOffset <= p) i++
        const q = (p - ks[i].computedOffset) / (ks[i + 1].computedOffset - ks[i].computedOffset)
        const x = num(ks[i].translate), y = num(ks[i + 1].translate)
        return [x[0] + (y[0] - x[0]) * q, x[1] + (y[1] - x[1]) * q]
    }
    await Promise.all(Array.from({ length: 50 }, async (_, k) => {
        const r = rng(7000 + k)
        const int = (a, b) => Math.round(a + r() * (b - a))
        const snaps = []
        const group = createLayoutGroup({ engine: 'waapi', transition: ani.spring({ duration: 0.35, bounce: 0.25 }), reducedMotion: 'ignore', onSnap: (e, why) => snaps.push(e) })
        const root = make(`position:absolute;left:0;top:0;width:${int(300, 800)}px;height:600px;${k % 2 ? 'display:flex;flex-wrap:wrap;align-content:flex-start;' : ''}`)
        const parts = Array.from({ length: 5 }, (_, i) => { const e = make(`width:${int(40, 200)}px;height:${int(20, 90)}px;flex:none;`, root); e.dataset.n = `${k}.${i}`; group.add(e, { layout: 'position' }); return e })
        let off = parts.map((e) => [e.offsetLeft, e.offsetTop])
        for (let s = 0; s < 9; s++) {
            const which = int(0, 3)
            const i = int(0, 4)
            const e = parts[i]
            snaps.length = 0
            const was = parts.map((p, j) => { const a = pose(p); return { at: a ? [off[j][0] + a[0], off[j][1] + a[1]] : off[j], moving: a } })
            const clock = () => parts.map((p) => { const a = p.getAnimations()[0]; return a ? `${a.playState}${a.pending ? '*' : ''}@${r1(Number(a.currentTime))}/${a.startTime === null ? '-' : r1(Number(a.startTime))}` : '-' })
            const c0 = clock()
            const now0 = document.timeline.currentTime
            const old = parts.map((p) => p.getAnimations()[0])
            const t = performance.now()
            void group.update(() => {
                if (which === 0) root.prepend(e)
                if (which === 1) root.append(e)
                if (which === 2) e.style.marginLeft = `${int(0, 120)}px`
                if (which === 3) e.style.marginTop = `${int(0, 120)}px`
            })
            const ms = performance.now() - t
            const c1 = old.map((a) => a ? r1(Number(a.currentTime)) : '-')
            off = parts.map((p) => [p.offsetLeft, p.offsetTop])
            parts.forEach((p, j) => {
                checked++
                if (snaps.includes(p)) return
                if (was[j].moving) moving++
                const a = pose(p) ?? [0, 0]
                const now = [off[j][0] + a[0], off[j][1] + a[1]]
                const d = Math.max(Math.abs(now[0] - was[j].at[0]), Math.abs(now[1] - was[j].at[1]))
                if (d > 3 + 3 * ms) bad.push(`${p.dataset.n} s${s}:${which} ${was[j].at.map(r1)} -> ${now.map(r1)} (${r1(d)} px) in ${r1(ms)} ms; was ${c0[j]} timeline ${r1(now0)} then ${r1(document.timeline.currentTime)}, old one now ${c1[j]}, from ${p.getAnimations()[0]?.effect.getKeyframes()[0].translate}`)
            })
            await sleep(int(0, 300))
        }
        group.dispose()
        root.remove()
    }))
    hs.restore()
    say({ checked, moving, bad: bad.length, first: bad.slice(0, 10) })
}

/** A held card whose id goes to another: what its child keeps. */
export async function D_CHILD() {
    const { createPresence } = await import('@freestylejs/ani-layout')
    const out = {}
    const hs = hush()
    for (const how of ['run on', 'dispose', 'drop', 'come back', 'let go first', 'not held']) for (const moving of [false, true]) {
        const mc = createManualClock()
        const g = createLayoutGroup({ clock: mc.clock, transition: linear(0.3), reducedMotion: 'ignore' })
        const host = make('position:absolute;left:5px;top:7px;width:500px')
        const a = make('width:200px;height:60px', host)
        const c = make('width:50%;height:20px;background:red', a)
        const dropA = g.add(a, { layoutId: 'x' })
        const dropC = g.add(c)
        void g.update(() => {})
        mc.frame(16)
        if (moving) { void g.update(() => { a.style.width = '400px' }); mc.frames(4) }
        const h = how === 'not held' ? null : g.take(a)
        h?.move({ x: 30, y: 10 })
        mc.frames(2)
        const pr = createPresence(a, { enter: { opacity: 1 }, exit: { opacity: 0 } }, { clock: mc.clock })
        let b
        let dropB
        void pr.exit()
        void g.update(() => { b = make('width:300px;height:80px', host); dropB = g.add(b, { layoutId: 'x' }) })
        mc.frames(3)
        const mid = c.getAttribute('style')
        if (how === 'let go first') { void h.release({ x: 0, y: 0 }); mc.frames(60) }
        if (how === 'run on' || how === 'not held') { void h?.release({ x: 0, y: 0 }); mc.frames(60); }
        if (how === 'come back') { void g.update(() => { dropB(); b.remove() }); void pr.enter(); mc.frames(60) }
        if (how === 'drop') { dropA(); dropC(); dropB(); }
        if (how === 'dispose') g.dispose()
        mc.frames(30)
        const last = { held: h?.state, a: a.getAttribute('style'), c: c.getAttribute('style'), mid, rect: rect(c).join(), box: [c.offsetWidth, c.offsetHeight].join('x') }
        pr.dispose()
        g.dispose()
        last.after = c.getAttribute('style')
        out[`${how}${moving ? ' moving' : ''}`] = last
        host.remove()
    }
    hs.restore()
    say(out)
}

/** As D_CHILD, with the card let go and still on its way home as its id goes to another. Only what is wrong is told. */
export async function D_LANDING() {
    const { createPresence } = await import('@freestylejs/ani-layout')
    const out = []
    const hs = hush()
    let n = 0
    for (const how of ['run on', 'dispose', 'drop parent first', 'drop child first', 'remove', 'come back']) for (const moving of [false, true]) for (const f of [0, 1, 4, 9]) for (const v of [0, 900]) for (const g2 of [0, 3]) {
        n++
        const mc = createManualClock()
        const g = createLayoutGroup({ clock: mc.clock, transition: linear(0.3), reducedMotion: 'ignore' })
        const host = make('position:absolute;left:5px;top:7px;width:500px')
        const a = make('width:200px;height:60px', host)
        const c = make('width:50%;height:20px', a)
        const dropA = g.add(a, { layoutId: 'x' })
        const dropC = g.add(c)
        void g.update(() => {})
        mc.frame(16)
        if (moving) { void g.update(() => { a.style.width = '400px' }); mc.frames(4) }
        const t = g.take(a)
        t.move({ x: 30, y: 10 })
        mc.frames(2)
        void t.release({ x: v, y: 0 })
        mc.frames(f)
        const pr = createPresence(a, { enter: { opacity: 1 }, exit: { opacity: 0 } }, { clock: mc.clock })
        let b, dropB
        void pr.exit()
        void g.update(() => { b = make('width:300px;height:80px', host); dropB = g.add(b, { layoutId: 'x' }) })
        mc.frames(g2)
        const mid = c.getAttribute('style')
        if (how === 'come back') { void g.update(() => { dropB(); b.remove() }); void pr.enter() }
        if (how === 'drop parent first') { dropA(); dropC(); dropB() }
        if (how === 'drop child first') { dropC(); dropA(); dropB() }
        if (how === 'remove') { dropA(); a.remove(); dropC(); dropB() }
        if (how === 'dispose') g.dispose()
        mc.frames(90)
        const say1 = (w) => { const s = `${c.getAttribute('style')} | ${a.getAttribute('style')}`; if (/important|will-change/.test(s)) out.push(`${how} moving=${moving} f=${f} v=${v} g=${g2} ${w}: ${s} (mid ${mid}) drawn ${rect(c)} box ${c.offsetWidth}x${c.offsetHeight}`) }
        say1('at rest')
        pr.dispose()
        g.dispose()
        say1('disposed')
        host.remove()
    }
    hs.restore()
    say(`${n} bad ${out.length}\n    ${out.slice(0, 14).join('\n    ')}`)
}
