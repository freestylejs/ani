// @ts-nocheck temporary audit probes (rehearsal/judge), second audit: shrunk ones
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup } from '@freestylejs/ani-layout'
import { AnimatePresence, usePresence, usePresenceControl } from '@freestylejs/ani-react/layout'
import { createElement as h, StrictMode, useContext, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { PresenceContext } from '../../../packages/react/src/layout/context'
import { controlPage, presencePage } from './judge_solid.tsx'
import { hush, linear, make, r1, raf, rect, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { X_STUCK: 40000, X_RACE: 20000 }
/** A held element that changes size, and its child. */
export async function X_HELD() {
    const out = {}
    for (const [name, moved, end, way, origin] of [
        ['held, not moved', false, '', 'width'], ['held, moved', true, '', 'width'], ['held, moved, taller', true, '', 'height'],
        ['released, in flight', true, 'release', 'width'], ['cancelled, in flight', true, 'cancel', 'width'], ['held, its left edge moved', true, '', 'left'],
        ['held, anchored at its corner', true, '', 'width', '0 0'],
    ]) for (const spring of [true, false]) {
        const mc = createManualClock()
        const snaps = []
        const group = createLayoutGroup({ clock: mc.clock, reducedMotion: 'ignore', transition: spring ? ani.spring({ duration: 0.4, bounce: 0.2 }) : linear(0.4), onSnap: (_, why) => snaps.push(why) })
        const a = make(`position:absolute;left:100px;top:100px;width:100px;height:100px;${origin ? `transform-origin:${origin}` : ''}`)
        const b = make('width:60px;height:40px', a)
        group.add(a)
        group.add(b)
        void group.update(() => {})
        mc.frame(16)
        const hold = group.take(a)
        mc.frame(16)
        if (moved) { hold.move({ x: 30, y: 20 }); mc.frame(16) }
        if (end === 'release') void hold.release({ x: 300, y: 0 })
        if (end === 'cancel') void hold.cancel()
        if (end) mc.frames(5)
        const was = [rect(a), rect(b)]
        void group.update(() => void (a.style[way] = way === 'left' ? '180px' : '220px'))
        const now = [rect(a), rect(b)]
        const way2 = []
        for (let i = 0; i < 4; i++) { mc.frame(16); way2.push([rect(a), rect(b)].map((x) => x.join()).join(' / ')) }
        out[`${name}, ${spring ? 'spring' : 'curve'}`] = { was: was.join(' / '), now: now.join(' / '), then: way2, snaps }
        if (!end) void hold.cancel()
        mc.frames(200)
        out[`${name}, ${spring ? 'spring' : 'curve'}`].end = [rect(a), rect(b)].join(' / ')
        group.dispose()
        a.remove()
    }
    say(`\n    ${Object.entries(out).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n    ')}`)
}
/** Who reports what, where a child that leaves stays. */
export async function X_STUCK() {
    const lines = []
    const hs = hush()
    for (const strict of [true, false]) for (const between of [0, 1, 2, 3]) for (const control of [true, false]) {
        const mc = createManualClock()
        const log = []
        const wraps = new WeakMap()
        function Row({ id, n }) {
            const c = useContext(PresenceContext)
            if (c && !wraps.has(c)) {
                wraps.set(c, 1)
                const { register, reportExit, unregister } = c
                c.register = (d) => { const i = register(d); log.push(`${id} reg ${i}`); return i }
                c.unregister = (i) => { log.push(`${id} unreg ${i}`); return unregister(i) }
                c.reportExit = (i) => { log.push(`${id} report ${i} t${c.token}`); return reportExit(i) }
            }
            const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(0.1)) }, { clock: mc.clock })
            const q = control ? usePresenceControl() : null
            if (q && !q.isPresent) queueMicrotask(() => { log.push(`${id} safe t${c.token}`); q.safeToRemove() })
            return h('div', { 'data-id': id, ref: p.ref, style: p.style }, n)
        }
        let set
        function App() {
            const [s, go] = useState({ ids: ['a', 'b'], n: 0 })
            set = go
            return h(AnimatePresence, null, s.ids.map((id) => h(Row, { key: id, id, n: s.n })))
        }
        const host = make('')
        const root = createRoot(host)
        flushSync(() => root.render(strict ? h(StrictMode, null, h(App)) : h(App)))
        await sleep(0)
        flushSync(() => set({ ids: ['a', 'c'], n: 1 }))
        for (let i = 0; i < between; i++) { mc.frame(16); await Promise.resolve(); }
        flushSync(() => set({ ids: ['c'], n: 2 }))
        mc.frame(16)
        flushSync(() => set({ ids: ['c', 'a'], n: 3 }))
        for (let i = 0; i < 30; i++) { mc.frame(16); await sleep(0) }
        const ids = Array.from(host.querySelectorAll('[data-id]')).map((e) => e.dataset.id)
        lines.push(`strict=${strict} between=${between} control=${control}: ${ids} ${String(ids.sort()) === 'a,c' ? 'ok' : `STUCK ${log.join(', ')}`}`)
        flushSync(() => root.unmount())
        host.remove()
    }
    hs.restore()
    say(`\n    ${lines.join('\n    ')}`)
}
/** An exit that ends, and a click that changes the list before React has drawn that. */
export async function X_RACE() {
    const lines = []
    for (const mode of ['sync', 'popLayout', 'wait']) for (const strict of [false, true]) for (const next of [['a', 'c'], ['a'], ['a', 'b']]) {
        const mc = createManualClock()
        const ends = []
        function Row({ id }) {
            const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(0.1)) }, { clock: mc.clock })
            return h('div', { 'data-id': id, ref: p.ref, style: p.style })
        }
        let set
        function App() {
            const [ids, go] = useState(['a', 'b'])
            set = go
            return h(AnimatePresence, { mode, onExitComplete: (k) => ends.push(k) }, ids.map((id) => h(Row, { key: id, id })))
        }
        const host = make('')
        const root = createRoot(host)
        flushSync(() => root.render(strict ? h(StrictMode, null, h(App)) : h(App)))
        await sleep(20)
        flushSync(() => set(['a']))
        let at = null
        for (let i = 0; i < 20 && ends.length === 0; i++) { mc.frame(16); for (let k = 0; k < 8; k++) await Promise.resolve() }
        at = host.querySelectorAll('[data-id]').length
        flushSync(() => set(next))
        await sleep(20)
        for (let i = 0; i < 40; i++) { mc.frame(16); await sleep(0) }
        const all = Array.from(host.querySelectorAll('[data-id]'))
        lines.push(`${mode} strict=${strict} -> ${next}: at the end of the exit ${at} in the page, then ${all.map((e) => `${e.dataset.id}[${e.getAttribute('style') ?? ''}]`)} told ${ends}`)
        flushSync(() => root.unmount())
        host.remove()
    }
    say(`\n    ${lines.join('\n    ')}`)
}
/** In `wait`, a child that came and went while another left: was it told to have left? */
export async function X_WAIT() {
    const ends = []
    const mc = createManualClock()
    const seen = new Set()
    function Row({ id }) {
        seen.add(id)
        const p = usePresence({ enter: { opacity: 1 }, exit: ani.to({ opacity: 0 }, linear(0.1)) }, { clock: mc.clock })
        return h('div', { 'data-id': id, ref: p.ref, style: p.style })
    }
    const host = make('')
    const root = createRoot(host)
    const go = (id) => flushSync(() => root.render(h(AnimatePresence, { mode: 'wait', onExitComplete: (k) => ends.push(k) }, h(Row, { key: id, id }))))
    go('a')
    await sleep(10)
    go('b')
    await sleep(10)
    go('c')
    await sleep(10)
    const early = [...ends]
    for (let i = 0; i < 40; i++) { mc.frame(16); await sleep(0) }
    say({ rendered: [...seen], early, ends, page: host.innerHTML })
}
/** Solid: the page's own height, where presence lifts and puts back; and the same without Ani. */
export async function X_SOLID() {
    const out = {}
    const host = make('position:absolute;left:10px;top:10px;width:200px')
    const plain = controlPage(host)
    const el = host.querySelector('[data-plain]')
    out.control = [el.getAttribute('style')]
    plain.pop(true)
    out.control.push(el.getAttribute('style'))
    plain.pop(false)
    out.control.push(el.getAttribute('style'))
    plain.dispose()
    for (const mode of ['popLayout', 'sync']) {
        const mc = createManualClock()
        const page = presencePage(mc.clock, mode, host, ['a', 'b'], [], false)
        await sleep(0)
        const b = host.querySelector('[data-id=b]')
        const rows = [b.getAttribute('style')]
        page.show(['a'])
        rows.push(b.getAttribute('style'))
        mc.frames(3)
        page.show(['a', 'b'])
        rows.push([host.querySelector('[data-id=b]') === b, b.getAttribute('style'), rect(b)])
        for (let i = 0; i < 30; i++) { mc.frame(16); await sleep(0) }
        rows.push([b.getAttribute('style'), rect(b)])
        page.dispose()
        out[mode] = rows
    }
    host.remove()
    say(out)
}
/** capture() before a change and flush() after it, the first time and the next. */
export async function X_CAPTURE() {
    const out = {}
    for (const manual of [false, true]) for (const first of ['nothing', 'update', 'a frame', 'flush']) {
        const hs = hush()
        const mc = createManualClock()
        const snaps = []
        const group = createLayoutGroup({ transition: linear(0.3), ...(manual && { clock: mc.clock }), onSnap: (_, why) => snaps.push(why) })
        const host = make('position:absolute;left:10px;top:10px;width:300px')
        const [a, b] = ['a', 'b'].map(() => make('height:30px', host))
        group.add(a)
        group.add(b)
        if (first === 'update') void group.update(() => {})
        if (first === 'flush') void group.flush()
        if (first === 'a frame') await raf()
        await Promise.resolve()
        const was = rect(b)
        group.capture()
        host.prepend(b)
        const p = group.flush()
        const now = rect(b)
        out[`${manual ? 'manual' : 'page'} clock, after ${first}`] = { was: was[1], now: now[1], snaps, warned: hs.said.length }
        group.dispose()
        void p
        host.remove()
        hs.restore()
    }
    say(out)
}
/** A hold let go that does not end. */
export async function X_LAND() {
    const out = []
    const hs = hush()
    for (let k = 0; k < 400; k++) {
        const mc = createManualClock()
        const group = createLayoutGroup({ clock: mc.clock, reducedMotion: 'ignore', transition: ani.spring({ duration: 0.4, bounce: [0, 0.2, 0.4][k % 3] }) })
        const a = make(`position:absolute;left:${(k * 7.3) % 90}px;top:${(k * 3.7) % 70}px;width:${40 + ((k * 13.1) % 200)}px;height:${30 + ((k * 5.3) % 120)}px`)
        group.add(a)
        void group.update(() => {})
        mc.frame(16)
        const hold = group.take(a)
        hold.move({ x: ((k * 31) % 240) - 120, y: ((k * 17) % 240) - 120 })
        mc.frame(16)
        let ended = false
        const done = k % 2 ? hold.cancel() : hold.release({ x: ((k * 97) % 800) - 400, y: 0 })
        void Promise.resolve(done).then(() => (ended = true))
        let n = 0
        while (group.stats.holds && n < 3000) { mc.frame(16); n++ }
        await Promise.resolve()
        await sleep(0)
        out.push([n, k, ended, a.getAttribute('style')])
        group.dispose()
        a.remove()
    }
    hs.restore()
    out.sort((x, y) => y[0] - x[0])
    say({ most: out.slice(0, 6), least: out.slice(-2), unended: out.filter((x) => !x[2]).length })
}
/** Taken and resized: which ones let the child jump, and for how long. */
export async function X_TAKE() {
    const bad = []
    let done = 0
    for (const frames of [0, 1, 3]) for (const size of ['40px', '220px']) for (const css of ['', 'position:relative']) for (const big of [false, true]) for (const before of ['nothing', 'update', 'update in flight']) for (const move of [false, true]) for (const end of ['', 'release']) {
        const mc = createManualClock()
        const snaps = []
        const group = createLayoutGroup({ clock: mc.clock, reducedMotion: 'ignore', transition: linear(0.4), onSnap: (_, why) => snaps.push(why) })
        const a = make('position:absolute;left:100px;top:100px;width:100px;height:100px')
        const b = make(`width:${big ? 160 : 60}px;height:40px;${css}`, a)
        const c = make('position:absolute;left:500px;top:100px;width:50px;height:50px')
        group.add(a)
        group.add(b)
        group.add(c)
        if (before !== 'nothing') void group.update(() => {})
        mc.frame(16)
        if (before === 'update in flight') { void group.update(() => void (c.style.left = '600px')); mc.frame(16) }
        const hold = group.take(a)
        if (move) hold.move({ x: 30, y: 20 })
        for (let i = 0; i < frames; i++) mc.frame(16)
        if (end) { void hold.release({ x: 0, y: 0 }); for (let i = 0; i < frames; i++) mc.frame(16) }
        const was = [rect(a), rect(b)]
        void group.update(() => void (a.style.width = size))
        const now = [rect(a), rect(b)]
        done++
        if (was.some((x, i) => x.some((v, j) => Math.abs(v - now[i][j]) > 0.5))) {
            const then = []
            for (let i = 0; i < 3; i++) { mc.frame(16); then.push([rect(a), rect(b)].join(' / ')) }
            bad.push(`frames ${frames} to ${size} child ${css || 'static'} ${big ? 'larger' : 'smaller'} after ${before}${move ? ' moved' : ''} ${end}: ${was.join(' / ')} => ${now.join(' / ')} then ${then.join(' | ')} ${snaps}`)
        }
        if (!end) void hold.cancel()
        group.dispose()
        a.remove()
        c.remove()
    }
    say(`${done} bad ${bad.length}\n    ${bad.slice(0, 24).join('\n    ')}`)
}
/** Solid's list in a group: one change after another. */
export async function X_SGROUP() {
    const out = []
    const hs = hush()
    for (const mode of ['sync', 'popLayout']) for (const pause of ['none', 'frame', 'task', 'second']) for (const on of [true, false]) {
        const mc = createManualClock()
        const host = make('position:absolute;left:10px;top:10px;width:200px')
        const page = presencePage(mc.clock, mode, host, ['a', 'b'], [], true, on)
        const rest = async () => { if (pause === 'frame') mc.frame(16); if (pause === 'task') await sleep(20); if (pause === 'second') { for (let i = 0; i < 60; i++) { mc.frame(16); await Promise.resolve() } await sleep(50) } }
        await rest()
        const steps = []
        for (const next of [['c', 'a', 'b'], ['b', 'c'], ['a', 'c', 'b'], ['c', 'b']]) {
            const was = new Map(Array.from(host.querySelectorAll('[data-id]')).map((e) => [e, rect(e)[1]]))
            hs.said.length = 0
            page.show(next)
            await Promise.resolve(); await Promise.resolve()
            steps.push(`${next}: ${Array.from(was).filter(([e]) => e.isConnected && Math.abs(rect(e)[1] - was.get(e)) > 1.2).map(([e, y]) => `${e.dataset.id} ${y} -> ${rect(e)[1]}`).join(', ') || 'ok'}${hs.said.length ? ` (${hs.said[0].slice(1, 28)})` : ''}`)
            await rest()
        }
        out.push(`${mode}, ${pause} between, on=${on}: ${steps.join('; ')}`)
        page.dispose()
        host.remove()
    }
    hs.restore()
    say(`\n    ${out.join('\n    ')}`)
}
/** Taken on the way, then resized: what was on the way, and what happened in between. */
export async function X_FLY() {
    const bad = []
    let done = 0
    for (const engineOf of ['linear', 'spring']) for (const fly of ['rest', 'parent moves', 'parent grows', 'child moves', 'child grows', 'parent and child move', 'other moves']) for (const frames of [0, 1, 5, 40]) for (const end of ['held', 'moved', 'release', 'plain']) for (const size of ['width:40px', 'width:220px', 'height:180px']) for (const radius of [false, true]) {
        const mc = createManualClock()
        const snaps = []
        const transition = engineOf === 'linear' ? linear(0.4) : ani.spring({ duration: 0.4, bounce: 0.2 })
        const group = createLayoutGroup({ clock: mc.clock, reducedMotion: 'ignore', transition, onSnap: (_, why) => snaps.push(why) })
        const a = make('position:absolute;left:100px;top:100px;width:100px;height:100px')
        const b = make('position:relative;width:60px;height:40px', a)
        const c = make('position:absolute;left:500px;top:100px;width:50px;height:50px')
        group.add(a, { radius })
        group.add(b)
        group.add(c)
        void group.update(() => {})
        mc.frame(16)
        void group.update(() => {
            if (fly === 'parent moves' || fly === 'parent and child move') a.style.left = '200px'
            if (fly === 'parent grows') a.style.width = '160px'
            if (fly === 'child moves' || fly === 'parent and child move') b.style.marginLeft = '30px'
            if (fly === 'child grows') b.style.width = '90px'
            if (fly === 'other moves') c.style.left = '700px'
        })
        mc.frame(16)
        mc.frame(16)
        let hold = null
        if (end !== 'plain') {
            hold = group.take(a)
            if (end === 'moved') hold.move({ x: 30, y: 20 })
            mc.frame(16)
            if (end === 'release') void hold.release({ x: 300, y: 0 })
        }
        for (let i = 0; i < frames; i++) mc.frame(16)
        const was = [rect(a), rect(b)]
        const wrote = [a.style.translate, a.style.scale, b.style.translate, b.style.scale].join(' ; ')
        void group.update(() => { const [k, v] = size.split(':'); a.style[k] = v })
        const now = [rect(a), rect(b)]
        done++
        if (was.some((x, i) => x.some((v, j) => Math.abs(v - now[i][j]) > 1))) {
            const then = []
            for (let i = 0; i < 2; i++) { mc.frame(16); then.push([rect(a), rect(b)].join(' / ')) }
            bad.push(`${engineOf} ${fly}, ${end}, ${frames} frames, ${size}${radius ? ' radius' : ''}: ${was.join(' / ')} => ${now.join(' / ')} then ${then.join(' | ')} ${snaps} (${wrote})`)
        }
        group.dispose()
        a.remove()
        c.remove()
    }
    const kinds = {}
    for (const b of bad) { const k = b.split(':')[0].replace(/, width|, height/, ''); kinds[k] = (kinds[k] ?? 0) + 1 }
    const one = new Map()
    for (const b of bad) { const k = b.split(', width')[0].split(', height')[0].replace(/, \d+ frames/, ''); if (!one.has(k)) one.set(k, b) }
    say(`${done} bad ${bad.length} ${JSON.stringify(kinds)}\n    ${[...one.values()].join('\n    ')}`)
}
