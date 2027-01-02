// @ts-nocheck temporary audit probes (rehearsal/judge), third audit: what the measuring of popLayout does to the page
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '@freestylejs/ani-react/layout'
import { createElement as h, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { M_TIME: 120000, M_RULES: 30000, M_KIDS: 30000 }
const page = (host, mode, first, wrap = (kids) => h('div', { style: { position: 'relative' } }, kids), css = { height: 20 }, tag = 'div') => {
    const mc = createManualClock()
    let set
    function Row({ id }) {
        const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(0.1)) }, { clock: mc.clock })
        return h(tag, { 'data-id': id, ref: p.ref, style: { ...css, ...p.style } }, String(id))
    }
    function App() { const [ids, go] = useState(first); set = go; return wrap(h(AnimatePresence, { mode }, ids.map((id) => h(Row, { key: id, id })))) }
    const root = createRoot(host)
    flushSync(() => root.render(h(App)))
    return { mc, show: (ids) => flushSync(() => set(ids)), end: () => flushSync(() => root.unmount()) }
}
/** How long the change takes in which many children leave at once. */
export async function M_TIME() {
    const out = {}
    const hs = hush()
    for (const mode of ['sync', 'popLayout']) for (const n of [100, 400, 1000, 2000]) for (const inline of [false, true]) {
        if (inline && (mode === 'sync' || n > 1000)) continue
        const host = make('position:absolute;left:0;top:0;width:400px')
        const p = page(host, mode, Array.from({ length: n }, (_, i) => i), inline ? (k) => h('span', { style: { position: 'relative' } }, k) : undefined, inline ? { height: 20, display: 'inline-block', width: 30 } : undefined)
        await raf()
        document.body.offsetHeight
        const t = performance.now()
        p.show([])
        const ms = performance.now() - t
        out[`${mode} ${n}${inline ? ' inline' : ''}`] = r1(ms)
        p.end()
        host.remove()
        await raf()
    }
    hs.restore()
    say(out)
}
/** Rules that count children, while another child leaves: what starts again, what is told. */
export async function M_RULES() {
    const out = {}
    const hs = hush()
    const sheet = document.createElement('style')
    sheet.textContent = `
      @keyframes jnew { from { background: red } to { background: blue } }
      .j1 > :last-child { animation: jnew 400ms linear }
      .j2 > :last-child { margin-bottom: 30px } .j2 > * { transition: margin-bottom 300ms linear }
      .j3 > :not(:last-child) { border-bottom: 2px solid } .j3 > * { transition: border-bottom-width 300ms linear }
      .j4 > :nth-last-child(2) { animation: jnew 400ms linear }`
    document.head.append(sheet)
    for (const mode of ['sync', 'popLayout']) for (const cls of ['j1', 'j2', 'j3', 'j4']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        const p = page(host, mode, ['a', 'b', 'c', 'd'], (k) => h('div', { className: cls, style: { position: 'relative' } }, k))
        await sleep(600)
        const list = host.firstChild
        const told = []
        const names = ['animationstart', 'transitionrun', 'animationcancel', 'transitioncancel']
        for (const n of names) list.addEventListener(n, (e) => told.push(`${n} ${e.target.dataset?.id ?? e.target.localName} ${e.propertyName ?? e.animationName}`))
        const records = []
        const mo = new MutationObserver((l) => records.push(...l.map((m) => `${m.type} +${[...m.addedNodes].map((x) => x.localName)} -${[...m.removedNodes].map((x) => x.localName)}`)))
        mo.observe(list, { childList: true })
        const was = Array.from(list.children).map(rect)
        p.show(['a', 'c', 'd'])
        const now = Array.from(list.children).map(rect)
        await sleep(80)
        out[`${mode} .${cls}`] = { told: told.slice(0, 8), records, was: was.map((x) => x[1]).join(), now: now.map((x) => x[1]).join(), running: Array.from(list.children).flatMap((e) => e.getAnimations().map((a) => `${e.dataset.id} ${a.animationName ?? a.transitionProperty} ${r1(a.currentTime)}`)) }
        mo.disconnect()
        p.end()
        host.remove()
    }
    sheet.remove()
    hs.restore()
    say(out)
}
/** The list as the children of a custom element with a slot: is a change told that was none? And focus, selection, scroll. */
export async function M_KIDS() {
    const out = {}
    const hs = hush()
    const host = make('position:absolute;left:0;top:0;width:400px')
    const box = make('', host)
    const root = box.attachShadow({ mode: 'open' })
    root.innerHTML = '<div style="position:relative"><slot></slot></div>'
    let slots = 0
    root.querySelector('slot').addEventListener('slotchange', () => slots++)
    const p = page(box, 'popLayout', ['a', 'b', 'c'], (k) => k)
    await sleep(30)
    slots = 0
    p.show(['a', 'c'])
    await sleep(30)
    out.slot = { slotchangeWhenNothingCame: slots, at: Array.from(box.children).map(rect) }
    p.end()
    host.remove()
    // a scroller at its end
    for (const inline of [false, true]) {
        const scroller = make('position:absolute;left:10px;top:10px;width:300px;height:100px;overflow:auto')
        const q = page(scroller, 'popLayout', Array.from({ length: 12 }, (_, i) => `k${i}`), (k) => h(inline ? 'span' : 'div', {}, k), { height: 20, ...(inline ? { display: 'block' } : {}) })
        scroller.scrollTop = 1e6
        await raf()
        const e = scroller.querySelector('[data-id=k9]')
        const last = scroller.querySelector('[data-id=k11]')
        const was = [scroller.scrollTop, rect(e), rect(last)]
        q.show(Array.from({ length: 12 }, (_, i) => `k${i}`).filter((x) => x !== 'k9'))
        out[inline ? 'at its end, inline parent' : 'at its end'] = { was, now: [scroller.scrollTop, rect(e), rect(last)] }
        q.end()
        scroller.remove()
    }
    hs.restore()
    say(out)
}

/** An item whose sheet says `transition: all` (as utility classes do) leaves under popLayout: where it is drawn as it goes. */
export async function M_TRANS() {
    const out = {}
    const hs = hush()
    for (const [name, css] of [['plain', {}], ['margin', { margin: '12px 0 0 9px' }], ['margin auto', { margin: '0 auto', width: 120 }], ['percent', { width: '50%', padding: 7 }], ['relative left', { position: 'relative', left: 14, top: 3 }], ['bottom margin', { marginBottom: 16 }]]) for (const trans of ['none', 'all 400ms linear']) for (const inline of [false, true]) {
        const host = make('position:absolute;left:10px;top:10px;width:400px')
        const p = page(host, 'popLayout', ['a', 'b', 'c'], inline ? (k) => h('span', { style: { position: 'relative' } }, k) : undefined, { height: 20, ...css, transition: trans, ...(inline ? { display: 'inline-block', width: css.width ?? 90 } : {}) })
        await raf()
        await raf()
        const b = host.querySelector('[data-id=b]')
        const was = rect(b)
        p.show(['a', 'c'])
        const at = [rect(b)]
        for (let i = 0; i < 3; i++) { await sleep(60); if (b.isConnected) at.push(rect(b)) }
        const off = Math.max(...at.map((x) => Math.max(...x.map((v, j) => Math.abs(v - was[j])))))
        out[`${name}, ${trans}${inline ? ', inline' : ''}`] = off > 0.6 ? { off: r1(off), was: was.join(), at: at.map((x) => x.join()) } : 'ok'
        p.end()
        host.remove()
    }
    hs.restore()
    say(out)
}
