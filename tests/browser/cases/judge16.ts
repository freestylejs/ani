// @ts-nocheck temporary audit probes (rehearsal/judge), fourth audit
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup } from '@freestylejs/ani-layout'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '@freestylejs/ani-react/layout'
import { createElement as h, StrictMode, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { U_LEFT: 60000, U_LOAD: 60000, U_SOLID: 60000, L_SOLID: 60000, U_ANIM: 120000, U_CACHE: 90000, N_MODEL: 90000, N_DRIFT: 60000, L_BACK: 60000 }

/** A list; each child takes `css`, and `kid(id)` inside. */
function page(host, mode, first, o = {}) {
    const mc = createManualClock()
    let set
    function Row({ id }) {
        const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(0.1)) }, { clock: mc.clock })
        const css = typeof o.css === 'function' ? o.css(id) : (o.css ?? { height: 20 })
        const lay = o.group ? useLayout({ layout: 'position' }) : null
        const ref = o.group ? (e) => { p.ref(e); lay(e) } : p.ref
        return h(o.tag ?? 'div', { 'data-id': id, ref, className: `row ${p.isPresent ? '' : 'leaves'} ${o.cls?.(id) ?? ''}`, style: { ...css, ...p.style } }, o.kid ? o.kid(id) : String(id))
    }
    function App() {
        const [ids, go] = useState(first)
        set = go
        const list = h(AnimatePresence, { mode, initial: false }, ids.map((id) => h(Row, { key: id, id })))
        const inside = (o.wrap ?? ((k) => h('div', { className: 'list', style: { position: 'relative' } }, k)))(list)
        return o.group ? h(LayoutGroup, { clock: mc.clock, transition: linear(0.2), on: ids }, inside) : inside
    }
    const root = createRoot(host)
    flushSync(() => root.render(o.strict ? h(StrictMode, null, h(App)) : h(App)))
    return { mc, show: (ids) => flushSync(() => set(ids)), end: () => flushSync(() => root.unmount()) }
}
const sheetOf = (text) => { const s = document.createElement('style'); s.textContent = text; document.head.append(s); return s }
const allAnimations = (host) => {
    const out = []
    const seen = new Set()
    const walk = (n) => {
        for (const a of n.getAnimations?.({ subtree: true }) ?? []) if (!seen.has(a)) { seen.add(a); out.push(a) }
        for (const e of n.querySelectorAll?.('*') ?? []) if (e.shadowRoot) for (const a of e.shadowRoot.getAnimations?.() ?? []) if (!seen.has(a)) { seen.add(a); out.push(a) }
    }
    walk(host)
    return out.map((a) => `${a.effect.target.dataset?.id ?? a.effect.target.className}${a.effect.pseudoElement ?? ''} ${a.animationName ?? a.transitionProperty} ${a.playState} ${typeof a.currentTime === 'number' ? Math.round(a.currentTime) : a.currentTime && String(a.currentTime.value).slice(0, 5)} x${a.playbackRate}`)
}
/** CSS animations on rules that count from the end: how each goes on as b leaves. Sync mode is the control: nothing is measured there. */
export async function U_ANIM() {
    const out = {}
    const hs = hush()
    const s = sheetOf(`
      @keyframes ux { from { translate: 0px } to { translate: 1000px } }
      @keyframes uy { from { margin-left: 0px } to { margin-left: 100px } }
      .u1 > :last-child { animation: ux 4s linear }
      .u2 > :last-child { animation: ux 300ms linear }
      .u3 > :last-child { animation: ux 300ms linear forwards }
      .u4 > :last-child { animation: ux 4s linear 2s both }
      .u5 > :last-child { animation: ux 500ms linear infinite alternate }
      .u6 > :last-child { animation: ux 4s linear } .u6.hover > * { animation-play-state: paused }
      .u7 > :last-child { animation: ux 4s linear, uy 2s linear 1s both, ux 300ms linear forwards }
      .u8 > :last-child::before { content: 'x'; display: block; animation: ux 4s linear }
      .u9 > :last-child { animation: ux 1s linear; animation-timeline: scroll(root) }
      .u10 > :last-child .host::part(p) { animation: ux 4s linear }
      .u11 > :last-child { --go: ux 4s linear }
      .u12 > * { transition: translate 1s ease-in } .u12 > :last-child { translate: 300px 0 }
      .u13 > :last-child { animation: ux 4s linear }
      .u14 > :last-child { animation: ux 4s linear }
      .u15 > :nth-last-child(-n+3) { animation: ux 4s linear }
      .u16:has(> :nth-child(4)) > * { animation: ux 4s linear } .u16:has(> :nth-child(5)) > * { animation: none }
      .u17 > :last-child { animation: ux 300ms linear both }`)
    const tall = make('position:absolute;left:0;top:0;width:10px;height:4000px')
    window.scrollTo(0, 700)
    const kid = (id) => h('div', { className: 'host', ref: (e) => { if (e && !e.shadowRoot) e.attachShadow({ mode: 'open' }).innerHTML = '<p part="p" class="p" style="animation: var(--go)">p</p>' } })
    for (const strict of [false, true]) for (let n = 1; n <= 17; n++) for (const mode of ['sync', 'popLayout']) {
        if (strict && ![1, 2, 6].includes(n)) continue
        const host = make('position:absolute;left:0;top:0;width:400px')
        let hover
        const p = page(host, mode, n === 12 ? ['a', 'b', 'c', 'd', 'e'] : ['a', 'b', 'c', 'd'], { strict, css: { height: 20 }, kid: n === 10 || n === 11 ? kid : undefined, wrap: (k) => h('div', { className: `u${n}`, style: { position: 'relative' } }, k) })
        const list = host.firstChild
        const d = host.querySelector('[data-id=d]')
        await raf()
        await sleep(600)
        try {
            if (n === 6) { list.classList.add('hover'); await sleep(100) }
            if (n === 12) { host.querySelector('[data-id=e]').style.display = 'none'; list.append(host.querySelector('[data-id=d]')); await sleep(400) }
            if (n === 13) d.getAnimations()[0].playbackRate = 0.25
            if (n === 14) d.getAnimations()[0].pause()
            const told = []
            const refused = []
            for (const a of host.getAnimations({ subtree: true })) a.finished?.catch((e) => refused.push(`${e.name}`))
            for (const t of ['animationstart', 'animationend', 'animationcancel', 'animationiteration', 'transitionrun', 'transitionend', 'transitioncancel']) list.addEventListener(t, (e) => told.push(`${t} ${e.target.dataset?.id ?? e.target.className} ${e.pseudoElement ?? ''}${r1(e.elapsedTime)}`))
            const was = allAnimations(host)
            const x = rect(d)[0]
            p.show(n === 12 ? ['a', 'c', 'd', 'e'] : ['a', 'c', 'd'])
            const now = allAnimations(host)
            const x1 = rect(d)[0]
            await sleep(120)
            const row = { was, now, x: [x, x1], told: [...told], refused }
            if (n === 6) { list.classList.remove('hover'); await sleep(200); row.afterHover = allAnimations(host) }
            if (n === 12) { await sleep(300); row.later = [rect(d)[0], allAnimations(host)] }
            out[`u${n} ${mode}${strict ? ' strict' : ''}`] = row
        } catch (e) { out[`u${n} ${mode}${strict ? ' strict' : ''}`] = `THROWS ${e.message}` }
        p.end()
        host.remove()
    }
    tall.remove()
    window.scrollTo(0, 0)
    s.remove()
    hs.restore()
    say(`\n${Object.entries(out).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`).join('\n')}`)
}
/** A frame kept too long: lists of many kinds, changed by hand and by React within one task. */
export async function U_CACHE() {
    const hs = hush()
    const bad = []
    const counts = {}
    for (let seed = 1; seed < 400; seed++) {
        const r = rng(seed)
        const int = (a, b) => a + Math.floor(r() * (b - a + 1))
        const pick = (l) => l[int(0, l.length - 1)]
        const ids = Array.from({ length: int(3, 9) }, (_, i) => `k${i}`)
        const kind = pick(['block', 'grid', 'scroll', 'zoom', 'nested', 'flex', 'turned', 'static'])
        const looks = new Map(ids.map((id, i) => [id, {
            height: int(10, 40), width: int(40, 160), margin: `${int(0, 9)}px 0 0`,
            ...(kind === 'grid' ? { gridArea: pick([`${i + 1} / 1 / ${i + 2} / 2`, `${i + 1} / 2 / ${i + 2} / 3`, `${i + 1} / 1 / ${i + 2} / 3`]) } : {}),
            ...(kind === 'zoom' ? { zoom: pick([1, 1.5, 0.5]) } : {}),
            ...(kind === 'inline' ? { display: 'inline-block' } : {}),
        }]))
        const css = {
            block: { position: 'relative', height: 700, display: 'flow-root' }, grid: { position: 'relative', display: 'grid', gridTemplateColumns: '170px 200px', gridTemplateRows: 'repeat(9, 50px)' },
            scroll: { position: 'relative', height: 90, overflow: 'auto' }, zoom: { position: 'relative', height: 700, zoom: 1.25, display: 'flow-root' }, nested: { position: 'relative', height: 700 },
            flex: { position: 'relative', display: 'flex', flexWrap: 'wrap', alignContent: 'flex-start', height: 700 }, turned: { height: 700, display: 'flow-root', rotate: '0.1turn', scale: '0.8' }, static: { height: 700, display: 'flow-root' }, inline: { position: 'relative' },
        }[kind]
        const host = make('position:absolute;left:20px;top:20px;width:600px;height:900px')
        const wrap = kind === 'nested'
            ? (k) => h('div', { className: 'list', style: css }, h('section', { className: 'in', style: { position: 'relative', marginLeft: 31, height: 600, display: 'flow-root' } }, k))
            : (k) => (kind === 'inline' ? h('div', { style: { height: 700, lineHeight: 0 } }, h('span', { className: 'list', style: css }, k)) : h('div', { className: 'list', style: css }, k))
        const p = page(host, 'popLayout', ids, { css: (id) => looks.get(id), wrap, strict: r() < 0.3 })
        const q = page(make('position:relative', host), 'popLayout', ['z1', 'z2', 'z3'], {})
        let shown = [...ids]
        const list = host.querySelector('.list')
        const log = [kind]
        const leave = (count) => {
            const gone = shown.filter(() => r() < count)
            if (!gone.length) gone.push(pick(shown))
            shown = shown.filter((x) => !gone.includes(x))
            const was = gone.map((id) => [id, rect(host.querySelector(`[data-id=${id}]`))])
            log.push(`leave ${gone}`)
            p.show(shown)
            for (const [id, a] of was) {
                const e = host.querySelector(`[data-id=${id}]`)
                const b = rect(e)
                const off = Math.max(...a.map((v, i) => Math.abs(v - b[i])))
                if (off > 0.7) bad.push(`#${seed} ${log.join('; ')}: ${id} ${a} -> ${b}`)
            }
        }
        for (let t = 0; t < 5 && shown.length; t++) {
            const k = int(0, 6)
            if (k === 0) { const v = int(0, 90); log.push(`left ${v}`); host.style.left = `${v}px` }
            if (k === 1) { const v = int(0, 60); log.push(`scroll ${v}`); list.scrollTop = v }
            if (k === 2) { const v = int(0, 30); log.push(`pad ${v}`); list.style.paddingTop = `${v}px` }
            if (k === 3) { const v = int(0, 30); log.push(`border ${v}`); list.style.borderLeft = `${v}px solid` }
            if (k === 4) { log.push('other'); q.show(pick([['z1'], ['z1', 'z2'], ['z1', 'z2', 'z3'], ['z3']])) }
            if (k === 5) { log.push('translate'); list.style.translate = `${int(0, 50)}px 3px` }
            leave(pick([0.2, 0.5, 1]))
            if (r() < 0.25) { log.push('turn back'); shown = ids.filter((x) => shown.includes(x) || r() < 0.5); p.show(shown) }
            if (r() < 0.3) { log.push('micro'); await Promise.resolve() }
            if (r() < 0.15) { log.push('frame'); await raf() }
        }
        counts[kind] = (counts[kind] ?? 0) + 1
        p.end(); q.end(); host.remove()
        if (seed % 20 === 0) await sleep(0)
    }
    hs.restore()
    say(`cache ${JSON.stringify(counts)} bad ${bad.length}\n    ${bad.slice(0, 30).join('\n    ')}`)
}
/** What a leaving item's own CSS transitions do: a class it takes as it leaves, a colour on its way. */
export async function L_OWN() {
    const out = {}
    const hs = hush()
    const s = sheetOf(`
      .v1 .row { background: rgb(0, 0, 0); transition: background-color 400ms linear } .v1 .leaves { background: rgb(200, 0, 0) }
      .v2 .row { background: rgb(0, 0, 0); transition: background-color 400ms linear } .v2 .row.hot { background: rgb(200, 0, 0) }
      .v3 .row { filter: blur(0px); transition: filter 400ms linear } .v3 .leaves { filter: blur(20px) }`)
    for (const n of [1, 2, 3]) for (const mode of ['sync', 'popLayout']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        const p = page(host, mode, ['a', 'b', 'c'], { wrap: (k) => h('div', { className: `v${n}`, style: { position: 'relative' } }, k) })
        await raf(); await raf()
        const b = host.querySelector('[data-id=b]')
        const seen = () => (n === 3 ? getComputedStyle(b).filter : getComputedStyle(b).backgroundColor)
        if (n === 2) { b.classList.add('hot'); await sleep(200) }
        const was = seen()
        p.show(['a', 'c'])
        if (n === 2) b.classList.add('hot')
        const first = seen()
        await sleep(150)
        const mid = seen()
        p.show(['a', 'b', 'c'])
        const back = seen()
        await sleep(150)
        out[`v${n} ${mode}`] = { was, first, mid150: mid, turnedBack: back, back150: seen() }
        p.end(); host.remove()
    }
    s.remove()
    hs.restore()
    say(out)
}
/** An exit turned back, with and without `transition: all`, in a group or not: where it is then, and what of its own style is left. */
export async function L_BACK() {
    const out = {}
    const hs = hush()
    const s = sheetOf('.ta { transition: all 400ms linear } .tb { transition: all 400ms linear !important } .tc { transition-property: all; transition-duration: 400ms; transition-timing-function: linear }')
    for (const cls of ['', 'ta', 'tb', 'tc', 'inline', 'longhand']) for (const group of [false, true]) for (const strict of [false, true]) for (const pause of [0, 2]) {
        const host = make('position:absolute;left:10px;top:10px;width:400px')
        const own = cls === 'inline' ? { transition: 'all 400ms linear' } : cls === 'longhand' ? { transitionProperty: 'all', transitionDuration: '400ms' } : {}
        const p = page(host, 'popLayout', ['a', 'b', 'c'], { strict, group, cls: () => cls, css: (id) => ({ height: 20, width: '50%', margin: '12px 0 0 9px', padding: 7, ...own }) })
        await raf(); await raf()
        const b = host.querySelector('[data-id=b]')
        const all = () => Array.from(host.querySelectorAll('[data-id]')).map((e) => `${e.dataset.id}:${rect(e)}`)
        const was = rect(b)
        const style = b.getAttribute('style')
        p.show(['a', 'c'])
        const lifted = rect(b)
        await Promise.resolve(); await Promise.resolve()
        for (let i = 0; i < pause; i++) { p.mc.frame(16); await raf() }
        const c0 = rect(host.querySelector('[data-id=c]'))
        const b0 = rect(b)
        p.show(['a', 'b', 'c'])
        await Promise.resolve(); await Promise.resolve()
        const b1 = rect(b)
        const c1 = rect(host.querySelector('[data-id=c]'))
        const d = (a, z) => r1(Math.max(...a.map((v, i) => Math.abs(v - z[i]))))
        for (let i = 0; i < 40; i++) { p.mc.frame(16); if (i % 8 === 0) await raf() }
        await sleep(0)
        const end = rect(b)
        const row = { lift: d(was, lifted), back: d(b0, b1), c: d(c0, c1), end: d(was, end), style: b.getAttribute('style') === style ? 'same' : `${style} => ${b.getAttribute('style')}` }
        const plain = row.lift < 0.6 && row.back < 0.6 && row.end < 0.6 && row.style === 'same' && (!group || row.c < 1)
        out[`${cls || 'none'}${group ? ' group' : ''}${strict ? ' strict' : ''} ${pause}`] = plain ? 'ok' : row
        p.end(); host.remove()
    }
    s.remove()
    hs.restore()
    say(out)
}
/** A closing box whose parent changes by a little every frame, for long: does it end, when, and what its promises say. */
export async function N_DRIFT() {
    const out = {}
    const hs = hush()
    const springs = { linear: linear(0.4), ease: ani.curve({ duration: 0.4, ease: 'inOut' }), spring: ani.spring({ duration: 0.5, bounce: 0.3 }) }
    for (const [tn, transition] of Object.entries(springs)) for (const [from, to] of [[600, 20], [600, 0.5], [600, 0], [20, 600], [400, 8]]) for (const step of [0.05, 0.3, 0.9]) {
        const mc = createManualClock()
        const g = createLayoutGroup({ clock: mc.clock, transition, reducedMotion: 'ignore' })
        const el = make(`position:absolute;left:20px;top:20px;width:${from}px;height:60px`)
        const kid = make('width:50%;height:30px', el)
        g.add(el); g.add(kid)
        void g.update(() => {})
        mc.frame(16)
        const ends = {}
        const count = (p) => void p.then((r) => { const s = r?.status ?? String(r); ends[s] = (ends[s] ?? 0) + 1 })
        count(g.update(() => { el.style.width = `${to}px` }))
        let most = 0, kidMost = 0, last = from
        for (let i = 1; i <= 120; i++) {
            const a = rect(el), ka = rect(kid)
            const goal = Math.max(0, to + (i % 2 ? step : 0))
            count(g.update(() => { el.style.width = `${goal}px` }))
            const b = rect(el), kb = rect(kid)
            most = Math.max(most, ...a.map((v, j) => Math.abs(v - b[j])))
            kidMost = Math.max(kidMost, ...ka.map((v, j) => Math.abs(v - kb[j])))
            mc.frame(16)
            last = rect(el)[2]
        }
        let n = 0
        const at120 = last
        for (; n < 400 && (g.stats.tracks || mc.pending); n++) mc.frame(16)
        await sleep(0)
        out[`${tn} ${from}-${to} ±${step}`] = [r1(most), r1(kidMost), `at 120 frames ${at120}`, `more ${n}`, g.stats.tracks, JSON.stringify(ends)].join(' | ')
        g.dispose(); el.remove()
    }
    hs.restore()
    say(`\n${Object.entries(out).map(([k, v]) => `  ${k}: ${v}`).join('\n')}`)
}
/** Random small changes of goals under flying boxes, also nested, crossfading, held: nothing jumps, all ends. */
export async function N_MODEL() {
    const hs = hush()
    const bad = []
    const hist = {}
    let worst = 0
    let flushes = 0
    for (const engine of ['waapi']) for (let seed = 1; seed <= 350; seed++) {
        if (engine === 'waapi' && seed > 40) break
        const r = rng(seed)
        const int = (a, b) => a + Math.floor(r() * (b - a + 1))
        const pick = (l) => l[int(0, l.length - 1)]
        const mc = createManualClock()
        const g = createLayoutGroup({ ...(engine === 'waapi' ? { engine } : { clock: mc.clock }), transition: pick([linear(0.4), ani.spring({ duration: 0.45, bounce: 0.25 })]), reducedMotion: 'ignore' })
        const root = make('position:absolute;left:30px;top:30px;width:800px;height:600px')
        const outer = make('position:relative;width:600px;height:300px', root)
        const inner = make(`position:absolute;left:10%;top:10%;width:${pick(['60%', '50px', '90%'])};height:50%`, outer)
        const side = make('width:40%;height:80px', root)
        const parts = engine === 'waapi' ? [outer, side] : [outer, inner, side]
        outer.style.transformOrigin = pick(['50% 50%', '0 0', '100% 20%'])
        for (const e of parts) g.add(e, engine === 'waapi' ? { layout: 'position' } : {})
        void g.update(() => {})
        mc.frame(16)
        const log = []
        const run = (what, op) => {
            const was = parts.map(rect)
            op()
            flushes++
            const now = parts.map(rect)
            now.forEach((b, i) => { const at = (q) => { const [ox, oy] = parts[i] === outer ? outer.style.transformOrigin.split(' ').map((v) => Number.parseFloat(v) / 100) : [0.5, 0.5]; return [q[0] + ox * q[2], q[1] + oy * q[3]] }; const off = Math.max(...at(b).map((v, j) => Math.abs(v - at(was[i])[j]))); worst = Math.max(worst, off); const big = Math.max(now[i][2] / was[i][2], was[i][2] / now[i][2], now[i][3] / was[i][3], was[i][3] / now[i][3]); if (off > 1.5) bad.push(`${engine} #${seed} ${log.slice(-6).join('; ')}: part ${i} x${Math.round(big)} ${was[i]} -> ${now[i]}`) })
        }
        const open = []
        for (let k = 0; k < 14; k++) {
            const e = pick(parts)
            const side = pick(['width', 'height'])
            const m = int(0, 5)
            const v = m < 2 ? `${pick([20, 60, 300, 600])}px` : m < 4 ? `calc(${e.style[side]} + ${pick([0.2, 0.6, 0.9, -0.4, -0.9])}px)` : `${pick([800, 798.5, 790, 801])}px`
            const on = m < 4 ? e : root
            log.push(`${parts.indexOf(on)}.${side}=${v}`)
            run('', () => open.push(g.update(() => { on.style[side] = v })))
            const n = pick([0, 1, 1, 2, 4])
            log.push(`${n}f`)
            if (engine === 'waapi') { if (n) await raf() } else mc.frames(n)
        }
        let got = 0
        for (const p of open) void p.then((x) => { got++; const s = x?.status ?? String(x); hist[s] = (hist[s] ?? 0) + 1 })
        if (engine === 'waapi') await sleep(900)
        else { let n = 0; for (; n < 300 && (g.stats.tracks || mc.pending); n++) mc.frame(16); if (n === 300) bad.push(`#${seed} no end`) }
        await sleep(0)
        if (engine !== 'waapi' && got !== open.length) bad.push(`#${seed} ${open.length - got} promises open`)
        const drawn = parts.map(rect)
        g.dispose()
        parts.forEach((e, i) => { const t = rect(e); if (Math.max(...t.map((v, j) => Math.abs(v - drawn[i][j]))) > 0.1) bad.push(`${engine} #${seed} end ${i} ${drawn[i]} not ${t}`) })
        root.remove()
    }
    hs.restore()
    say(`flushes ${flushes} worst ${worst} ${JSON.stringify(hist)} bad ${bad.length}\n    ${bad.slice(0, 25).join('\n    ')}`)
}
/** An integer with words around it, and what else takes one: what is written on the way, and whether the browser takes it. */
export async function I_STEPS() {
    const out = {}
    const P = 'p'
    for (const [name, [style, from, to]] of Object.entries({
        'order -': [{ order: ani.css`-${P}` }, 2, 9], 'order calc': [{ order: ani.css`calc(${P} * 2)` }, 2, 9], 'zIndex -': [{ zIndex: ani.css`-${P}` }, 2, 9],
        'gridRowStart span': [{ gridRowStart: ani.css`span ${P}` }, 2, 5], 'gridRowStart': [{ gridRowStart: ani.css`${P}` }, 2, 5], 'columnCount': [{ columnCount: ani.css`${P}` }, 1, 6], 'columns': [{ columns: ani.css`${P} auto` }, 1, 6],
        'gridArea': [{ gridArea: ani.css`${P} / 1` }, 1, 6], 'gridRow': [{ gridRow: ani.css`${P} / span 2` }, 1, 6], 'WebkitLineClamp': [{ webkitLineClamp: ani.css`${P}` }, 1, 6], 'orphans': [{ orphans: ani.css`${P}` }, 1, 6], 'tabSize': [{ tabSize: ani.css`${P}` }, 1, 6],
        'fontWeight': [{ fontWeight: ani.css`${P}` }, 100, 900], 'flex': [{ flex: ani.css`${P} 1 0px` }, 0, 2], 'hyphens chars': [{ hyphenateLimitChars: ani.css`${P}` }, 1, 9],
    })) for (const engine of [undefined, ani.browser]) {
        const el = make('width:100px;position:relative')
        const k = `${name} ${engine ? 'browser' : 'default'}`
        try {
            const v = ani.value({ p: from }, { ...(engine && { engine }), reducedMotion: 'ignore' })
            v.bind(el, ani.style(style))
            const run = v.to({ p: to }, linear(0.25))
            const read = Object.keys(style)[0] === 'gridArea' ? 'gridRowStart' : Object.keys(style)[0] === 'gridRow' ? 'gridRowStart' : Object.keys(style)[0] === 'columns' ? 'columnCount' : Object.keys(style)[0]
            const seen = []
            for (let i = 0; i < 6; i++) { await sleep(40); seen.push(`${r1(v.value.p)}:${getComputedStyle(el)[read]}`) }
            await run.finished
            await raf()
            out[k] = [...seen, `end ${getComputedStyle(el)[read]}`].join(' ')
            v.dispose()
        } catch (e) { out[k] = e.message.slice(0, 120) }
        el.remove()
    }
    say(`\n${Object.entries(out).map(([k, v]) => `  ${k}: ${v}`).join('\n')}`)
}
/** Solid: several leave at once, twice in one task, the list moved by hand between. */
export async function U_SOLID() {
    const { presencePage } = await import('./judge_solid')
    const hs = hush()
    const bad = []
    for (let seed = 1; seed < 150; seed++) {
        const r = rng(seed)
        const mc = createManualClock()
        const host = make('position:absolute;left:10px;top:10px;width:200px')
        const ids = Array.from({ length: 8 }, (_, i) => `s${i}`)
        const p = presencePage(mc.clock, 'popLayout', host, ids, [], r() < 0.5)
        await sleep(0)
        let shown = [...ids]
        for (let t = 0; t < 3; t++) {
            const gone = shown.filter(() => r() < 0.4)
            shown = shown.filter((x) => !gone.includes(x))
            const was = gone.map((id) => [id, rect(host.querySelector(`[data-id=${id}]`))])
            p.show(shown)
            for (const [id, a] of was) { const b = rect(host.querySelector(`[data-id=${id}]`)); if (Math.max(...a.map((v, i) => Math.abs(v - b[i]))) > 0.7) bad.push(`#${seed} t${t} ${id} ${a} -> ${b}`) }
            if (r() < 0.5) host.style.left = `${Math.round(r() * 90)}px`
            if (r() < 0.5) host.firstChild.style.paddingTop = `${Math.round(r() * 30)}px`
            if (r() < 0.3) await sleep(0)
        }
        p.dispose(); host.remove()
    }
    hs.restore()
    say(`solid bad ${bad.length} ${bad.slice(0, 12).join('\n   ')}`)
}
/** The author's own longhands beside the shorthands of popLayout, and the reverse: what is left of them once an exit is turned back. */
export async function L_LONG() {
    const out = {}
    const hs = hush()
    for (const [name, css] of Object.entries({
        'margin-bottom': { marginBottom: 8 }, 'margin-top, left': { marginTop: 5, marginLeft: 9 }, 'margin shorthand': { margin: '0 0 8px' },
        'margin-inline': { marginInlineStart: 12 }, inset: { position: 'relative', inset: '3px auto auto 14px' }, 'transition longhands': { transitionProperty: 'background-color', transitionDuration: '300ms' }, 'plain transition': { transition: 'background-color 300ms' },
    })) for (const mode of ['sync', 'popLayout']) {
        const host = make('position:absolute;left:10px;top:10px;width:400px')
        const p = page(host, mode, ['a', 'b', 'c'], { css: () => ({ height: 20, ...css }) })
        await raf()
        const b = host.querySelector('[data-id=b]')
        const c = host.querySelector('[data-id=c]')
        const style = b.getAttribute('style')
        const was = [rect(b).join(), rect(c).join()]
        p.show(['a', 'c'])
        p.mc.frame(16)
        p.show(['a', 'b', 'c'])
        for (let i = 0; i < 20; i++) { p.mc.frame(16); await sleep(0) }
        const now = [rect(b).join(), rect(c).join()]
        out[`${name} ${mode}`] = b.getAttribute('style') === style && was.join() === now.join() ? 'same' : { style, left: b.getAttribute('style'), was, now }
        p.end(); host.remove()
    }
    hs.restore()
    say(out)
}

/** What of N3 is left: paused by a rule, in a shadow tree, its own rate; and a transition of such a rule on its way. */
export async function U_LEFT() {
    const out = {}
    const hs = hush()
    const s = sheetOf(`
      @keyframes ux { from { translate: 0px } to { translate: 1000px } }
      .w1 > :last-child { animation: ux 4s linear infinite } .w1.hover > * { animation-play-state: paused }
      .w2 > :last-child .host::part(p) { animation: ux 4s linear }
      .w3 > :last-child { --go: ux }
      .w4 > :last-child { animation: ux 8s linear }
      .w5 > * { transition: translate 1s linear } .w5 > :last-child { translate: 300px 0 }
      .w6 > * { transition: translate 1s ease-in-out } .w6 > :last-child { translate: 300px 0 }
      .w7 > * { transition: translate 400ms linear 400ms } .w7 > :last-child { translate: 300px 0 }`)
    const kid = (id) => h('div', { className: 'host', ref: (e) => { if (e && !e.shadowRoot) e.attachShadow({ mode: 'open' }).innerHTML = '<p part="p" style="animation: 4s linear var(--go, none)">p</p>' } })
    const kidPart = (id) => h('div', { className: 'host', ref: (e) => { if (e && !e.shadowRoot) e.attachShadow({ mode: 'open' }).innerHTML = '<p part="p">p</p>' } })
    for (let n = 1; n <= 7; n++) for (const mode of ['sync', 'popLayout']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        const ids = ['a', 'b', 'c', 'd']
        const p = page(host, mode, n >= 5 ? [...ids, 'e'] : ids, { css: { height: 20 }, kid: n === 2 ? kidPart : n === 3 ? kid : undefined, wrap: (k) => h('div', { className: `w${n}`, style: { position: 'relative' } }, k) })
        const list = host.firstChild
        const d = host.querySelector('[data-id=d]')
        const told = []
        for (const t of ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel']) list.addEventListener(t, (e) => told.push(`${t} ${e.target.dataset?.id} ${r1(e.elapsedTime)}`))
        await raf()
        await raf()
        const seen = () => { const q = n === 2 || n === 3 ? d.querySelector('.host').shadowRoot.querySelector('p') : d; return [rect(q)[0], q.getAnimations().map((a) => `${a.playState} ${Math.round(a.currentTime)} x${a.playbackRate}`).join()].join(' ') }
        if (n >= 5) { p.show(ids); for (let i = 0; i < 12; i++) { p.mc.frame(16); await sleep(0) } }
        if (n === 4) d.getAnimations()[0].playbackRate = 0.25
        await sleep(n === 7 ? 200 : 450)
        if (n === 1) { list.classList.add('hover'); await sleep(50) }
        const row = [`at the change ${seen()}`]
        const kids = list.children.length
        p.show(['a', 'c', 'd'])
        row.push(`after it ${seen()}`)
        if (n === 1) list.classList.remove('hover')
        for (let i = 0; i < 5; i++) { await sleep(150); row.push(seen()) }
        out[`w${n} ${mode}`] = { row, told, kids }
        p.end(); host.remove()
    }
    s.remove()
    hs.restore()
    say(`\n${Object.entries(out).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`).join('\n')}`)
}
/** Many lists, one leaves in each, on a page with many CSS animations. */
export async function U_LOAD() {
    const out = {}
    const hs = hush()
    const s = sheetOf('@keyframes ux { from { opacity: 0.2 } to { opacity: 1 } } .busy { animation: ux 2s linear infinite }')
    for (const busy of [0, 300]) for (const lists of [1, 50, 200]) for (const mode of ['sync', 'popLayout']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        for (let i = 0; i < busy; i++) make('width:3px;height:1px', host).className = 'busy'
        const mc = createManualClock()
        let set
        const Row = ({ id }) => { const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(0.1)) }, { clock: mc.clock }); return h('div', { ref: p.ref, style: { height: 10, ...p.style } }, id) }
        const App = () => { const [ids, go] = useState(['a', 'b', 'c']); set = go; return Array.from({ length: lists }, (_, i) => h('div', { key: i, style: { position: 'relative' } }, h(AnimatePresence, { mode, initial: false }, ids.map((id) => h(Row, { key: id, id }))))) }
        const box = make('', host)
        const root = createRoot(box)
        flushSync(() => root.render(h(App)))
        await raf(); await raf()
        const t = performance.now()
        flushSync(() => set(['a', 'c']))
        document.body.offsetHeight
        out[`${lists} lists, ${busy} animations, ${mode}`] = r1(performance.now() - t)
        flushSync(() => root.unmount())
        host.remove()
        await raf()
    }
    s.remove()
    hs.restore()
    say(out)
}
/** Solid, with `transition: all` in the sheet: lifted out, turned back. */
export async function L_SOLID() {
    const { presencePage } = await import('./judge_solid')
    const hs = hush()
    const out = {}
    const s = sheetOf('.sx [data-id] { transition: all 400ms linear; margin: 12px 0 0 9px; padding: 7px; width: 50% }')
    for (const look of [false, true]) for (const pause of [0, 3]) for (const group of [false, true]) {
        globalThis.JLOOK = look ? 1 : 0
        const mc = createManualClock()
        const host = make('position:absolute;left:10px;top:10px;width:300px')
        host.className = 'sx'
        const p = presencePage(mc.clock, 'popLayout', host, ['a', 'b', 'c'], [], group)
        await raf(); await raf(); await sleep(450)
        const b = host.querySelector('[data-id=b]')
        const was = rect(b)
        p.show(['a', 'c'])
        await Promise.resolve(); await Promise.resolve()
        const lifted = rect(b)
        for (let i = 0; i < pause; i++) { mc.frame(16); await raf() }
        const b0 = rect(b)
        p.show(['a', 'b', 'c'])
        await Promise.resolve(); await Promise.resolve()
        const b1 = rect(b)
        await raf()
        out[`look ${look}, pause ${pause}, group ${group}`] = [was, lifted, b0, b1, rect(b)].map((x) => x.join()).join(' | ')
        p.dispose(); host.remove()
    }
    globalThis.JLOOK = 0
    s.remove()
    hs.restore()
    say(`\n${Object.entries(out).map(([k, v]) => `  ${k}: ${v}`).join('\n')}`)
}

/** Solid: the page's own longhands once an exit is turned back. */
export async function L_LONG_SOLID() {
    const { presencePage } = await import('./judge_solid')
    const hs = hush()
    const out = {}
    for (const look of [1, 0]) for (const mode of ['sync', 'popLayout']) {
        globalThis.JLOOK = look
        globalThis.JLONG = { 'margin-bottom': '8px' }
        const mc = createManualClock()
        const host = make('position:absolute;left:10px;top:10px;width:300px')
        const p = presencePage(mc.clock, mode, host, ['a', 'b', 'c'], [], false)
        await raf()
        const b = host.querySelector('[data-id=b]'), c = host.querySelector('[data-id=c]')
        const was = [b.getAttribute('style'), rect(c).join()]
        p.show(['a', 'c'])
        mc.frame(16); await sleep(0)
        p.show(['a', 'b', 'c'])
        for (let i = 0; i < 20; i++) { mc.frame(16); await sleep(0) }
        out[`look ${look} ${mode}`] = [was, [b.getAttribute('style'), rect(c).join(), b === host.querySelector('[data-id=b]')]]
        p.dispose(); host.remove()
    }
    globalThis.JLOOK = 0
    globalThis.JLONG = undefined
    hs.restore()
    say(out)
}
