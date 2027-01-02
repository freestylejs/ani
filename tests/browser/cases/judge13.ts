// @ts-nocheck temporary audit probes (rehearsal/judge), third audit: gestures with layout, sessions, disposal, hydration
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { Pan } from '@freestylejs/ani-gesture'
import { createLayoutGroup, createPresence } from '@freestylejs/ani-layout'
import { usePan } from '@freestylejs/ani-react/gesture'
import { AnimatePresence, LayoutGroup, useLayout, useLayoutDrive, useLayoutGroup, usePresence } from '@freestylejs/ani-react/layout'
import { createElement as h, StrictMode, useCallback, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server.browser'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { G_MODEL: 90000, L_SESSION: 90000, D_DISPOSE: 60000, W_MODEL: 90000, Y_HYDRATE: 30000 }

const fire = (el, type, id, x, y, more = {}) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: id, pointerType: 'touch', isPrimary: id === 1, clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' || type === 'pointercancel' ? 0 : 1, ...more }))

/** The card of the docs, in a list that changes while fingers come and go. */
export async function G_MODEL() {
    const bad = []
    const hs = hush()
    const errors = []
    const ce = console.error
    console.error = (...a) => errors.push(a.map(String).join(' ').slice(0, 200))
    const onError = (e) => errors.push(`uncaught ${e.message}`)
    addEventListener('error', onError)
    let ended = 0
    for (let seed = 1; seed < 320; seed++) {
        const r = rng(seed)
        const int = (a, b) => Math.floor(a + r() * (b - a + 1))
        const pick = (a) => a[int(0, a.length - 1)]
        const mc = createManualClock()
        const strict = r() < 0.4
        const results = []
        const held = new Map()
        function Card({ id, wide }) {
            const drive = useLayoutDrive()
            const card = useRef(null)
            const hold = useRef(null)
            const giveBack = () => { if (hold.current) results.push(hold.current.cancel()); held.delete(id) }
            const pan = usePan({
                onPress: () => { try { hold.current = drive.take(card.current); held.set(id, { h: hold.current, at: rect(card.current), by: { x: 0, y: 0 } }) } catch (e) { hold.current = null; if (!/held/.test(e.message)) errors.push(e.message) } },
                onChange: (e) => { hold.current?.move(e.translation); const x = held.get(id); if (x) x.by = e.translation },
                onEnd: (e) => { if (hold.current) results.push(hold.current.release(e.velocity)); held.delete(id) },
                onCancel: giveBack,
                onFail: giveBack,
            })
            const attach = useCallback((el) => { card.current = el; pan.attach(el) }, [pan])
            return h('div', { ref: useLayout({ ref: attach }), 'data-id': id, style: { height: wide ? 60 : 30.4, width: '50%' } }, h(Inner))
        }
        function Inner() { return h('i', { ref: useLayout(), style: { display: 'block', width: '40%', height: 10 } }) }
        let set
        let group
        function App() {
            const [s, go] = useState({ ids: ['a', 'b', 'c', 'd'], wide: null, pad: 0 })
            set = go
            group = useLayoutGroup?.()
            return h('div', { style: { paddingTop: s.pad, width: '100%' } }, s.ids.map((id) => h(Card, { key: id, id, wide: s.wide === id })))
        }
        const host = make('position:absolute;left:10px;top:10px;width:301px')
        const root = createRoot(host)
        const spring = ani.spring({ duration: 0.3, bounce: 0.2 })
        const tree = () => h(LayoutGroup, { clock: mc.clock, transition: spring, reducedMotion: 'ignore' }, h(App))
        flushSync(() => root.render(strict ? h(StrictMode, null, tree()) : tree()))
        await Promise.resolve()
        mc.frame(16)
        const log = [`strict=${strict}`]
        const off = []
        const fingers = new Map()
        let next = 1
        const els = () => Array.from(host.querySelectorAll('[data-id]'))
        for (let s = 0; s < 16 && off.length === 0; s++) {
            const k = r()
            if (k < 0.3 && fingers.size < 3) {
                const el = pick(els())
                if (!el) continue
                const b = rect(el)
                const f = { id: next++, el, x: b[0] + 5, y: b[1] + 5 }
                fingers.set(f.id, f)
                log.push(`#${s} down ${f.id} on ${el.dataset.id}`)
                fire(el, 'pointerdown', f.id, f.x, f.y)
            } else if (k < 0.55 && fingers.size) {
                const f = pick([...fingers.values()])
                const n = int(1, 4)
                log.push(`#${s} move ${f.id} x${n}`)
                for (let i = 0; i < n; i++) {
                    f.x += int(-40, 40); f.y += int(-40, 40)
                    fire(f.el.isConnected ? f.el : document.body, 'pointermove', f.id, f.x, f.y)
                    await sleep(2)
                    mc.frame(16)
                }
                for (const [id, x] of held) {
                    if (x.h.state !== 'held' || !x.by) continue
                    const el = host.querySelector(`[data-id=${id}]`)
                    if (!el) continue
                    const now = rect(el)
                    const dx = now[0] + now[2] / 2 - x.at[0] - x.at[2] / 2 - x.by.x
                    const dy = now[1] + now[3] / 2 - x.at[1] - x.at[3] / 2 - x.by.y
                    if (Math.abs(dx) > 1.2 || Math.abs(dy) > 1.2) off.push(`#${s} held ${id} is off the finger by ${r1(dx)},${r1(dy)}`)
                }
            } else if (k < 0.72 && fingers.size) {
                const f = pick([...fingers.values()])
                const how = pick(['pointerup', 'pointerup', 'pointercancel', 'lostpointercapture'])
                log.push(`#${s} ${how} ${f.id}`)
                fire(f.el.isConnected ? f.el : document.body, how, f.id, f.x, f.y)
                if (how === 'lostpointercapture') fire(f.el.isConnected ? f.el : document.body, 'pointerup', f.id, f.x, f.y)
                fingers.delete(f.id)
            } else {
                const was = new Map(els().map((e) => [e, rect(e)]))
                const ids = ['a', 'b', 'c', 'd', 'e'].filter(() => r() < 0.85).sort(() => r() - 0.5)
                const to = pick([{ ids }, { wide: pick(['a', 'b', 'c', null]) }, { pad: int(0, 50) + 0.3 }])
                log.push(`#${s} ${JSON.stringify(to)}`)
                flushSync(() => set((x) => ({ ...x, ...to })))
                await Promise.resolve()
                await sleep(0)
                for (const [e, b] of was) if (e.isConnected) { const now = rect(e); if (now.some((x, i) => Math.abs(x - b[i]) > 1.2)) off.push(`#${s} ${e.dataset.id} ${b} -> ${now}`) }
                // one that went takes its finger along
                for (const [id, x] of held) if (!host.querySelector(`[data-id=${id}]`)) { held.delete(id); void x }
            }
            for (let f = int(0, 6); f > 0; f--) mc.frame(16)
        }
        for (const f of fingers.values()) fire(f.el.isConnected ? f.el : document.body, pick(['pointerup', 'pointercancel']), f.id, f.x, f.y)
        for (let i = 0; i < 200; i++) mc.frame(16)
        let got = 0
        for (const p of results) void p.then(() => got++)
        await sleep(0)
        ended += got
        if (got !== results.length) off.push(`${results.length - got} of ${results.length} holds never end`)
        if (mc.pending) off.push('the clock still runs')
        for (const e of host.querySelectorAll('div[data-id],i')) if (/translate|scale|will-change/.test(e.getAttribute('style'))) off.push(`style left ${e.getAttribute('style')}`)
        flushSync(() => root.unmount())
        host.remove()
        if (errors.length) off.push(...errors.splice(0))
        if (off.length) bad.push({ seed, off, log })
    }
    removeEventListener('error', onError)
    console.error = ce
    hs.restore()
    say(`gesture bad ${bad.length} [${bad.map((b) => b.seed)}] ended ${ended} warned ${JSON.stringify([...new Set(hs.said.map((x) => x.slice(0, 90)))].slice(0, 5))}\n    ${bad.slice(0, 6).map((b) => `#${b.seed} ${b.off.slice(0, 3).join(' ;; ')}\n        ${b.log.join('\n        ')}`).join('\n    ')}`)
}

/** What a page has more of after many mounts, takes, flushes and handoffs. */
export async function L_SESSION() {
    const hs = hush()
    const live = new Map()
    const proto = EventTarget.prototype
    const { addEventListener: add, removeEventListener: remove } = proto
    const key = (t, l, o) => `${t}|${typeof o === 'object' ? Boolean(o?.capture) : Boolean(o)}`
    const wm = new WeakMap()
    let listeners = 0
    const kinds = {}
    proto.addEventListener = function (t, l, o) {
        if (l && this !== window.__none) { const m = wm.get(this) ?? wm.set(this, new Map()).get(this); const s = m.get(l) ?? m.set(l, new Set()).get(l); const k = key(t, l, o); if (!s.has(k)) { s.add(k); listeners++; kinds[t] = (kinds[t] ?? 0) + 1 } }
        return add.call(this, t, l, o)
    }
    proto.removeEventListener = function (t, l, o) {
        const s = wm.get(this)?.get(l); const k = key(t, l, o)
        if (s?.delete(k)) { listeners--; kinds[t]-- }
        return remove.call(this, t, l, o)
    }
    let observers = 0
    const wrap = (name) => {
        const Was = window[name]
        window[name] = class extends Was { constructor(...a) { super(...a); this.n = 0 } observe(...a) { if (!this.on) { this.on = true; observers++ } return super.observe(...a) } disconnect() { if (this.on) { this.on = false; observers-- } return super.disconnect() } }
        return () => (window[name] = Was)
    }
    const back = ['MutationObserver', 'ResizeObserver', 'IntersectionObserver'].map(wrap)
    let asked = 0
    const rafOf = window.requestAnimationFrame
    window.requestAnimationFrame = (f) => { asked++; return rafOf(f) }
    const rows = []
    const spring = ani.spring({ duration: 0.08, bounce: 0.1 })
    const once = async (n) => {
        const host = make('position:absolute;left:0;top:0;width:300px')
        function Row({ id }) {
            const p = usePresence({ enter: ani.to({ opacity: 1 }, spring), exit: ani.to({ opacity: 0 }, spring) })
            const pan = usePan({})
            return h('div', { ref: useLayout({ ref: useCallback((e) => { p.ref(e); pan.attach(e) }, [pan, p.ref]), layoutId: `x${id}` }), 'data-id': id, style: { height: 20, ...p.style } })
        }
        let set
        function App() { const [ids, go] = useState(['a', 'b', 'c']); set = go; return h(AnimatePresence, { mode: ['sync', 'popLayout', 'wait'][n % 3] }, ids.map((id) => h(Row, { key: id, id }))) }
        const root = createRoot(host)
        flushSync(() => root.render(n % 2 ? h(StrictMode, null, h(LayoutGroup, { transition: spring }, h(App))) : h(App)))
        flushSync(() => set(['c', 'a', `k${n}`]))
        await raf()
        flushSync(() => set([`k${n}`, 'b']))
        await raf()
        // the plain engine, with a hold and a handoff
        const g = createLayoutGroup({ transition: spring })
        const a = make('position:absolute;left:10px;top:200px;width:50px;height:50px')
        const drop = g.add(a, { layoutId: 'z' })
        const hold = g.take(a)
        hold.move({ x: 40, y: 10 })
        await raf()
        void hold.release({ x: 200, y: 0 })
        if (n % 4 === 1) await raf()
        let b
        void g.update(() => { drop(); a.remove(); b = make('position:absolute;left:100px;top:300px;width:90px;height:50px'); g.add(b, { layoutId: 'z' }) })
        const pr = createPresence(b, { enter: { opacity: 1 }, exit: { opacity: 0 } })
        if (n % 3 === 0) await raf()
        void pr.exit()
        pr.dispose()
        g.dispose()
        b.remove()
        if (n % 5) await raf()
        flushSync(() => root.unmount())
        host.remove()
    }
    const warm = async (m) => { for (let n = 0; n < m; n++) await once(n) }
    const count = async () => {
        await sleep(300)
        const before = asked
        await sleep(200)
        return { listeners, observers, nodes: document.querySelectorAll('*').length, animations: document.getAnimations().length, framesAtRest: asked - before, kinds: JSON.stringify(Object.fromEntries(Object.entries(kinds).filter(([, v]) => v > 0))) }
    }
    await warm(12)
    rows.push(await count())
    await warm(150)
    rows.push(await count())
    await warm(150)
    rows.push(await count())
    proto.addEventListener = add
    proto.removeEventListener = remove
    window.requestAnimationFrame = rafOf
    for (const f of back) f()
    hs.restore()
    say({ rows, warned: [...new Set(hs.said.map((x) => x.slice(0, 100)))].slice(0, 4), styles: [document.documentElement.getAttribute('style'), document.body.getAttribute('style'), document.adoptedStyleSheets?.length, document.head.children.length] })
}

/** Disposed, removed or finished at any time: nothing of it stays, every promise ends. */
export async function D_DISPOSE() {
    const bad = []
    const hs = hush()
    const ends = {}
    for (let seed = 1; seed < 900; seed++) {
        const r = rng(seed)
        const int = (a, b) => Math.floor(a + r() * (b - a + 1))
        const pick = (a) => a[int(0, a.length - 1)]
        const mc = createManualClock()
        const transition = r() < 0.5 ? ani.spring({ duration: 0.4, bounce: 0.2 }) : ani.curve({ duration: 0.4, ease: 'inOut', delay: r() < 0.3 ? 0.1 : 0 })
        const g = createLayoutGroup({ clock: mc.clock, transition, reducedMotion: 'ignore' })
        const host = make('position:absolute;left:5.3px;top:7px;width:400px;display:flex;flex-wrap:wrap')
        const els = []
        const own = new Map()
        const add = (parent, css, opts) => { const e = make(css, parent); own.set(e, e.getAttribute('style')); e.drop = g.add(e, opts); els.push(e); return e }
        for (let i = 0; i < 3; i++) { const e = add(host, `width:${int(40, 180)}px;height:${int(30, 90)}px;${r() < 0.3 ? 'translate:3px 4px;' : ''}${r() < 0.3 ? 'border-radius:9px;' : ''}${r() < 0.2 ? 'opacity:0.8;' : ''}`, { layoutId: `i${i}`, radius: r() < 0.5, promote: r() < 0.3 }); add(e, 'width:50%;height:12px', {}) }
        void g.update(() => {})
        mc.frame(16)
        const open = []
        const log = []
        const exits = []
        let lead
        for (let s = int(1, 6); s > 0; s--) {
            const k = r()
            const e = pick(els.filter((x) => x.isConnected))
            if (k < 0.3) { const w = int(40, 200); log.push(`w ${els.indexOf(e)}`); open.push(g.update(() => { e.style.width = `${w}px`; own.set(e, null) })) }
            else if (k < 0.5) { log.push(`order`); open.push(g.update(() => host.prepend(pick(els.filter((x) => x.parentElement === host))))) }
            else if (k < 0.7) { log.push(`take ${els.indexOf(e)}`); try { const t = g.take(e); t.move({ x: int(-50, 50), y: 9 }); mc.frames(int(0, 3)); if (r() < 0.6) open.push(t.release({ x: 300, y: 0 })); else open.push({ then: (f) => t.cancel().then(f) }) } catch (x) { if (!/held|follower|not registered/.test(x.message)) bad.push({ seed, off: [x.message], log }) } }
            else if (k < 0.85 && !lead) { const from = els[0]; if (!from.isConnected) continue; log.push('crossfade'); const pr = createPresence(from, { enter: { scale: 1 }, exit: { scale: 1 } }, { clock: mc.clock }); exits.push(pr); open.push(pr.exit()); open.push(g.update(() => { lead = add(host, 'width:150px;height:80px', { layoutId: 'i0' }) })) }
            else { log.push('mode'); if (r() < 0.5) { g.finish(); log.push('finish') } else { e.drop(); log.push(`drop ${els.indexOf(e)}`) } }
            mc.frames(int(0, 9))
        }
        const how = pick(['dispose', 'dispose', 'drop', 'remove'])
        log.push(how)
        if (how === 'dispose') g.dispose()
        else for (const e of els) { e.drop(); if (how === 'remove') e.remove() }
        for (const p of exits) p.dispose()
        mc.frames(3)
        let got = 0
        for (const p of open) void p.then((x) => { got++; const k = typeof x === 'string' ? x : x?.status; ends[k] = (ends[k] ?? 0) + 1 })
        await sleep(0)
        const off = []
        if (got !== open.length) off.push(`${open.length - got} of ${open.length} open`)
        if (mc.pending) off.push('a frame asked for')
        for (const e of els) { const st = (e.getAttribute('style') ?? '').replace(/ transform: scale\(1\);/, ''); const mine = own.get(e); if (mine !== null ? st !== mine : /scale:|will-change|important/.test(st)) off.push(`style ${els.indexOf(e)}: ${st} not ${mine}`); if (e.inert) off.push('inert left') }
        if (g.stats.tracks || g.stats.holds) off.push(`left ${g.stats.tracks} ${g.stats.holds}`)
        const before = els.map((e) => e.getAttribute('style'))
        mc.frames(80)
        els.forEach((e, i) => { if (e.getAttribute('style') !== before[i]) off.push(`later ${i}: ${e.getAttribute('style')}`) })
        g.dispose()
        els.forEach((e, i) => { if (/important|will-change/.test(e.getAttribute('style'))) off.push(`after dispose ${i}: ${e.getAttribute('style')}`) })
        host.remove()
        if (off.length) bad.push({ seed, off, log })
    }
    hs.restore()
    say(`dispose bad ${bad.length} ${JSON.stringify(ends)}\n    ${bad.slice(0, 8).map((b) => `#${b.seed} ${b.off.slice(0, 3).join(' ;; ')} | ${b.log.join(', ')}`).join('\n    ')}`)
}

/** React: markup of the server, taken over by the page. */
export async function Y_HYDRATE() {
    const rows = []
    const hs = hush()
    const ce = console.error
    const errs = []
    console.error = (...a) => errs.push(a.map(String).join(' ').slice(0, 300))
    for (const strict of [false, true]) for (const initial of [false, true]) for (const mode of ['sync', 'popLayout', 'wait']) for (const early of [false, true]) {
        const mc = createManualClock()
        function Row({ id }) {
            const p = usePresence({ enter: ani.to({ opacity: 1, translateY: 0 }, linear(0.1)), exit: ani.to({ opacity: 0, translateY: 20 }, linear(0.1)) }, { clock: mc.clock })
            return h('div', { 'data-id': id, ref: useLayout({ ref: p.ref, layoutId: `r${id}` }), style: { height: 20, ...p.style } }, id)
        }
        let set
        function App() { const [ids, go] = useState(mode === 'wait' ? ['a'] : ['a', 'b']); set = go; return h(LayoutGroup, { clock: mc.clock, transition: linear(0.1) }, h('div', { style: { position: 'relative' } }, h(AnimatePresence, { mode, initial }, ids.map((id) => h(Row, { key: id, id }))))) }
        const tree = () => (strict ? h(StrictMode, null, h(App)) : h(App))
        const host = make('position:absolute;left:10px;top:10px;width:200px')
        errs.length = 0
        const html = renderToString(tree())
        host.innerHTML = html
        const was = host.querySelector('[data-id]')
        let root
        flushSync(() => { root = hydrateRoot(host, tree(), { onRecoverableError: (e) => errs.push(`recover ${e.message.slice(0, 200)}`) }) })
        await sleep(20)
        const kept = host.querySelector('[data-id]') === was
        if (!early) mc.frames(20)
        await sleep(0)
        const mid = Array.from(host.querySelectorAll('[data-id]')).map((e) => e.getAttribute('style'))
        flushSync(() => set(['c']))
        await sleep(0)
        for (let i = 0; i < 40; i++) { mc.frame(16); await sleep(0) }
        const end = Array.from(host.querySelectorAll('[data-id]')).map((e) => `${e.dataset.id}[${e.getAttribute('style')}]`).join()
        if (!kept || errs.length || end !== 'c[height: 20px;]' || mc.pending) rows.push({ strict, initial, mode, early, kept, errs: [...errs], end, html, mid, pending: mc.pending })
        flushSync(() => root.unmount())
        host.remove()
    }
    console.error = ce
    hs.restore()
    say({ bad: rows.length, rows: rows.slice(0, 5), warned: hs.said.slice(0, 3) })
}

/** The browser's layout engine, retargeted at any time; each rect is asked for with the animations set to the time they have. */
export async function W_MODEL() {
    const bad = []
    const hs = hush()
    let checked = 0
    const how = (e) => e.getAnimations().map((a) => `${a.playState}${a.pending ? '*' : ''}@${r1(Number(a.currentTime))} ${a.effect.getKeyframes().filter((_, i, l) => i === 0 || i === l.length - 1).map((k) => k.translate ?? k.transform).join('>')}`).join('&') + ` cs ${getComputedStyle(e).translate}`
    const still = (els) => { for (const e of els) for (const a of e.getAnimations()) if (a.playState === 'running') a.currentTime = a.currentTime }
    await Promise.all(Array.from({ length: 50 }, async (_, k) => {
        const r = rng(3000 + k)
        const int = (a, b) => Math.round(a + r() * (b - a))
        const snaps = []
        const group = createLayoutGroup({ engine: 'waapi', transition: k % 2 ? ani.spring({ duration: 0.35, bounce: 0.25 }) : ani.curve({ duration: 0.35, ease: 'inOut' }), reducedMotion: 'ignore', onSnap: (e, why) => snaps.push(`${e.dataset.n} ${why}`) })
        const root = make(`position:absolute;left:0;top:0;width:${int(300, 800) + 0.4}px;height:600px;${k % 3 === 0 ? 'overflow:auto;height:120px;' : ''}${k % 2 ? 'display:flex;flex-wrap:wrap;align-content:flex-start;' : ''}`)
        const parts = Array.from({ length: 5 }, (_, i) => { const e = make(`width:${int(40, 200)}px;height:${int(20, 90)}px;flex:none;${i === 1 ? 'translate:10px 20%;' : ''}${i === 2 ? 'scale:0.9;' : ''}`, root); e.dataset.n = `${k}.${i}`; group.add(e, { layout: 'position' }); return e })
        const own = parts.map((e) => e.getAttribute('style'))
        const open = []
        for (let s = 0; s < 8; s++) {
            const which = int(0, 4)
            const i = int(0, 4)
            const e = parts[i]
            snaps.length = 0
            still(parts)
            const was = parts.map(rect)
            const how0 = parts.map(how)
            const t = performance.now()
            open.push(group.update(() => {
                if (which === 0) root.prepend(e)
                if (which === 1) root.append(e)
                if (which === 2) { e.style.marginLeft = `${int(0, 120)}px`; own[i] = null }
                if (which === 3) { e.style.marginTop = `${int(0, 120)}px`; own[i] = null }
                if (which === 4) root.scrollTop = int(0, 90)
            }))
            const how1 = parts.map(how)
            still(parts)
            const now = parts.map(rect)
            const ms = performance.now() - t
            parts.forEach((p, j) => { checked++; if (snaps.some((x) => x.startsWith(p.dataset.n))) return; const d = Math.max(Math.abs(was[j][0] - now[j][0]), Math.abs(was[j][1] - now[j][1])); if (d > 1.5 + 3 * ms) bad.push(`${p.dataset.n} s${s}:${which} ${was[j]} -> ${now[j]} in ${r1(ms)} ms | ${how0[j]} | ${how1[j]} | ${how(p)}`) })
            if (snaps.length) bad.push(`snaps ${snaps}`)
            await sleep(int(0, 300))
        }
        const reports = await Promise.all(open)
        void reports
        await sleep(60)
        if (parts.some((p) => p.getAnimations().length)) bad.push(`${k} animations left`)
        const at = parts.map(rect)
        group.dispose()
        parts.forEach((p, j) => { const n = rect(p); if (n.some((x, q) => Math.abs(x - at[j][q]) > 0.1)) bad.push(`${k} ends ${at[j]} not ${n}`); if (own[j] !== null && p.getAttribute('style') !== own[j]) bad.push(`style ${p.getAttribute('style')}`) })
        root.remove()
    }))
    hs.restore()
    say({ checked, bad: bad.length, first: bad.slice(0, 12), warned: [...new Set(hs.said)].slice(0, 3) })
}
