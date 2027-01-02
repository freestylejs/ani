// @ts-nocheck temporary audit probes (rehearsal/judge), second audit: React
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { AnimatePresence, LayoutGroup, useLayout, usePresence, usePresenceControl } from '@freestylejs/ani-react/layout'
import { createElement as h, Fragment, StrictMode, Suspense, startTransition, use, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = { R_BARS: { classicScrollbars: true } }
export const knownFailures = {}
export const caseTimeouts = { R_MODEL_SYNC: 90000, R_MODEL_POP: 90000, R_MODEL_WAIT: 90000, R_MODEL_LATE: 240000, R_POPS: 60000, R_BARS: 60000, R_LATE: 20000, R_RED_SYNC: 90000, R_RED_POP: 90000, R_RED_WAIT: 90000 }

const motion = (ms) => ({ enter: ani.to({ opacity: 1, translateY: 0 }, linear(ms)), exit: ani.to({ opacity: 0, translateY: 20 }, linear(ms)) })

/** A random list in one mode, against what has to be in the page. */
async function model(mode, from, to, late) {
    const bad = []
    const warned = new Set()
    const hs = hush()
    const errors = console.error
    console.error = (...a) => void warned.add(`E ${a.map(String).join(' ').slice(0, 200)}`)
    for (let seed = from; seed < to; seed++) {
        const r = rng(seed)
        const int = (a, b) => Math.floor(a + r() * (b - a + 1))
        const pick = (a) => a[int(0, a.length - 1)]
        const mc = createManualClock()
        const strict = r() < 0.4
        const nested = r() < 0.3
        const inGroup = r() < 0.5
        const two = r() < 0.2
        const mo = motion(0.1)
        const ends = []
        const resolved = new Map()
        const waits = new Map()
        const gate = (k) => {
            if (!waits.has(k)) {
                let done
                const p = new Promise((f) => (done = f))
                p.go = () => { p.status = 'fulfilled'; p.value = 1; done(1) }
                waits.set(k, p)
            }
            return waits.get(k)
        }
        function Row({ id, hold, on }) {
            if (hold) use(gate(hold))
            const p = usePresence(mo, { clock: mc.clock })
            const layout = inGroup ? useLayout({ layout: 'position' }) : undefined
            const q = two ? usePresenceControl() : null
            if (q && !q.isPresent) queueMicrotask(() => q.safeToRemove())
            return h('div', { 'data-id': id, 'data-on': String(on), ref: (el) => { p.ref(el); layout?.(el) }, style: { height: 20, ...p.style } }, id)
        }
        let set
        function App() {
            const [s, go] = useState({ ids: first, hold: null, n: 0 })
            set = go
            const kids = s.ids.map((id) => h(Row, { key: id, id, on: s.n, hold: s.hold && s.ids.indexOf(id) === 0 ? s.hold : null }))
            const list = h(AnimatePresence, { mode, onExitComplete: (k) => ends.push(k) }, nested ? [h(Fragment, { key: 'f' }, kids)] : kids)
            const body = h('div', { style: { position: 'relative' } }, list)
            const inner = h(Suspense, { fallback: h('i', { 'data-fallback': '' }) }, body)
            return inGroup ? h(LayoutGroup, { clock: mc.clock, transition: linear(0.1) }, inner) : inner
        }
        const some = () => {
            const all = ['a', 'b', 'c', 'd', 'e'].filter(() => r() < 0.5)
            return r() < 0.5 ? all.reverse() : all
        }
        const first = some()
        const host = make('position:absolute;left:10px;top:10px;width:200px')
        const root = createRoot(host)
        flushSync(() => root.render(strict ? h(StrictMode, null, h(App)) : h(App)))
        const log = [`${mode} strict=${strict} nested=${nested} group=${inGroup} two=${two} [${first}]`]
        const gone = []
        let seen = new Map()
        let fallback = false
        const counted = new Set()
        const take = (list) => { if (host.querySelector('[data-fallback]')) fallback = true; for (const m of list) for (const e of m.removedNodes) for (const q of e.dataset?.id ? [e] : e.querySelectorAll?.('[data-id]') ?? []) if (!q.isConnected && !counted.has(q)) { counted.add(q); gone.push(q.dataset.id) } }
        const watch = new MutationObserver(take)
        watch.observe(host, { childList: true, subtree: true })
        const off = []
        const look = (what) => {
            const now = new Map(Array.from(host.querySelectorAll('[data-id]')).map((e) => [e, e.dataset.id]))
            take(watch.takeRecords())
            seen = now
            const ids = [...now.values()]
            if (new Set(ids).size !== ids.length) off.push(`${what}: twice ${ids}`)
            return ids
        }
        look('first')
        let target = first
        let n = 0
        const held = new Set()
        let red = false
        for (let s = 0; s < 10 && !off.length; s++) {
            const k = r()
            if (k < 0.55) {
                target = some()
                n++
                const next = { ids: target, hold: null, n }
                if (late && r() < 0.4) {
                    const key = `h${s}`
                    next.hold = target.length ? key : null
                    if (next.hold) held.add(key)
                    log.push(`#${s} later [${target}] ${next.hold ?? ''}`)
                    startTransition(() => set(next))
                    await sleep(0)
                    await raf()
                } else {
                    log.push(`#${s} [${target}]`)
                    flushSync(() => set(next))
                }
                const ids = look(`#${s}`)
                if (!late && mode !== 'wait') {
                    const order = ids.filter((id) => target.includes(id))
                    if (String(order) !== String(target)) off.push(`#${s} shows ${ids} of ${target}`)
                }
            } else if (k < 0.65 && held.size) {
                const key = [...held][0]
                held.delete(key)
                log.push(`#${s} data ${key}`)
                gate(key).go()
                await sleep(0)
                await raf()
                look(`#${s}`)
            } else if (globalThis.JREDUCE && k < 0.72) {
                red = !red
                log.push(`#${s} reduced ${red}`)
                mc.setReducedMotion(red)
            } else if (k < 0.72) {
                log.push(`#${s} same again`)
                flushSync(() => set((was) => ({ ...was })))
                look(`#${s}`)
            } else {
                const f = int(1, 9)
                log.push(`#${s} ${f} frames`)
                for (let i = 0; i < f; i++) {
                    mc.frame(16)
                    await Promise.resolve()
                }
                await sleep(0)
                look(`#${s}`)
            }
        }
        for (const key of held) gate(key).go()
        for (let i = 0; i < 90; i++) {
            mc.frame(16)
            await new Promise((f) => queueMicrotask(f))
            if (i % 8 === 0) { await sleep(0); look('end') }
            if (late && i % 30 === 20) await sleep(350)
        }
        await sleep(0)
        const ids = look('end')
        if (String(ids) !== String(target)) off.push(`ends ${ids} not ${target}`)
        for (const e of host.querySelectorAll('[data-id]')) {
            const left = e.getAttribute('style')
            if (left.replace(/;$/, '') !== 'height: 20px') off.push(`style of ${e.dataset.id}: ${left}`)
            if (e.dataset.on !== String(n)) off.push(`${e.dataset.id} shows ${e.dataset.on} of ${n}`)
        }
        if (String([...ends].sort()) !== String([...gone].sort())) off.push(`exits told [${ends}] gone [${gone}]`)
        if (fallback) off.push('fell back')
        if (mc.pending) off.push('the clock still runs')
        flushSync(() => root.unmount())
        watch.disconnect()
        host.remove()
        if (off.length) bad.push({ seed, off, log })
    }
    hs.restore()
    console.error = errors
    say(`model ${mode}${late ? ' late' : ''} ${from}-${to} bad ${bad.length} [${bad.map((b) => b.seed)}] warned ${JSON.stringify([...new Set([...hs.said, ...warned])].slice(0, 5))}\n    ${bad.slice(0, 6).map((b) => `#${b.seed} ${b.off.slice(0, 4).join(' ;; ')}\n        ${b.log.join('\n        ')}`).join('\n    ')}`)
}
export const R_MODEL_SYNC = () => model('sync', 1, 220, false)
export const R_MODEL_POP = () => model('popLayout', 300, 520, false)
export const R_MODEL_WAIT = () => model('wait', 600, 820, false)
export const R_MODEL_LATE = async () => {
    const all = []
    for (const [m, a, b] of [['sync', 900, 940], ['popLayout', 1000, 1040], ['wait', 1100, 1150]]) await model(m, a, b, true).catch((e) => all.push(e.message))
    say(all.join('\n'))
}

/** What a list is made of: keyless, portals, strings, nested, and what is told as they end. */
export async function R_KINDS() {
    const out = {}
    const run = async (name, steps, mode) => {
        const hs = hush()
        const ends = []
        const mounts = []
        function X({ n }) {
            const p = usePresence(motion(0.05))
            const [id] = useState(() => { mounts.push(n); return mounts.length })
            return h('div', { ref: p.ref, style: p.style, 'data-id': `${n}#${id}` })
        }
        const host = make('')
        const root = createRoot(host)
        const shows = []
        let threw = null
        try {
            for (const step of steps) {
                flushSync(() => root.render(h(AnimatePresence, { mode, onExitComplete: (k) => ends.push(k) }, step(X))))
                const at = Array.from(document.querySelectorAll('[data-id]')).map((e) => e.dataset.id)
                await sleep(150)
                shows.push([at.join(' '), Array.from(document.querySelectorAll('[data-id]')).map((e) => e.dataset.id).join(' ')])
            }
        } catch (e) { threw = e.message }
        out[name] = { shows, ends, warned: hs.said.map((w) => w.replaceAll('\0', '<NUL>').slice(0, 140)), threw }
        flushSync(() => root.unmount())
        host.remove()
        hs.restore()
    }
    await run('keyless with false', [(X) => [h(X, { n: 'a' }), h(X, { n: 'b' })], (X) => [false, h(X, { n: 'b' })]].map((f) => (X) => h(Fragment, null, ...f(X))))
    await run('two lists with the same keys', [(X) => [[h(X, { key: 1, n: 'a1' })], [h(X, { key: 1, n: 'b1' })]], (X) => [[], [h(X, { key: 1, n: 'b1' })]]])
    await run('a key as a number, then a string', [(X) => [h(X, { key: 1, n: 'a' })], (X) => [h(X, { key: '1', n: 'a' })]])
    await run('a portal', [(X) => createPortal(h(X, { n: 'p' }), document.body, 'k'), () => null])
    await run('an element in a fragment with a key that changes', [(X) => h(Fragment, { key: 'x' }, h(X, { n: 'a' })), (X) => h(Fragment, { key: 'y' }, h(X, { n: 'a' }))])
    await run('one element, then a list of it', [(X) => h(X, { key: 'k', n: 'a' }), (X) => [h(X, { key: 'k', n: 'a' })]])
    await run('no usePresence inside, keyless', [() => h('b', null, 'x'), () => null])
    await run('text', [() => 'text', () => null])
    await run('a set of elements', [(X) => new Set([h(X, { key: 1, n: 's' })]), () => []])
    await run('the same key twice', [(X) => [h(X, { key: 1, n: 'a' }), h(X, { key: 1, n: 'b' })], () => []])
    await run('wait, by key', [(X) => h(X, { key: 1, n: 'a' }), (X) => h(X, { key: 2, n: 'b' }), (X) => h(X, { key: 1, n: 'a' })], 'wait')
    say(out)
}

/** popLayout in React: what leaves stays where it is drawn. */
const AROUND = {
    plain: [''],
    relative: ['position:relative'],
    scrolled: ['position:relative;overflow:auto;height:150px', 60],
    'scrolled, static': ['overflow:auto;height:150px', 60],
    'rtl, scrolled': ['position:relative;overflow:auto;height:150px;direction:rtl', 60],
    'rtl, scrolled sideways': ['position:relative;overflow:auto;height:150px;direction:rtl', 20, -40, true],
    table: ['display:table;border-spacing:4px;position:relative'],
    grid: ['display:grid;grid-template-columns:1fr 2fr;gap:7px;position:relative;align-items:center;justify-items:end'],
    flex: ['display:flex;position:relative;align-items:flex-end;justify-content:center;gap:9px;flex-wrap:wrap'],
    zoom: ['position:relative;zoom:1.5'],
    'zoom, static': ['zoom:1.5'],
    'zoom outside': ['position:relative', 0, 0, false, 'zoom:0.8'],
    scaled: ['scale:1.3 0.7'],
    rotated: ['rotate:15deg;position:relative'],
    'fixed around': ['position:fixed;left:30px;top:40px'],
    'display contents, relative': ['display:contents;position:relative'],
    'size container': ['container-type:size;width:260px;height:190px'],
    'inline size container': ['container-type:inline-size'],
    'vertical writing': ['position:relative;writing-mode:vertical-rl'],
    bordered: ['position:relative;border:3px solid;border-left-width:11px;padding:6px'],
    columns: ['columns:2;position:relative'],
    inline: ['display:inline;position:relative'],
    'inline block': ['display:inline-block;position:relative'],
}
const KID = {
    box: 'width:60px;height:30px;margin:4px 0 0 6px',
    auto: 'padding:3px;border:1px solid',
    scaled: 'width:60px;height:30px;scale:1.2;transform-origin:0 0',
    fixed: 'position:fixed;left:200px;top:90px;width:50px;height:30px',
    absolute: 'position:absolute;right:12px;bottom:9px;width:50px;height:30px',
    sticky: 'position:sticky;top:0;width:60px;height:30px',
    'inline': 'display:inline-block;width:60px;height:30px;vertical-align:middle',
    percent: 'width:50%;height:30px;max-width:80px',
    limited: 'min-width:120px;width:40px;max-height:25px;height:60px',
    ratio: 'width:60px;aspect-ratio:2/1',
}
const styled = (css) => Object.fromEntries(css.split(';').filter(Boolean).map((d) => { const i = d.indexOf(':'); return [d.slice(0, i).trim().replace(/-(\w)/g, (_, c) => c.toUpperCase()), d.slice(i + 1)] }))
async function pops(where, kids, places = ['page']) {
    const bad = []
    let done = 0
    const hs = hush()
    for (const place of places) for (const a of where) for (const k of kids) {
        const [css, top = 0, left = 0, wide = false, outer = ''] = AROUND[a]
        const mc = createManualClock()
        let Target = null
        function Row({ id }) {
            const p = usePresence({ enter: { opacity: 1 }, exit: ani.to({ opacity: 0 }, linear(0.2)) }, { clock: mc.clock })
            return h('div', { ref: p.ref, 'data-id': id, style: { ...styled(KID[k]), ...p.style } }, id)
        }
        const page = make(`position:absolute;left:31px;top:47px;width:400px;height:420px;${outer}`)
        let into = page
        if (place === 'shadow root' || place === 'slot') {
            const wrap = make('position:relative;left:10px;top:8px', page)
            const root = wrap.attachShadow({ mode: 'open' })
            if (place === 'slot') {
                root.innerHTML = '<div style="position:relative;margin:17px 0 0 23px"><slot></slot></div>'
                into = wrap
            } else {
                into = document.createElement('section')
                root.append(into)
            }
        }
        if (place === 'scrolled page') { page.style.height = '3000px'; document.documentElement.scrollTop = 23 }
        const root = createRoot(into)
        const app = (ids) => h('div', { 'data-around': '', style: styled(css) }, h(AnimatePresence, { mode: 'popLayout' }, ids.map((id) => h(Row, { key: id, id }))), wide && h('div', { style: { width: 900, height: 5 } }), top > 0 && h('div', { style: { height: 700 } }))
        flushSync(() => root.render(app(['one', 'two', 'three'])))
        void Target
        const around = into.querySelector('[data-around]')
        if (top) around.scrollTop = top
        if (left) around.scrollLeft = left
        const el = into.querySelector('[data-id=two]')
        const was = rect(el)
        flushSync(() => root.render(app(['one', 'three'])))
        const now = rect(el)
        done++
        if (was.some((x, i) => Math.abs(x - now[i]) > 0.6)) bad.push(`${place === 'page' ? '' : `${place}: `}${a} / ${k}: ${was} -> ${now}`)
        flushSync(() => root.unmount())
        page.remove()
        document.documentElement.scrollTop = 0
    }
    hs.restore()
    return { done, bad: bad.length, list: bad }
}
export async function R_POPS() {
    const box = await pops(Object.keys(AROUND), Object.keys(KID))
    const places = await pops(['plain', 'relative', 'scrolled'], ['box'], ['shadow root', 'slot', 'scrolled page'])
    say(`pops ${box.done} bad ${box.bad}\n    ${box.list.join('\n    ')}\n  places ${places.done} bad ${places.bad}\n    ${places.list.join('\n    ')}`)
}
/** With scrollbars that take place (Firefox of its own). */
export async function R_BARS() {
    const probe = make('width:100px;height:50px;overflow:scroll;position:absolute')
    const bar = 100 - probe.clientWidth
    const style = getComputedStyle(probe).width
    probe.remove()
    const box = await pops(['plain', 'relative', 'scrolled', 'scrolled, static', 'rtl, scrolled', 'rtl, scrolled sideways'], ['box', 'absolute', 'percent'])
    const { createLayoutGroup } = await import('@freestylejs/ani-layout')
    const rows = {}
    for (const css of ['overflow:scroll', 'overflow:scroll;box-sizing:border-box;padding:5px', 'overflow:scroll;direction:rtl', 'overflow:hidden']) {
        const group = createLayoutGroup({ transition: linear(0.4) })
        const parent = make(`position:absolute;left:20px;top:20px;width:200px;height:120px;${css}`)
        const child = make('width:60px;height:40px;margin:10px', parent)
        make('width:600px;height:600px', parent)
        group.add(parent)
        group.add(child)
        parent.scrollTop = 12
        await group.update(() => {})
        await raf()
        const was = [rect(parent), rect(child)]
        const p = group.update(() => { parent.style.width = '320px'; parent.style.left = '60px' })
        const first = [rect(parent), rect(child)]
        await p
        rows[css] = { was, first, end: [rect(parent), rect(child)] }
        group.dispose()
        parent.remove()
    }
    say(`bar ${bar} computed ${style} pops ${box.done} bad ${box.bad}\n    ${box.list.join('\n    ')}\n  flip ${JSON.stringify(rows)}`)
}
/** Enter, leave and come back in real time, in the default engine. */
export async function R_LATE() {
    const out = {}
    const hs = hush()
    for (const mode of ['sync', 'popLayout', 'wait']) {
        const host = make('position:absolute;left:10px;top:10px;width:200px')
        const ends = []
        function Row({ id }) {
            const p = usePresence({ enter: ani.to({ opacity: 1, translateY: 0 }, linear(0.3)), exit: ani.to({ opacity: 0, translateY: 30 }, linear(0.3)) })
            return h('div', { ref: p.ref, 'data-id': id, style: { height: 20, ...p.style } })
        }
        const root = createRoot(host)
        const go = (ids) => flushSync(() => root.render(h(StrictMode, null, h(AnimatePresence, { mode, onExitComplete: (k) => ends.push(k) }, ids.map((id) => h(Row, { key: id, id }))))))
        go(['a'])
        await raf()
        go([])
        await sleep(150)
        const el = host.querySelector('[data-id=a]')
        const before = [r1(+getComputedStyle(el).opacity), rect(el)[1]]
        go(['a'])
        const same = host.querySelector('[data-id=a]') === el
        const after = [r1(+getComputedStyle(el).opacity), rect(el)[1]]
        await sleep(600)
        out[mode] = { before, after, same, end: [getComputedStyle(el).opacity, rect(el), el.getAttribute('style')], ends }
        go([])
        await sleep(450)
        out[mode].last = [host.innerHTML, [...ends]]
        flushSync(() => root.unmount())
        host.remove()
    }
    hs.restore()
    out.warned = hs.said
    say(out)
}

export const R_RED_SYNC = () => { globalThis.JREDUCE = 1; return model('sync', 2001, 2200, false) }
export const R_RED_POP = () => { globalThis.JREDUCE = 1; return model('popLayout', 2300, 2500, false) }
export const R_RED_WAIT = () => { globalThis.JREDUCE = 1; return model('wait', 2600, 2800, false) }
