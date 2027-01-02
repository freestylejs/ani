// @ts-nocheck temporary audit probes (rehearsal/judge), sixth audit: what the measure by the leaving element itself disturbs
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '@freestylejs/ani-react/layout'
import { createElement as h, startTransition, Suspense, use, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { hush, linear, make, r1, raf, rect, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { P_AROUND: 60000, P_RENDER: 60000, P_DRIFT: 60000, P_RANDOM: 90000, P_SOLID: 60000, P_KEEP: 60000, P_SWAP: 60000, P_SCROLL: 60000, P_STYLE: 60000, P_SIDE: 60000, P_3D: 60000, P_BARS: 60000 }
const lines = (o) => `\n${Object.entries(o).map(([k, v]) => `  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n')}`
const sheetOf = (text, into = document.head) => { const s = document.createElement('style'); s.textContent = text; into.append(s); return s }
function Row({ id, css, tag, kid, clock, cls }) {
    const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.3)), exit: ani.to({ opacity: 0 }, linear(0.3)) }, { clock })
    return h(tag ?? 'div', { 'data-id': id, ref: p.ref, className: `row ${cls ?? ''}`, style: { ...css, ...p.style } }, kid ? kid(id) : null)
}
/** `wrap(list)` is the page around the list. */
function page(first, o = {}) {
    const host = make(o.host ?? 'position:absolute;left:0;top:0;width:400px;height:400px')
    const mc = createManualClock()
    let set
    const Card = o.layout ? function Card({ children }) { const ref = useLayout(); return h('div', { ref, className: 'card', style: o.card }, children) } : ({ children }) => h('div', { className: 'card', style: o.card }, children)
    function App() {
        const [ids, go] = useState(first)
        set = go
        const list = h(AnimatePresence, { mode: o.mode ?? 'popLayout', initial: false }, ids.map((id) => h(Row, { key: id, id, clock: mc.clock, tag: o.tag, kid: o.kid, cls: o.cls, css: typeof o.css === 'function' ? o.css(id) : o.css })))
        const body = (o.wrap ?? ((k) => h(Card, null, k)))(list)
        return o.layout ? h(LayoutGroup, { clock: mc.clock }, body) : body
    }
    const root = createRoot(host)
    flushSync(() => root.render(h(App)))
    return { host, mc, row: (id) => host.querySelector(`[data-id=${id}]`), card: host.querySelector('.card'), show: (ids) => flushSync(() => set(ids)), end: () => { flushSync(() => root.unmount()); host.remove() } }
}
const off = (a, b) => [r1(b[0] - a[0]), r1(b[1] - a[1])].join(',')

const CENTRE = 'position:absolute;left:0;top:0;width:400px;height:400px;display:grid;place-items:center'
const SCENES = {
    'plain': { card: { position: 'relative' } },
    'centred card (grid place-items)': { host: CENTRE, card: { position: 'relative', padding: 10, width: 220 } },
    'centred card, width by content': { host: CENTRE, card: { position: 'relative', padding: 10 } },
    'dialog translate(-50%,-50%)': { card: { position: 'absolute', left: '50%', top: '50%', transform: 'translate(-50%,-50%)' } },
    'dialog margin auto inset 0 fit-content': { card: { position: 'absolute', inset: 0, margin: 'auto', width: 'fit-content', height: 'fit-content' } },
    'button, text centred': { host: 'position:absolute;left:0;top:0;width:400px;text-align:center', card: { position: 'relative', display: 'inline-block', padding: 6 }, tag: 'span', css: { display: 'inline-block', width: 120, height: 20 } },
    'flex row justify centre': { host: 'position:absolute;left:0;top:0;width:400px;display:flex;justify-content:center', card: { position: 'relative', padding: 6 } },
    'toasts bottom right': { card: { position: 'absolute', right: 16, bottom: 16 } },
    'static card centred in relative': { host: `${CENTRE}`, card: { padding: 10 } },
}
/** One of a kind leaves as another of its size comes in: its card does not move, nor may what leaves. */
export async function P_SWAP() {
    const hs = hush()
    const out = {}
    for (const layout of [false, true]) for (const [name, s] of Object.entries(SCENES)) {
        const css = s.css ?? { width: 200, height: 100 }
        const go = async (first, next, who, css2) => {
            const p = page(first, { ...s, layout, css: css2 ?? css })
            await raf(); await raf()
            const was = who.map((id) => rect(p.row(id))), card = rect(p.card)
            p.show(next)
            await null; await null
            const now = who.map((id) => rect(p.row(id))), card2 = rect(p.card)
            const t = `${was.map((w, i) => off(w, now[i])).join(' & ')} (card ${off(card, card2)})`
            p.end()
            return t
        }
        out[`${layout ? 'LAYOUT ' : ''}${name}`] = {
            swap: await go(['a'], ['b'], ['a']), swapOf3: await go(['a', 'b', 'c'], ['a', 'd', 'c'], ['b']), one: await go(['a', 'b', 'c'], ['a', 'c'], ['b']), two: await go(['a', 'b', 'c'], ['a'], ['b', 'c']),
            bigger: await go(['a'], ['b'], ['a'], (id) => ({ ...css, height: id === 'a' ? css.height : css.height * 1.5 })),
        }
    }
    hs.restore()
    say(lines(out))
}

/** A scroller at its end, as one leaves and another of its size comes in: it stays where it was scrolled to. */
export async function P_SCROLL() {
    const hs = hush()
    const out = {}
    const ids = Array.from({ length: 12 }, (_, i) => `k${i}`)
    const last = ids.at(-1)
    const scenes = {
        list: { card: { position: 'relative', height: 200, overflow: 'auto' }, at: (p) => p.card },
        'flex column': { card: { position: 'relative', height: 200, overflow: 'auto', display: 'flex', flexDirection: 'column' }, css: { height: 40, flexShrink: 0 }, at: (p) => p.card },
        'column-reverse': { card: { position: 'relative', height: 200, overflow: 'auto', display: 'flex', flexDirection: 'column-reverse' }, css: { height: 40, flexShrink: 0 }, at: (p) => p.card, top: true },
        window: { host: 'position:relative;width:400px', card: { position: 'relative' }, css: { height: 400 }, at: () => document.scrollingElement },
        'row, sideways': { card: { position: 'relative', width: 200, overflow: 'auto', display: 'flex' }, css: { width: 80, height: 30, flexShrink: 0 }, at: (p) => p.card },
        snap: { card: { position: 'relative', height: 200, overflow: 'auto', scrollSnapType: 'y mandatory' }, css: { height: 200, scrollSnapAlign: 'start' }, at: (p) => p.card },
    }
    for (const [name, s] of Object.entries(scenes)) for (const mode of ['sync', 'popLayout']) for (const [how, who, next] of [
        ['swap last', last, [...ids.slice(0, -1), 'new']], ['swap 2nd', 'k1', ids.map((x) => x === 'k1' ? 'new' : x)], ['swap last, inner stays', last, [...ids.slice(0, -1), 'new']],
        ['one in the middle leaves', 'k10', ids.filter((x) => x !== 'k10')], ['one leaves, the last', last, ids.slice(0, -1)]]) {
        if (mode === 'sync' && how.startsWith('one')) continue
        const p = page(ids, { css: { height: 40 }, ...s, mode })
        await raf()
        const e = s.at(p)
        if (how.includes('inner')) { e.scrollTop = e.scrollTop + 120 } else { e.scrollTop = s.top ? -99999 : 99999; e.scrollLeft = 99999 }
        await raf(); await raf()
        const was = [e.scrollTop, e.scrollLeft], n = rect(p.row('k9')), l = rect(p.row(who))
        let events = 0
        const on = () => events++
        ;(name === 'window' ? window : e).addEventListener('scroll', on)
        p.show(next)
        const t = [e.scrollTop, e.scrollLeft]
        const moved = off(l, rect(p.row(who))), stays = off(n, rect(p.row('k9')))
        await raf(); await raf(); await raf()
        out[`${name}, ${how}, ${mode}`] = `scroll ${was.map(r1)} -> ${t.map(r1)}, later ${r1(e.scrollTop)},${r1(e.scrollLeft)}; events ${events}; leaving moved ${moved}; k9 moved ${stays}, later ${off(n, rect(p.row('k9')))}`
        p.end()
        window.scrollTo(0, 0)
    }
    hs.restore()
    say(lines(out))
}

const LIFT = { position: 'absolute', inset: '0px auto auto 0px', top: '0.0000px', right: 'auto', bottom: 'auto', left: '0.0000px', minWidth: '0px', minHeight: '0px', maxWidth: 'none', maxHeight: 'none', margin: '0px', marginTop: '0px', marginRight: '0px', marginBottom: '0px', marginLeft: '0px', boxSizing: 'border-box', pointerEvents: 'none', width: '50px', height: '40px' }
/** An inline style set over and given back through cssText is the same as before. */
export async function P_STYLE() {
    const styles = [
        'margin: var(--m)', '--m: 5px; margin: var(--m) 3px', 'margin: 1px; margin-inline: auto 3px', 'inset: var(--x, 4px); position: relative', '--a: ; --b:; --c: {a:b}; color: red', '--q: "a;b"; --url: url("data:image/png;base64,AA==") ; width: 30px',
        'width: 50% !important; height: 20px !important', 'position: sticky !important; top: 3px !important', 'all: unset; color: red', 'all: initial; margin: 5px; direction: rtl', 'all: revert-layer; width: 20px', 'font: 12px/1.5 "A B", serif; font-stretch: 75%', 'font: caption', 'font: italic small-caps bold 12px/2 Arial; font-variant-ligatures: none; font-kerning: none', 'font-synthesis: none; font-size-adjust: 0.5',
        'background: red url("a.png") 1px 2px / 3px 4px no-repeat, linear-gradient(red, blue); background-clip: text', 'background: none; background-position-x: 3px', 'border: 1px solid red; border-left: none; border-image: linear-gradient(red, blue) 1', 'border-radius: 3px / 5px 6px', 'grid-template: "a b" 10px "c d" auto / 1fr 2fr; display: grid', 'grid-area: 1 / 2 / span 2 / 4', 'grid: auto-flow dense 10px / 1fr 1fr; display:grid', 'display: grid; grid-template-areas: "a . b"; grid-template-columns: [x] repeat(2, 1fr) [y]',
        'animation: none; animation-duration: 3s; animation-timeline: auto', 'animation: foo 3s linear 1s infinite both paused; animation-composition: add', 'animation: foo 3s, bar 1s; animation-range: entry 10% exit', 'transition: all 3s; transition-behavior: allow-discrete', 'transition: margin 1s ease-in 2s, opacity 2s; transition-delay: 5s', 'transition: width 1s; transition-timing-function: linear(0, 0.5 20%, 1)',
        'mask: url(#a) 1px 2px / cover no-repeat; mask-mode: alpha', '-webkit-mask-image: linear-gradient(red, transparent); mask-composite: exclude', 'offset: path("M0 0 L 50 50") 20% 30deg; offset-anchor: 10px 5px', 'offset-path: circle(50px); offset-distance: 10%', 'overflow: hidden scroll; overflow-clip-margin: 3px; overscroll-behavior: contain none', 'scroll-margin: 1px 2px; scroll-padding: 3px; scroll-snap-type: y mandatory; scroll-snap-align: start end',
        'flex: 1 1 0%; flex-flow: row wrap; place-content: center start; place-items: end; place-self: center stretch; gap: 3px 5px; display: flex', 'columns: 3 20px; column-rule: 1px solid red', 'text-decoration: underline wavy red 2px; text-underline-offset: 3px; text-emphasis: filled dot red', 'white-space: pre-wrap; text-wrap: balance; text-wrap-mode: nowrap', 'contain: layout paint; container: foo / inline-size; content-visibility: auto; contain-intrinsic-size: auto 30px 40px', 'transform: translate(10%, 3px) rotate(4deg); translate: 1px 2%; rotate: x 20deg; scale: 1.1; perspective: 30px; transform-origin: 10% 20px 3px', 'will-change: transform, top; zoom: 1.2', 'inline-size: 40px; block-size: 20px; min-inline-size: 10px; width: 33px', 'width: 33px; inline-size: 40px; max-inline-size: 90%', 'padding: 1px; padding-inline: 4px; padding-top: 9px', 'inset-block: 3px; inset-inline-end: 4px; top: 9px; position: relative', 'width: calc(100% - 20px); height: min(10vh, 30px); aspect-ratio: 3 / 2', 'position-anchor: --z; position-area: top left; anchor-name: --y', 'top: anchor(bottom, 3px); position: relative', 'height: calc-size(auto, size + 3px); interpolate-size: allow-keywords', 'width: stretch; width: -webkit-fill-available; width: -moz-available', 'filter: blur(1px) drop-shadow(1px 2px 3px red); -webkit-backdrop-filter: blur(3px); backdrop-filter: blur(2px)', 'list-style: square inside url("x.png"); quotes: "a" "b"; counter-reset: a 3 b', 'cursor: url("a.cur") 1 2, pointer; outline: 1px dashed blue; outline-offset: 2px', 'display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden', 'shape-outside: circle(50%); float: left; clip-path: polygon(0 0, 100% 0, 50% 50%)', 'color: color-mix(in oklab, red 30%, blue); background-color: oklch(0.5 0.1 30 / 0.5); accent-color: auto', 'view-transition-name: foo; view-transition-class: a b; timeline-scope: --t; scroll-timeline: --s y; view-timeline: --v x 3px', 'font-variation-settings: "wght" 400, "slnt" 3; font-feature-settings: "liga" off; font-palette: light', 'direction: rtl; unicode-bidi: bidi-override; writing-mode: vertical-rl; text-orientation: upright', 'margin-trim: block; hyphenate-character: "-"; line-break: strict; tab-size: 3', 'border-width: 1px var(--z, 3px); border-style: solid; border-color: red', 'background: var(--bg, red); transition: var(--t, all 1s)', 'border-block: 3px solid red; border-inline-start: 4px dotted; border-start-start-radius: 5px', 'corner-shape: squircle; border-radius: 10px', 'pointer-events: auto !important; user-select: none; touch-action: pan-x pinch-zoom', 'mask-border: url(a.png) 3; -webkit-text-stroke: 1px red; -webkit-text-fill-color: blue', 'object-fit: cover; object-position: 10% bottom; image-rendering: pixelated',
    ]
    const wrong = []
    const dump = (e) => { const c = getComputedStyle(e); const o = {}; for (const n of c) o[n] = c.getPropertyValue(n); for (const n of ['--m', '--a', '--b', '--c', '--q', '--url']) o[n] = `[${c.getPropertyValue(n)}]`; return o }
    let n = 0
    for (const text of styles) for (const way of ['attribute', 'cssText']) {
        const e = make('')
        e.append('some text')
        if (way === 'attribute') e.setAttribute('style', text); else e.style.cssText = text
        const a = dump(e), was = e.style.cssText, names = Array.from(e.style).map((x) => `${x}:${e.style.getPropertyValue(x)}:${e.style.getPropertyPriority(x)}`).join('; ')
        Object.assign(e.style, LIFT); e.getBoundingClientRect(); e.style.left = '-1000px'; e.getBoundingClientRect()
        e.style.cssText = was
        const b = dump(e), names2 = Array.from(e.style).map((x) => `${x}:${e.style.getPropertyValue(x)}:${e.style.getPropertyPriority(x)}`).join('; ')
        const d = Object.keys(a).filter((k) => a[k] !== b[k]).map((k) => `${k} ${a[k]} -> ${b[k]}`)
        n++
        if (d.length || names !== names2 || e.style.cssText !== was) wrong.push(`${way} {${text}} computed: ${d.slice(0, 4).join(' | ') || 'same'}; list ${names === names2 ? 'same' : 'DIFFERS'}; text ${e.style.cssText === was ? 'same' : 'DIFFERS'}`)
        e.remove()
    }
    say(`${n} styles, wrong ${wrong.length}\n  ${wrong.join('\n  ')}`)
}

/** What the page sees of an exit beside what it means to see. */
export async function P_SIDE() {
    const hs = hush()
    const s = sheetOf(`
      @keyframes kx { from { translate: 0 } to { translate: 50px } }
      .side .row { transition: all 300ms linear } .side .row * { transition: all 300ms linear }
      .side .sib { flex: 1; container-type: inline-size; height: 20px } .side .sib i { display: block; height: 5px; animation: kx 3s linear infinite }
      @container (min-width: 320px) { .side .sib i { animation: kx 4s linear infinite; color: red } }`)
    const out = {}
    for (const how of ['leave', 'swap', 'back']) {
        const host = make('')
        host.className = 'side'
        const kid = (id) => id !== 'a' ? 'x' : [
            h('input', { key: 1, className: 'in', defaultValue: 'hello world', style: { width: '80%' } }), h('div', { key: 2, className: 'sc', style: { overflow: 'auto', height: 50, width: '100%' } }, h('div', { style: { height: 500, width: 900 } })),
            h('iframe', { key: 3, className: 'fr', srcDoc: '<p>hi', style: { width: '50%', height: 30 } }), h('textarea', { key: 4, className: 'ta', defaultValue: 'x\n'.repeat(50) }), h('p', { key: 5, className: 'tx' }, 'select me please')]
        const p = page(['a', 'b'], { card: { position: 'relative', display: 'flex', width: 400 }, css: { width: 180 }, kid, wrap: (k) => h('div', { className: 'card side', style: { position: 'relative', display: 'flex', width: 400 } }, k, h('div', { className: 'sib' }, h('i'))) })
        await sleep(120)
        const a = p.row('a'), q = (c) => a.querySelector(c)
        const input = q('.in'); input.focus(); input.setSelectionRange(2, 6)
        q('.sc').scrollTop = 450; q('.sc').scrollLeft = 200; q('.ta').scrollTop = 9999
        const ta = q('.ta').scrollTop
        let loads = 0; q('.fr').addEventListener('load', () => loads++)
        const range = document.createRange(); range.selectNodeContents(q('.tx'))
        let muts = 0, ro = 0, io = 0, blur = 0
        input.addEventListener('blur', () => blur++)
        const M = new MutationObserver((r) => { muts += r.length }); M.observe(p.host, { attributes: true, childList: true, subtree: true })
        const R = new ResizeObserver(() => ro++); for (const e of p.host.querySelectorAll('.row,.row *')) R.observe(e)
        const I = new IntersectionObserver(() => io++); I.observe(a)
        await raf(); await raf(); await raf()
        muts = ro = io = 0
        const told = []
        for (const t of ['transitionrun', 'transitionstart', 'transitionend', 'transitioncancel', 'animationstart', 'animationcancel']) p.host.addEventListener(t, (e) => told.push(`${t.replace('transition', 't-').replace('animation', 'a-')} ${e.target.dataset.id ?? e.target.className ?? e.target.tagName}${e.propertyName ? ` ${e.propertyName}` : ''}`))
        const sib = p.host.querySelector('.sib i'), anim = sib.getAnimations()[0]; const st = anim?.currentTime
        p.show(how === 'swap' ? ['c', 'b'] : ['b'])
        if (how === 'back') { await raf(); p.show(['a', 'b']) }
        const at = `focus ${document.activeElement === input} sel ${input.selectionStart}-${input.selectionEnd} sc ${q('.sc')?.scrollTop},${q('.sc')?.scrollLeft} ta ${q('.ta')?.scrollTop === ta}`
        const kept = sib.getAnimations()[0] === anim
        await sleep(450)
        out[how] = `${at} loads ${loads} blur ${blur} muts ${muts} ro ${ro} io ${io} sibling anim kept ${kept}, told ${told.length}: ${told.slice(0, 24).join('; ')}`
        M.disconnect(); R.disconnect(); I.disconnect(); p.end(); host.remove()
    }
    s.remove(); hs.restore()
    say(lines(out))
}

/** In parents with depth. */
export async function P_3D() {
    const hs = hush()
    const out = {}
    const scenes = {
        'perspective, flat': { host: 'position:absolute;left:40px;top:40px;width:400px;perspective:600px', card: { position: 'relative' } },
        'rotateY': { host: 'position:absolute;left:40px;top:40px;width:400px', card: { position: 'relative', transform: 'rotateY(40deg)' } },
        'perspective rotateY': { host: 'position:absolute;left:40px;top:40px;width:400px;perspective:600px', card: { position: 'relative', transform: 'rotateY(40deg)' } },
        'perspective rotateX': { host: 'position:absolute;left:40px;top:40px;width:400px;perspective:800px', card: { position: 'relative', transform: 'rotateX(20deg)' } },
        'perspective() in transform': { host: 'position:absolute;left:40px;top:40px;width:400px', card: { position: 'relative', transform: 'perspective(500px) rotateY(20deg)' } },
        'translateZ card': { host: 'position:absolute;left:40px;top:40px;width:400px;perspective:600px', card: { position: 'relative', transform: 'translateZ(100px)' } },
        'item translateZ': { host: 'position:absolute;left:40px;top:40px;width:400px;perspective:600px', card: { position: 'relative', transformStyle: 'preserve-3d', perspective: 600 }, css: { height: 40, width: 200, transform: 'translateZ(50px)' } },
        'item rotateY': { card: { position: 'relative', perspective: 600 }, css: { height: 40, width: 200, transform: 'rotateY(30deg)' } },
        'item offset-path': { card: { position: 'relative' }, css: { height: 40, width: 200, offsetPath: 'path("M 0 0 L 100 50")', offsetDistance: '50%' } },
        'item offset-path rotated': { card: { position: 'relative' }, css: { height: 40, width: 200, offsetPath: 'circle(50px at 100px 20px)', offsetDistance: '15%', offsetRotate: 'auto' } },
        'item zoom': { card: { position: 'relative' }, css: { height: 40, width: 200, zoom: 1.5 } },
        'scale 0.5 centre': { card: { position: 'relative', scale: '0.5' } },
        'item sticky': { card: { position: 'relative' }, css: { height: 40, width: 200, position: 'sticky', top: 10 } },
        'item column-span': { card: { position: 'relative', columns: 2 }, css: { height: 40 } },
        'container-type size': { card: { position: 'relative', containerType: 'inline-size' }, css: { height: 40, width: '50cqw' } },
        'will-change, static': { card: { willChange: 'transform' } },
        'contain paint': { card: { contain: 'paint', padding: 7 } },
        'item float': { card: { position: 'relative' }, css: { height: 40, width: 100, float: 'left' } },
        'item margins auto': { card: { position: 'relative' }, css: { height: 40, width: 100, margin: '5px auto' } },
        'item table': { card: { position: 'relative' }, css: { height: 40, display: 'table', width: 100 } },
    }
    for (const [name, s] of Object.entries(scenes)) {
        const p = page(['a', 'b', 'c'], { css: { width: 200, height: 40 }, ...s })
        await raf(); await raf()
        const was = rect(p.row('b'))
        p.show(['a', 'c'])
        out[name] = `b moved ${off(was, rect(p.row('b')))} size ${was.slice(2)} -> ${rect(p.row('b')).slice(2)}`
        p.end()
    }
    for (const tag of ['img', 'video', 'canvas', 'iframe', 'input', 'button', 'textarea', 'select', 'hr', 'fieldset', 'svg', 'li', 'details']) {
        const p = page(['a', 'b', 'c'], { css: { marginLeft: 11 }, tag, card: { position: 'relative', padding: 8 } })
        await raf(); await raf()
        const was = rect(p.row('b'))
        p.show(['a', 'c'])
        out[tag] = `b moved ${off(was, rect(p.row('b')))} size ${was.slice(2)} -> ${rect(p.row('b')).slice(2)}`
        p.end()
    }
    hs.restore()
    say(lines(out))
}

/** One that scrolls itself, with bars that take room. */
export async function P_BARS() {
    const hs = hush()
    const s = sheetOf('.bars::-webkit-scrollbar, .bars *::-webkit-scrollbar { width: 15px; height: 15px } .bars::-webkit-scrollbar-thumb, .bars *::-webkit-scrollbar-thumb { background: red }')
    const out = {}
    for (const [name, css] of Object.entries({ 'content-box': {}, padded: { padding: 9, border: '2px solid' }, 'border-box': { boxSizing: 'border-box', padding: 9 }, 'by its width': { width: 150 }, rtl: { direction: 'rtl' }, gutter: { scrollbarGutter: 'stable both-edges' } })) for (const how of ['leave', 'swap']) {
        const p = page(['a', 'b', 'c'], { card: { position: 'relative', width: 300 }, cls: 'bars', css: { height: 60, overflow: 'scroll', ...css }, kid: () => h('div', { style: { height: 300, width: 250 } }, 'text '.repeat(60)) })
        await raf()
        const b = p.row('b'); b.scrollTop = 9999; b.scrollLeft = css.direction ? -9999 : 9999
        await raf()
        const was = rect(b), at = [b.scrollTop, b.scrollLeft], in1 = [b.clientWidth, b.clientHeight], bar = b.offsetWidth - b.clientWidth
        p.show(how === 'swap' ? ['a', 'd', 'c'] : ['a', 'c'])
        out[`${name} ${how}`] = `bar ${bar}; box ${was} -> ${rect(b)}; scroll ${at.map(r1)} -> ${[b.scrollTop, b.scrollLeft].map(r1)}; inside ${in1} -> ${[b.clientWidth, b.clientHeight]}`
        p.end()
    }
    s.remove(); hs.restore()
    say(lines(out))
}

/** The same swap by the Solid binding, and by React through StrictMode, a fade to the end and back. */
export async function P_SOLID() {
    const { presencePage } = await import('./judge_solid')
    const hs = hush()
    const out = {}
    for (const look of [false, true]) for (const [name, css] of Object.entries({ plain: 'position:absolute;left:0;top:0;width:200px', 'translate(-50%,-50%)': 'position:absolute;left:50%;top:50%;width:200px;transform:translate(-50%,-50%)', bottom: 'position:absolute;right:16px;bottom:16px;width:200px' })) for (const group of [false, true]) {
        globalThis.JLOOK = look
        const go = async (first, next, who) => {
            const mc = createManualClock()
            const host = make(css)
            const p = presencePage(mc.clock, 'popLayout', host, first, [], group)
            await raf()
            const q = (id) => host.querySelector(`[data-id=${id}]`)
            const was = who.map((id) => rect(q(id)))
            p.show(next); await null; await null
            const now = who.map((id) => rect(q(id)))
            p.dispose(); host.remove()
            return was.map((w, i) => off(w, now[i])).join(' & ')
        }
        out[`${name}${group ? ' group' : ''}${look ? ' look' : ''}`] = { swap: await go(['a'], ['b'], ['a']), swapOf3: await go(['a', 'b', 'c'], ['a', 'd', 'c'], ['b']), one: await go(['a', 'b', 'c'], ['a', 'c'], ['b']), two: await go(['a', 'b', 'c'], ['a'], ['b', 'c']) }
    }
    delete globalThis.JLOOK
    hs.restore()
    say(lines(out))
}

/** A plain page without clocks: a wizard in a centred dialog, a label in a button; where the step that leaves is drawn in each frame. */
export async function P_KEEP() {
    const hs = hush()
    const out = {}
    for (const [name, s] of Object.entries({ dialog: SCENES['dialog translate(-50%,-50%)'], label: SCENES['button, text centred'], toasts: SCENES['toasts bottom right'] })) {
        const host = make(s.host ?? 'position:absolute;left:0;top:0;width:400px;height:400px')
        let set
        function Step({ id }) { const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.2)), exit: ani.to({ opacity: 0 }, linear(0.2)) }); return h(s.tag ?? 'div', { 'data-id': id, ref: p.ref, style: { ...(s.css ?? { width: 200, height: 100 }), ...p.style } }, id) }
        function App() { const [id, go] = useState('a'); set = go; return h('div', { style: s.card }, h(AnimatePresence, { mode: 'popLayout', initial: false }, h(Step, { key: id, id }))) }
        const root = createRoot(host)
        flushSync(() => root.render(h(App)))
        await raf(); await raf()
        const a = host.querySelector('[data-id=a]'), was = rect(a), seen = []
        set('b')
        for (let i = 0; i < 16; i++) { await raf(); if (a.isConnected) seen.push(off(was, rect(a))) }
        out[name] = `frames ${seen.length}: ${[...new Set(seen)].join(' ; ')}`
        root.unmount(); host.remove()
    }
    hs.restore()
    say(lines(out))
}

/** A render in which one leaves and that never reaches the page, as it waits for data. */
export async function P_RENDER() {
    const hs = hush()
    const out = {}
    const never = new Promise(() => {})
    function Wait() { use(never); return null }
    for (const mode of ['sync', 'popLayout']) {
        const host = make('position:absolute;left:0;top:0;width:300px')
        const ids = Array.from({ length: 12 }, (_, i) => `k${i}`)
        let go
        function App() {
            const [state, set] = useState({ ids, wait: false })
            go = set
            return h('div', { className: 'sc', style: { position: 'relative', height: 200, overflow: 'auto' } }, h(AnimatePresence, { mode, initial: false }, state.ids.map((id) => h(Row, { key: id, id, css: { height: 40 } }))), state.wait ? h(Wait) : null)
        }
        const root = createRoot(host)
        flushSync(() => root.render(h(Suspense, { fallback: 'wait' }, h(App))))
        const sc = host.querySelector('.sc')
        sc.scrollTop = 9999
        await raf(); await raf()
        const was = sc.scrollTop
        let events = 0; sc.addEventListener('scroll', () => events++)
        startTransition(() => go({ ids: ids.filter((x) => x !== 'k11' && x !== 'k3'), wait: true }))
        await sleep(200)
        out[mode] = `rows ${host.querySelectorAll('.row').length} scroll ${was} -> ${sc.scrollTop} events ${events}`
        root.unmount(); host.remove()
    }
    hs.restore()
    say(lines(out))
}

/** Items that layout moves too: where one that leaves is drawn all the way of its exit. */
export async function P_DRIFT() {
    const hs = hush()
    const out = {}
    function Both({ id, clock, css }) {
        const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.6)), exit: ani.to({ opacity: 0 }, linear(0.6)) }, { clock })
        const l = useLayout()
        const [ref] = useState(() => (e) => { const c = p.ref(e), d = l(e); return () => { typeof c === 'function' ? c() : p.ref(null); typeof d === 'function' ? d() : l(null) } })
        return h('div', { 'data-id': id, ref, style: { ...css, ...p.style } })
    }
    for (const [name, s] of Object.entries(SCENES)) for (const [how, first, next, who] of [['swap', ['a'], ['b'], 'a'], ['swapOf3', ['a', 'b', 'c'], ['a', 'd', 'c'], 'b'], ['one', ['a', 'b', 'c'], ['a', 'c'], 'b'], ['two', ['a', 'b', 'c'], ['a'], 'c']]) {
        const host = make(s.host ?? 'position:absolute;left:0;top:0;width:400px;height:400px')
        const mc = createManualClock()
        let set
        function App() { const [ids, go] = useState(first); set = go; return h(LayoutGroup, { clock: mc.clock, transition: linear(0.3) }, h('div', { style: s.card }, h(AnimatePresence, { mode: 'popLayout', initial: false }, ids.map((id) => h(Both, { key: id, id, clock: mc.clock, css: s.css ?? { width: 200, height: 100 } }))))) }
        const root = createRoot(host)
        flushSync(() => root.render(h(App)))
        await raf(); await raf()
        const e = host.querySelector(`[data-id=${who}]`), was = rect(e), seen = []
        flushSync(() => set(next)); await null; await null; await null
        for (let i = 0; i < 24; i++) { if (e.isConnected) seen.push(off(was, rect(e))); mc.frame(1000 / 60); await null }
        out[`${name} ${how}`] = `start ${seen[0]} middle ${seen[9]} end ${seen.at(-1)}`
        root.unmount(); host.remove()
    }
    hs.restore()
    say(lines(out))
}

/** Random pages: cards of any kind in any place, scrolled or not, a random change; where each that leaves is drawn and what was scrolled. */
export async function P_RANDOM() {
    const { rng } = await import('./kit_j')
    const hs = hush()
    const bad = {}, n = {}, first = {}
    const t0 = performance.now()
    let runs = 0
    for (let seed = 1; performance.now() - t0 < 40000 && seed < 3000; seed++) {
        const r = rng(seed * 13 + 5)
        const pick = (l) => l[Math.floor(r() * l.length)]
        const outer = pick(['display:grid;place-items:center', 'display:flex;justify-content:center;align-items:flex-end', 'display:flex;flex-direction:column;justify-content:center', 'text-align:center', '', 'direction:rtl', 'display:flex;align-items:center', 'writing-mode:vertical-rl'])
        const card = { ...pick([{}, { display: 'flex', flexDirection: 'column' }, { display: 'flex', gap: 5 }, { display: 'grid' }, { display: 'inline-block' }, { display: 'flex', flexDirection: 'column-reverse' }]), ...pick([{ position: 'relative' }, { position: 'relative', padding: 9 }, { position: 'absolute', right: 10, bottom: 12 }, { position: 'absolute', left: '50%', top: '50%', translate: '-50% -50%' }, {}, { transform: 'scale(0.8)' }, { position: 'relative', border: '3px solid', marginBottom: 20 }]), ...pick([{}, {}, { maxHeight: 130, overflow: 'auto' }, { maxWidth: 150, overflow: 'auto' }]) }
        const ids = ['a', 'b', 'c', 'd', 'e'].slice(0, 1 + Math.floor(r() * 5))
        const size = Object.fromEntries([...ids, 'x', 'y'].map((id) => [id, { width: 40 + Math.floor(r() * 80), height: 20 + Math.floor(r() * 50), flexShrink: 0 }]))
        const same = r() < 0.5
        let next = ids.filter(() => r() < 0.5)
        const gone = ids.filter((x) => !next.includes(x))
        const swap = r() < 0.6
        if (swap) { next = ids.map((x) => x); gone.slice(0, 2).forEach((g, i) => { const t = ['x', 'y'][i]; if (same) size[t] = size[g]; next[next.indexOf(g)] = t }); next = next.filter((x) => !gone.includes(x)) }
        if (gone.length === 0) continue
        const p = page(ids, { host: `position:absolute;left:0;top:0;width:400px;height:300px;${outer}`, card, css: (id) => size[id] })
        const end = r() < 0.6
        if (end) { p.card.scrollTop = pick([9999, -9999, 30]); p.card.scrollLeft = pick([9999, -9999, 20]) }
        const was = gone.map((id) => rect(p.row(id))), sc = [p.card.scrollTop, p.card.scrollLeft]
        // where it would be by the page alone: the change without an exit
        p.show(next); await null; await null; await null
        runs++
        const now = gone.map((id) => rect(p.row(id)))
        // what is in the card goes along as the card itself is scrolled by what is gone from it
        const k = card.transform ? 0.8 : 1, go = [(p.card.scrollLeft - sc[1]) * k, (p.card.scrollTop - sc[0]) * k]
        const miss = Math.max(...was.map((w, i) => Math.max(Math.abs(w[0] - go[0] - now[i][0]), Math.abs(w[1] - go[1] - now[i][1]))))
        const kind = `${swap && same && gone.length <= 2 ? 'swap of one size' : swap ? 'swap' : gone.length > 1 ? 'some leave' : 'one leaves'}`
        n[kind] = (n[kind] ?? 0) + 1
        if (miss > 0.6) { bad[kind] = (bad[kind] ?? 0) + 1; (first[kind] ??= []).push(`#${seed} ${r1(miss)}`); const sl = [p.card.scrollLeft, p.card.scrollTop]; await raf(); const then = gone.map((id) => rect(p.row(id))); (first.detail ??= []).push(JSON.stringify({ outer, card, ids, next, size, sc, sl, was, now, then, sl2: [p.card.scrollLeft, p.card.scrollTop], st: gone.map((id) => p.row(id).getAttribute('style')) })) }
        if (kind === 'swap of one size') { const now2 = [p.card.scrollTop, p.card.scrollLeft]; if (Math.max(Math.abs(now2[0] - sc[0]), Math.abs(now2[1] - sc[1])) > 1) { bad.scrolled = (bad.scrolled ?? 0) + 1; (first.scrolled ??= []).push(`#${seed} ${sc} -> ${now2}`) } }
        p.end()
    }
    hs.restore()
    say(`runs ${runs} of ${JSON.stringify(n)} off ${JSON.stringify(bad)} ${JSON.stringify(Object.fromEntries(Object.entries(first).map(([k, v]) => [k, v.slice(0, 5)])))}`)
}


const AROUND: Record<
    string,
    { css: string; top?: number; left?: number; wide?: boolean; outer?: string }
> = {
    plain: { css: '' },
    relative: { css: 'position: relative' },
    scrolled: {
        css: 'position: relative; overflow: auto; height: 150px',
        top: 60,
    },
    'scrolled, static': { css: 'overflow: auto; height: 150px', top: 60 },
    'right to left, scrolled': {
        css: 'position: relative; overflow: auto; height: 150px; direction: rtl',
        top: 60,
    },
    'right to left, scrolled sideways': {
        css: 'position: relative; overflow: auto; height: 150px; direction: rtl',
        top: 20,
        left: -40,
        wide: true,
    },
    table: { css: 'display: table; border-spacing: 4px; position: relative' },
    grid: {
        css: 'display: grid; grid-template-columns: 1fr 2fr; gap: 7px; position: relative; align-items: center; justify-items: end',
    },
    flex: {
        css: 'display: flex; position: relative; align-items: flex-end; justify-content: center; gap: 9px; flex-wrap: wrap',
    },
    zoomed: { css: 'position: relative; zoom: 1.5' },
    'zoomed, static': { css: 'zoom: 1.5' },
    'in a zoomed page': { css: 'position: relative', outer: 'zoom: 0.8' },
    // of one height, or it would move about its middle as the exit leaves it
    scaled: { css: 'scale: 1.3 0.7; height: 200px' },
    rotated: { css: 'rotate: 15deg; position: relative; height: 200px' },
    fixed: { css: 'position: fixed; left: 30px; top: 40px' },
    contents: { css: 'display: contents; position: relative' },
    'size container': {
        css: 'container-type: size; width: 260px; height: 190px',
    },
    'inline size container': { css: 'container-type: inline-size' },
    vertical: { css: 'position: relative; writing-mode: vertical-rl' },
    bordered: {
        css: 'position: relative; border: 3px solid; border-left-width: 11px; padding: 6px',
    },
    columns: { css: 'columns: 2; position: relative' },
    inline: { css: 'display: inline; position: relative' },
    'inline block': { css: 'display: inline-block; position: relative' },
}
/** The style an exit has of its own. */
const LEAVING: Record<string, string> = {
    box: 'width: 60px; height: 30px; margin: 4px 0 0 6px',
    auto: 'padding: 3px; border: 1px solid',
    scaled: 'width: 60px; height: 30px; scale: 1.2; transform-origin: 0 0',
    turned: 'width: 60px; height: 30px; rotate: 20deg',
    fixed: 'position: fixed; left: 200px; top: 90px; width: 50px; height: 30px',
    absolute:
        'position: absolute; right: 12px; bottom: 9px; width: 50px; height: 30px',
    sticky: 'position: sticky; top: 0; width: 60px; height: 30px',
    inline: 'display: inline-block; width: 60px; height: 30px; vertical-align: middle',
    percent: 'width: 50%; height: 30px; max-width: 80px',
    limited: 'min-width: 120px; width: 40px; max-height: 25px; height: 60px',
    ratio: 'width: 60px; aspect-ratio: 2 / 1',
}

/** LA9's kinds through a real exit (React commit and layout effect), alone and as a swap. */
export async function P_AROUND() {
    const hs = hush()
    const bad = [], scrolls = []
    let n = 0
    const obj = (css) => Object.fromEntries(css.split(';').map((x) => x.trim()).filter(Boolean).map((x) => { const at = x.indexOf(':'); return [x.slice(0, at).trim().replace(/-(.)/g, (_, c) => c.toUpperCase()), x.slice(at + 1).trim()] }))
    for (const [around, { css, top, left, wide, outer = '' }] of Object.entries(AROUND)) for (const [kind, own] of Object.entries(LEAVING)) for (const how of ['one', 'swap']) {
        const host = make(`position: absolute; left: 31px; top: 47px; width: 400px; height: 420px; ${outer}`)
        let set
        const style = { breakInside: 'avoid', ...obj(own) }
        function App() { const [ids, go] = useState(['one', 'two', 'three']); set = go; return h('div', { className: 'block', style: obj(css) }, h(AnimatePresence, { mode: 'popLayout', initial: false }, ids.map((id) => h(Row, { key: id, id, css: style, kid: (x) => x }))), wide ? h('div', { style: { width: 900, height: 5 } }) : null, top ? h('div', { style: { height: 700 } }) : null) }
        const root = createRoot(host)
        flushSync(() => root.render(h(App)))
        const block = host.querySelector('.block'), row = host.querySelector('[data-id=two]')
        if (top) block.scrollTop = top
        if (left) block.scrollLeft = left
        if (row.getClientRects().length <= 1) {
            const was = rect(row), at = [block.scrollLeft, block.scrollTop]
            flushSync(() => set(how === 'one' ? ['one', 'three'] : ['one', 'new', 'three']))
            await null; await null; await null
            const now = rect(row)
            n++
            const d = was.map((x, i) => Math.abs(x - now[i]))
            if (Math.max(...d) > 0.6) bad.push(`${around} / ${kind} / ${how}: ${was.map(r1)} -> ${now.map(r1)}`)
            if (at[0] !== block.scrollLeft || at[1] !== block.scrollTop) scrolls.push(`${around}/${kind}/${how} ${at} -> ${block.scrollLeft},${block.scrollTop}`)
        }
        flushSync(() => root.unmount()); host.remove()
    }
    hs.restore()
    say(`exits ${n} bad ${bad.length} scrolled ${scrolls.length}\n${[...bad, ...scrolls].slice(0, 60).map((x) => `  ${x}`).join('\n')}`)
}
