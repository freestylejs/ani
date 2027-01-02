// @ts-nocheck temporary audit probes (rehearsal/judge), fifth audit
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { AnimatePresence, usePresence } from '@freestylejs/ani-react/layout'
import { createElement as h, StrictMode, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { E_SIX: 90000, E_SIXC: 90000, E_RACE: 90000, E_MODEL: 90000, E_SHADOW: 60000, V_SCROLL: 60000, S_MODEL: 90000, C_COST: 90000, E_PAGE: 60000, S_SOLID5: 60000, E_MODEL2: 90000, E_MODEL3: 90000, E_PAUSED: 90000, E_LOST: 60000, E_ENDS: 60000, B_SET: 60000 }

/** A list on its own manual clock; `css(id)` and `cls(id, present)` of a row. */
function page(host, mode, first, o = {}) {
    const mc = o.mc ?? createManualClock()
    let set
    function Row({ id }) {
        const p = usePresence({ enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(o.exit ?? 0.1)) }, { clock: mc.clock })
        const css = typeof o.css === 'function' ? o.css(id) : (o.css ?? { height: 20 })
        return h('div', { 'data-id': id, ref: p.ref, className: `row ${p.isPresent ? '' : 'leaves'} ${o.cls?.(id) ?? ''}`, style: { ...css, ...p.style } }, o.kid ? o.kid(id) : null)
    }
    function App() {
        const [ids, go] = useState(first)
        set = go
        const list = h(AnimatePresence, { mode, initial: false }, ids.map((id) => h(Row, { key: id, id })))
        return (o.wrap ?? ((k) => h('div', { className: `list ${o.list ?? ''}`, style: { position: 'relative', ...o.listCss } }, k)))(list)
    }
    const root = createRoot(o.into ?? host)
    flushSync(() => root.render(o.strict ? h(StrictMode, null, h(App)) : h(App)))
    return { mc, show: (ids) => flushSync(() => set(ids)), end: () => flushSync(() => root.unmount()) }
}
const sheetOf = (text, into = document.head) => { const s = document.createElement('style'); s.textContent = text; into.append(s); return s }
const KINDS = ['animationstart', 'animationend', 'animationcancel', 'animationiteration', 'transitionrun', 'transitionstart', 'transitionend', 'transitioncancel']
const lines = (o) => `\n${Object.entries(o).map(([k, v]) => `  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`).join('\n')}`

/** An exit just as the animation of one that stays ends or begins: each event reaches the page once. */
export async function E_RACE() {
    const hs = hush()
    const s = sheetOf(`
      @keyframes ux { from { translate: 0px } to { translate: 100px } }
      .r1 > :last-child { animation: ux 300ms linear }
      .r2 > :last-child { animation: ux 300ms linear both }
      .r3 > :last-child { animation: ux 4s linear 300ms both }
      .r4 > * { transition: translate 300ms linear } .r4.go > :last-child { translate: 100px 0 }
      .r5 > * { transition: translate 3s linear 300ms } .r5.go > :last-child { translate: 100px 0 }
      .r6 > :last-child { animation: ux 300ms linear 3 }`)
    const out = {}
    const ids = ['a', 'b', 'c', 'd']
    for (const how of ['task', 'seen', 'raf']) for (const n of [1, 2, 3, 4, 5, 6]) {
        const count = { sync: {}, popLayout: {} }
        // pairs of a control and a tried list, in the same tasks
        const pairs = Array.from({ length: 24 }, (_, i) => {
            const host = make('position:absolute;left:0;top:0;width:400px')
            const mk = (mode) => {
                const box = make('', host)
                const p = page(box, mode, ids, { list: `r${n}` })
                const d = box.querySelector('[data-id=d]')
                const got = []
                for (const t of KINDS) box.addEventListener(t, (e) => { if (e.target === d) got.push(t.replace('animation', 'a-').replace('transition', 't-')) })
                return { p, d, got, mode, list: box.firstChild, done: false }
            }
            return { i, host, both: [mk('sync'), mk('popLayout')] }
        })
        await raf(); await raf()
        if (n === 4 || n === 5) for (const { both } of pairs) for (const x of both) x.list.classList.add('go')
        const t0 = performance.now()
        const due = (i) => t0 + 285 + i * 1.7
        const at = {}
        let open = pairs.length
        const leave = (pair) => { open--; pair.gone = true; for (const x of pair.both) { const a = x.d.getAnimations()[0]; x.state = `${a?.playState} ${a && Math.round(a.currentTime)} told ${x.got.join()}`; x.p.show(['a', 'c', 'd']) } }
        const ready = (pair) => {
            if (how !== 'seen') return performance.now() >= due(pair.i)
            // the browser's time is past the end or the beginning, and the page was not told
            const x = pair.both[0]
            const a = x.d.getAnimations()[0]
            if (n === 3) return a && a.currentTime > 300 && !x.got.includes('a-start')
            if (n === 5) return a && a.currentTime > 300 && !x.got.includes('t-start')
            if (n === 4) return !a && !x.got.includes('t-end') && performance.now() > t0 + 200
            if (n === 6) return a && a.playState === 'finished' && !x.got.includes('a-end')
            return (!a || a.playState === 'finished') && !x.got.includes('a-end') && performance.now() > t0 + 200
        }
        if (how === 'raf') while (open && performance.now() < t0 + 1400) { await raf(); for (const q of pairs) if (!q.gone && ready(q)) leave(q) }
        else while (open && performance.now() < t0 + 1400) { await new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0) }); const q = pairs.find((x) => !x.gone && ready(x)); if (q) leave(q); else if (performance.now() % 7 < 1) await sleep(0) }
        await sleep(n === 6 ? 900 : 350)
        const odd = []
        for (const { both, gone, i } of pairs) { const [a, b] = both.map((x) => x.got.filter((t) => t !== 'a-iteration').join()); if (gone && a !== b) odd.push(`${i}: [${both[1].state}] sync ${a || '-'} pop ${b || '-'}`) }
        out[`r${n} ${how}`] = `exits ${pairs.length - open}, differ ${odd.length} ${odd.slice(0, 3).join(' ; ')}`
        for (const { both, host } of pairs) { for (const x of both) x.p.end(); host.remove() }
    }
    s.remove(); hs.restore()
    say(lines(out))
}

/** Random lists of CSS animations by counting rules, each beside a control in sync mode that has the same children at all times. */
export async function E_MODEL() {
    const hs = hush()
    const bad = []
    let events = 0, runs = 0, commits = 0
    const t0 = performance.now()
    const kinds = {}
    for (let seed = 1; performance.now() - t0 < 45000 && seed < 400; seed += 6) {
        const batch = []
        for (let q = 0; q < 6; q++) {
            const sd = seed + q
            const r = rng(sd * 7 + 1)
            const int = (a, b) => a + Math.floor(r() * (b - a + 1))
            const pick = (l) => l[int(0, l.length - 1)]
            const sel = [':last-child', ':nth-last-child(2)', ':nth-last-child(-n+3)', ':nth-last-child(odd)', ':only-child', ':nth-last-child(n+2)']
            const c = `m${sd}`
            const one = () => `${pick(['ux', 'uy', 'ux'])} ${pick([150, 400, 1000])}ms linear ${pick([0, 0, 100, -130])}ms ${pick(['1', '3', 'infinite', '1.5'])} ${pick(['normal', 'alternate', 'reverse'])} ${pick(['none', 'both', 'forwards'])}`
            const rules = []
            const trans = r() < 0.5
            for (let k = 0, m = int(1, 3); k < m; k++) rules.push(`.${c} > ${pick(sel)}${r() < 0.25 ? '::before' : ''} { animation: ${Array.from({ length: pick([1, 1, 2]) }, one).join(', ')} }`)
            if (trans) rules.push(`.${c} > * { transition: margin-left ${pick([200, 500])}ms linear ${pick([0, 0, 100])}ms } .${c}.t > ${pick(sel)} { margin-left: 50px } .${c}.u > ${pick(sel)} { margin-left: 90px }`)
            const s = sheetOf(`@keyframes ux { from { translate: 0px } to { translate: 100px } } @keyframes uy { from { text-indent: 0px } to { text-indent: 100px } } .${c} > *::before { content: 'x'; display: block; height: 3px } .${c}.held > *, .${c}.held > *::before { animation-play-state: paused !important } .${c}.off > *, .${c}.off > *::before { animation: none !important } ${rules.join('\n')}`)
            const ids = Array.from({ length: int(3, 7) }, (_, i) => `k${i}`)
            const host = make('position:absolute;left:0;top:0;width:900px')
            const mc = createManualClock()
            const strict = r() < 0.2
            const mk = (mode) => {
                const box = make('', host)
                const p = page(box, mode, ids, { list: c, mc, strict, exit: 0.08 })
                const got = []
                for (const t of KINDS) box.addEventListener(t, (e) => got.push(`${t} ${e.target.dataset.id}${e.pseudoElement} ${e.animationName ?? e.propertyName} ${Math.round(e.elapsedTime * 10) / 10}`))
                return { p, box, got, list: box.firstChild }
            }
            batch.push({ sd, r, int, pick, s, ids, shown: [...ids], host, mc, both: [mk('sync'), mk('popLayout')], log: [], rules, seen: [[], []], stop: false })
        }
        await raf(); await raf()
        for (let t = 0; t < 7; t++) {
            for (const b of batch) {
                if (b.stop) continue
                const { int, pick, r } = b
                const act = (what, op) => { b.log.push(what); for (const x of b.both) op(x) }
                for (let k = 0, m = int(1, 3); k < m; k++) {
                    const v = int(0, 9)
                    if (v <= 5) {
                        const gone = b.shown.filter(() => r() < 0.35)
                        if (r() < 0.25) b.shown = b.ids.filter((x) => b.shown.includes(x) || r() < 0.5)
                        else b.shown = b.shown.filter((x) => !gone.includes(x))
                        const next = [...b.shown]
                        act(`show ${next.map((x) => x.slice(1)).join('')}`, (x) => x.p.show(next)); commits++
                    }
                    if (v === 6) act('held', (x) => x.list.classList.toggle('held'))
                    if (v === 7) act('off/on', (x) => { x.list.classList.add('off'); x.list.offsetWidth; x.list.getAnimations({ subtree: true }); x.list.classList.remove('off') })
                    if (v === 8) act('t', (x) => x.list.classList.toggle('t'))
                    if (v === 9) act('u', (x) => x.list.classList.toggle('u'))
                    if (r() < 0.3) { const n = int(1, 7); b.log.push(`${n} clock`); b.mc.frames(n) }
                }
                const look = (x) => Array.from(x.box.querySelectorAll('.row:not(.leaves)')).map((e) => { const c = getComputedStyle(e), p = getComputedStyle(e, '::before'); return `${e.dataset.id} ${[c.translate, c.textIndent, c.marginLeft, p.translate, p.textIndent].map((z) => z === 'none' ? 0 : Math.round(Number.parseFloat(z) * 5) / 5).join(',')}` }).join(' | ')
                const [a, z] = b.both.map(look)
                const A = a.match(/-?[\d.]+/g) ?? [], Z = z.match(/-?[\d.]+/g) ?? []
                if (A.length !== Z.length || A.some((v, i) => Math.abs(v - Z[i]) > 1)) { bad.push(`STYLE #${b.sd} ${b.log.slice(-7).join('; ')}\n        sync ${a}\n        pop  ${z}\n        ${b.rules.join(' ')}`); b.stop = true }
            }
            if (seed % 12 === 1) await sleep(batch[0].int(0, 120)); else { await raf(); if (batch[0].r() < 0.5) await sleep(batch[0].int(0, 90)) }
            for (const b of batch) b.mc.frames(b.int(0, 4))
        }
        await raf(); await raf(); await raf()
        for (const b of batch) {
            runs++
            b.mc.frames(20)
            const sort = (x) => x.got.map((g) => g.replace(/ [\d.]+$/, '')).sort()
            const [a, z] = b.both.map(sort)
            events += a.length
            if (!b.stop && a.join() !== z.join()) {
                const left = [...z]
                const less = a.filter((g) => { const i = left.indexOf(g); if (i < 0) return true; left.splice(i, 1); return false })
                for (const g of less) kinds[`lost ${g.split(' ')[0]}`] = (kinds[`lost ${g.split(' ')[0]}`] ?? 0) + 1
                for (const g of left) kinds[`more ${g.split(' ')[0]}`] = (kinds[`more ${g.split(' ')[0]}`] ?? 0) + 1
                bad.push(`EVENTS #${b.sd} ${b.log.join('; ')}\n        lost ${less.slice(0, 4).join(' & ')} more ${left.slice(0, 4).join(' & ')}\n        ${b.rules.join(' ')}`)
            }
            for (const x of b.both) x.p.end()
            b.host.remove(); b.s.remove()
        }
    }
    hs.restore()
    say(`runs ${runs} commits ${commits} events ${events} bad ${bad.length} ${JSON.stringify(kinds)}\n    ${bad.slice(0, 9).join('\n    ')}`)
}

/** What the page itself does to an animation in the same frames as an exit: ends it, starts it anew, lets another of the name run. */
export async function E_PAGE() {
    const hs = hush()
    const s = sheetOf(`
      @keyframes ux { from { translate: 0px } to { translate: 100px } }
      .list > :last-child { animation: ux 2s linear } .list.quick > :last-child { animation: ux 30ms linear }
      .list.off > * { animation: none !important } .list.hide > :last-child { display: none }
      .list .row.again { animation: none }`)
    const out = {}
    const acts = {
        nothing: () => {}, off: (x) => x.list.classList.add('off'), hide: (x) => x.list.classList.add('hide'),
        restart: (x) => { x.list.classList.add('off'); x.list.offsetWidth; x.list.classList.remove('off') },
        'cancel()': (x) => x.d.getAnimations()[0]?.cancel(), 'finish()': (x) => x.d.getAnimations()[0]?.finish(),
        'seek to the end': (x) => { const a = x.d.getAnimations()[0]; if (a) a.currentTime = 1995 },
    }
    for (const [name, act] of Object.entries(acts)) for (const when of ['before', 'after', 'microtask', 'next frame', '3rd frame']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        const both = ['sync', 'popLayout'].map((mode) => {
            const box = make('', host)
            const p = page(box, mode, ['a', 'b', 'c', 'd'])
            const d = box.querySelector('[data-id=d]')
            const got = []
            return { p, box, d, got, list: box.firstChild }
        })
        await raf(); await raf(); await sleep(60)
        for (const x of both) for (const t of KINDS) x.box.addEventListener(t, (e) => { if (e.target === x.d) got(x, t) })
        function got(x, t) { x.got.push(t.replace('animation', '')) }
        for (const x of both) {
            if (when === 'before') act(x)
            x.p.show(['a', 'c', 'd'])
            if (when === 'after') act(x)
        }
        if (when === 'microtask') { await Promise.resolve(); await Promise.resolve(); both.forEach(act) }
        if (when === 'next frame') { await raf(); both.forEach(act) }
        if (when === '3rd frame') { await raf(); await raf(); await raf(); both.forEach(act) }
        await sleep(120)
        const [a, b] = both.map((x) => `${x.got.join()} ${x.d.getAnimations().map((z) => `${z.playState} ${Math.round(z.currentTime / 60)}`).join()}`)
        out[`${name}, ${when}`] = a === b ? 'same' : `sync ${a} | pop ${b}`
        for (const x of both) x.p.end()
        host.remove()
    }
    s.remove(); hs.restore()
    say(lines(out))
}

/** The list in a shadow root, or one beside it: what its own listeners are told. */
export async function E_SHADOW() {
    const hs = hush()
    const css = `
      @keyframes ux { from { translate: 0px } to { translate: 100px } }
      .s1 > :last-child { animation: ux 2s linear } .s2 > :last-child { animation: ux 30ms linear both }
      .s3 > * { transition: translate 2s linear } .s3.go > :last-child { translate: 100px 0 }`
    const out = {}
    for (const n of [1, 2, 3]) for (const mode of ['sync', 'popLayout']) for (const where of ['page', 'shadow']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        const root = where === 'shadow' ? host.attachShadow({ mode: 'open' }) : host
        const s = sheetOf(css, root)
        const into = document.createElement('div')
        root.append(into)
        const p = page(host, mode, ['a', 'b', 'c', 'd'], { into, list: `s${n}` })
        const d = into.querySelector('[data-id=d]')
        await raf(); await raf()
        into.firstChild.classList.add('go')
        await sleep(100)
        const got = []
        for (const t of KINDS) into.addEventListener(t, (e) => { if (e.target === d) got.push(t) })
        const was = d.getAnimations().map((a) => Math.round(a.currentTime)).join()
        p.show(['a', 'c', 'd'])
        const now = d.getAnimations().map((a) => Math.round(a.currentTime)).join()
        await sleep(100)
        out[`s${n} ${where} ${mode}`] = `${was} -> ${now} told ${got.join() || '-'}`
        p.end(); host.remove(); s.remove()
    }
    hs.restore()
    say(lines(out))
}

/** Scroll-driven animations of the page, as another child is lifted out somewhere. */
export async function V_SCROLL() {
    const hs = hush()
    const out = { supports: CSS.supports('animation-timeline: view()') }
    const s = sheetOf(`
      @keyframes ux { from { translate: 0px } to { translate: 100px } }
      .x1 .far { animation: ux linear both; animation-timeline: view(); }
      .x2 .far { animation: ux linear both; animation-timeline: view(); animation-range: entry 0% cover 50%; }
      .x3 .far { animation: ux linear both; animation-timeline: scroll(nearest); }
      .x4 .list > :last-child { animation: ux linear both; animation-timeline: view(); }
      .x5 .far { animation: ux linear both; animation-timeline: scroll(nearest); animation-range: 50px 200px; }
      .x6 .far { animation: ux linear both; animation-timeline: view(); animation-range: entry 0px exit 100%; }`)
    for (const n of [1, 2, 3, 4, 5, 6]) {
        const both = ['sync', 'popLayout'].map((mode) => {
            const host = make('position:absolute;left:0;top:0;width:300px;height:200px;overflow:auto')
            host.className = `x${n}`
            const box = make('', host)
            const p = page(box, mode, ['a', 'b', 'c', 'd'], { css: { height: 50 } })
            const far = make('height:60px;margin-top:20px', host)
            far.className = 'far'
            const tail = make('height:500px', host)
            return { host, p, far, tail, d: box.querySelector('[data-id=d]') }
        })
        const see = () => both.map((x) => { const e = n === 4 ? x.d : x.far; return [getComputedStyle(e).translate, rect(e)[1], e.getAnimations().map((a) => `${a.playState} ${a.currentTime?.value !== undefined ? r1(a.currentTime.value) : a.currentTime}`).join()].join(' ') })
        const row = []
        const note = (what) => { const [a, b] = see(); row.push(`${what}: ${a === b ? `same ${a}` : `SYNC ${a} POP ${b}`}`) }
        const all = async (op) => { both.forEach(op); await raf(); await raf(); await raf() }
        await all((x) => { x.host.scrollTop = 60 }); note('start')
        await all((x) => x.p.show(['a', 'c', 'd'])); note('left')
        await all((x) => x.p.mc.frames(20)); note('gone')
        await all((x) => { x.host.scrollTop = 20 }); note('scrolled')
        await all((x) => { x.host.style.height = '120px' }); note('lower')
        await all((x) => { x.tail.style.height = '900px' }); note('longer')
        await all((x) => { x.far.style.height = '120px' }); note('taller')
        out[`x${n}`] = row.join('\n       ')
        for (const x of both) { x.p.end(); x.host.remove() }
    }
    s.remove(); hs.restore()
    say(lines(out))
}

/** Random styles of an item, by its `style` and by the sheet, in random parents: lifted it is where it was; turned back all is as in sync. */
export async function S_MODEL() {
    const hs = hush()
    const bad = []
    const why = {}
    let n = 0, lifts = 0
    const t0 = performance.now()
    for (let seed = 1; performance.now() - t0 < 40000 && seed < 3000; seed++) {
        const r = rng(seed * 13 + 5)
        const int = (a, b) => a + Math.floor(r() * (b - a + 1))
        const pick = (l) => l[int(0, l.length - 1)]
        const len = () => pick([`${int(0, 20)}px`, `${int(-6, 9)}px`, `${int(1, 9)}%`, 'auto', '1em', int(0, 14), 0, '0px', 'calc(2% + 3px)'])
        const POOL = { marginTop: len, marginBottom: len, marginLeft: len, marginRight: len, margin: () => pick(['4px', '3px 7px', 'auto', '0 auto', '1px 2% 3px 4px', 0, 5]), marginInline: len, marginBlock: len, marginInlineStart: len, marginInlineEnd: len, marginBlockStart: len, marginBlockEnd: len,
            top: len, left: len, right: len, bottom: len, inset: () => pick(['3px auto auto 14px', '5%', 'auto', 2]), insetInlineStart: len, insetBlock: len, insetInline: len,
            width: () => pick([50, '40%', '120px', 'auto', 'fit-content', 'max-content', '10em']), minWidth: () => pick(['30%', '100%', 20]), maxWidth: () => pick(['50%', '90%', 80]), minHeight: () => pick(['30%', 25]), maxHeight: () => pick(['20%', 18]), inlineSize: () => pick([70, '60%']), blockSize: () => pick([30, '20%']),
            padding: () => pick([4, '2%', '1px 6px']), border: () => pick(['2px solid', '0px solid', '1.5px solid']), boxSizing: () => pick(['border-box', 'content-box']), position: () => pick(['relative', 'relative', 'sticky', 'static']), aspectRatio: () => pick(['3', '1 / 2']),
            pointerEvents: () => pick(['auto', 'none']), alignSelf: () => pick(['center', 'end', 'stretch']), justifySelf: () => pick(['center', 'end']), float: () => pick(['left', 'right']), translate: () => pick(['3px 4px', '10%']), rotate: () => '5deg', scale: () => pick(['0.5', '1 2']), transform: () => pick(['skewX(4deg)', 'translateX(20%)']), transformOrigin: () => pick(['0 0', '20% 100%']), zoom: () => pick([0.5, 1.5]), display: () => pick(['block', 'flex', 'inline-block', 'table', 'grid']), direction: () => pick(['rtl', 'ltr']) }
        const names = Object.keys(POOL)
        const own = () => { const o = {}; for (let i = 0, m = int(1, 4); i < m; i++) { const k = pick(names); o[k] = POOL[k]() } if (r() < 0.6 && !('blockSize' in o) && !('height' in o)) o.height = pick([20, 20, '15%', 'auto']); return o }
        const ids = ['a', 'b', 'c', 'd']
        const looks = new Map(ids.map((id) => [id, own()]))
        const parent = pick([{ display: 'flow-root' }, { display: 'flex', flexWrap: 'wrap' }, { display: 'flex', flexDirection: 'column' }, { display: 'grid', gridTemplateColumns: '1fr 2fr' }, { display: 'flow-root', direction: 'rtl' }, { display: 'flow-root', writingMode: 'vertical-rl' }, { display: 'flow-root', writingMode: 'vertical-lr', direction: 'rtl' }, { overflow: 'auto', display: 'block', direction: pick(['rtl', 'ltr']) }, { display: 'flow-root', transform: 'rotate(7deg) scale(1.2)' }, { display: 'flow-root', padding: '3% 11px', border: '4px solid' }])
        const listCss = { ...parent, width: pick([300, '80%']), height: 260, position: pick(['relative', 'static', 'static', 'sticky']) }
        const important = r() < 0.12 ? pick(['margin-top: 9px !important', 'width: 77px !important', 'left: 6px !important; position: relative']) : ''
        const s = sheetOf(`.q${seed} > * { ${pick(['margin: 6px', 'margin: 1px 2px 3px 4px', '', 'box-sizing: border-box'])}; ${important} }`)
        const host = make('position:absolute;left:40px;top:30px;width:600px;height:500px')
        const mc = createManualClock()
        const strict = r() < 0.2
        const both = ['sync', 'popLayout'].map((mode) => { const box = make('position:absolute;left:0;top:0;width:500px;height:400px', host); return { box, p: page(box, mode, ids, { list: `q${seed}`, listCss, mc, strict, css: (id) => looks.get(id), kid: () => 'word' }) } })
        const where = (x) => ids.map((id) => { const e = x.box.querySelector(`[data-id=${id}]`); return e ? rect(e).join() : '-' })
        const far = (a, b) => Math.max(...a.split(',').map((v, i) => Math.abs(v - b.split(',')[i])))
        const first = where(both[1])
        const css0 = ids.map((id) => both[1].box.querySelector(`[data-id=${id}]`).style.cssText)
        let shown = [...ids]
        const log = []
        const fail = (kind, text) => { const k = `${kind} ${listCss.display}${listCss.position === 'static' ? ' static' : ''}`; why[k] = (why[k] ?? 0) + 1; if (bad.filter((b) => b.startsWith(kind)).length < 7) bad.push(`${kind} #${seed} ${log.join('; ')}: ${text}\n        list ${JSON.stringify(listCss)} sheet ${s.textContent}`) }
        let broken = false
        for (let t = 0; t < 3 && !broken; t++) {
            const gone = pick(shown)
            const was = where(both[1])[ids.indexOf(gone)]
            shown = shown.filter((x) => x !== gone)
            log.push(`- ${gone}`)
            for (const x of both) x.p.show(shown)
            lifts++
            const now = where(both[1])[ids.indexOf(gone)]
            if (far(was, now) > 0.7) { fail(important.includes('!') ? 'LIFT-important' : 'LIFT', `${gone} ${JSON.stringify(looks.get(gone))} ${was} -> ${now}`); broken = true }
            mc.frames(int(0, 3))
            if (r() < 0.5) await Promise.resolve()
            if (r() < 0.7 || t === 2) { shown = [...ids]; log.push('all'); for (const x of both) x.p.show(shown); await Promise.resolve(); await Promise.resolve()
                const back = where(both[1])
                back.forEach((b, i) => { if (far(first[i], b) > 0.7 && !broken) { broken = true; fail('BACK', `${ids[i]} ${JSON.stringify(looks.get(ids[i]))} ${first[i]} -> ${b}; style ${css0[i]} => ${both[1].box.querySelector(`[data-id=${ids[i]}]`).style.cssText}`) } })
            }
        }
        if (!broken) { mc.frames(20); await sleep(0); mc.frames(2); const [a, b] = both.map(where); a.forEach((v, i) => { if (v !== b[i] && far(v, b[i]) > 0.3) fail('END', `${ids[i]} sync ${v} pop ${b[i]} ${JSON.stringify(looks.get(ids[i]))}`) }) }
        n++
        for (const x of both) x.p.end()
        host.remove(); s.remove()
        if (seed % 25 === 0) await sleep(0)
    }
    hs.restore()
    say(`styles ${n} lifts ${lifts} bad ${JSON.stringify(why)} warned ${JSON.stringify([...new Set(hs.said.map((x) => x.slice(0, 110)))].slice(0, 4))}\n    ${bad.join('\n    ')}`)
}

/** A child inside one that leaves, with a CSS transition of its own size as it leaves. */
export async function S_CARRIED() {
    const hs = hush()
    const s = sheetOf(`.in { width: 200px; height: 10px; transition: width 400ms linear, margin-left 400ms linear } .in.out { width: 0px; margin-left: 100px }
      .own { min-height: 20px; transition: min-height 400ms linear, padding-top 400ms linear, border-width 400ms linear; border: 0px solid } .own.leaves { min-height: 60px; padding-top: 30px; border-width: 8px }
      .wide { width: 200px; transition: width 400ms linear } .wide.leaves { width: 50px }
      .run { width: 100px; transition: width 400ms linear } .run.big { width: 300px }`)
    const out = {}
    const t = { enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(0.1)) }
    for (const mode of ['sync', 'popLayout']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        const mc = createManualClock()
        let set
        const In = ({ k }) => { const p = usePresence(t, { clock: mc.clock }); return h('b', { ref: p.ref, className: `in${p.isPresent ? '' : ' out'}`, style: { display: 'block', ...p.style } }, k) }
        const Row = ({ id, cls }) => { const p = usePresence(t, { clock: mc.clock }); return h('div', { ref: p.ref, 'data-id': id, className: `${cls} ${p.isPresent ? '' : 'leaves'}`, style: { ...p.style } }, id === 'b' ? h(In) : id) }
        const App = () => { const [ids, go] = useState(['a', 'b', 'o', 'w', 'r', 'z']); set = go; return h('div', { style: { position: 'relative' } }, h(AnimatePresence, { mode, initial: false }, ids.map((id) => h(Row, { key: id, id, cls: { o: 'own', w: 'wide', r: 'run' }[id] ?? '' })))) }
        const root = createRoot(host)
        flushSync(() => root.render(h(App)))
        await raf(); await raf()
        const q = (x) => host.querySelector(x)
        q('[data-id=r]').classList.add('big')
        await sleep(200)
        const see = () => `in ${rect(q('.in'))} own ${rect(q('[data-id=o]'))} wide ${rect(q('[data-id=w]'))} run ${rect(q('[data-id=r]'))}`
        const row = [see()]
        flushSync(() => set(['a', 'z'])); row.push(`now ${see()}`)
        q('[data-id=r]').classList.add('big')
        await Promise.resolve(); row.push(`task ${see()}`)
        await sleep(200); row.push(`half ${see()}`)
        flushSync(() => set(['a', 'b', 'o', 'w', 'r', 'z'])); await Promise.resolve(); row.push(`back ${see()}`)
        await sleep(200); row.push(`half back ${see()}`)
        out[mode] = row.join('\n       ')
        flushSync(() => root.unmount()); host.remove()
    }
    s.remove(); hs.restore()
    say(lines(out))
}

/** What it costs: big trees beside the one that leaves, many affected by the rule, many commits. */
export async function C_COST() {
    const hs = hush()
    const s = sheetOf(`@keyframes ux { from { opacity: 0.2 } to { opacity: 1 } }
      .c2 > :nth-last-child(odd) { animation: ux 2s linear infinite } .c3 > * { transition: translate 2s linear } .c3.go > :nth-last-child(odd) { translate: 9px }
      .busy { animation: ux 2s linear infinite }`)
    const out = {}
    const cases = { 'tree of 20000': { rows: 20, kids: 1000 }, '500 by a rule': { rows: 500, list: 'c2' }, '500 transitions': { rows: 500, list: 'c3' }, 'plain 500': { rows: 500 }, '200 hosts': { rows: 200, hosts: true } }
    for (const [name, o] of Object.entries(cases)) for (const mode of ['sync', 'popLayout']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        const ids = Array.from({ length: o.rows }, (_, i) => `k${i}`)
        const inner = o.kids ? Array.from({ length: o.kids }, (_, i) => h('i', { key: i })) : null
        const p = page(host, mode, ids, { list: o.list, css: { height: 4 }, kid: o.hosts ? () => h('span', { ref: (e) => { if (e && !e.shadowRoot) e.attachShadow({ mode: 'open' }).innerHTML = '<b>x</b>' } }) : () => inner })
        await raf(); await raf()
        host.firstChild.classList.add('go')
        await sleep(120)
        const times = []
        let shown = [...ids]
        for (let i = 0; i < 10; i++) { shown = shown.filter((_, k) => k !== 2); const t = performance.now(); p.show(shown); document.body.offsetHeight; times.push(performance.now() - t); if (i % 3 === 2) await raf() }
        const t = performance.now()
        await raf(); await raf()
        out[`${name} ${mode}`] = `10 commits ${times.map((x) => Math.round(x)).join()} then two frames ${Math.round(performance.now() - t)}`
        p.end(); host.remove(); await raf()
    }
    s.remove(); hs.restore()
    say(lines(out))
}

/** E_MODEL with what a page does in truth: exits at any time, the page's own changes apart from them by some frames. Times are compared, not pictures. */
export async function E_MODEL2() {
    const hs = hush()
    const bad = [], kinds = {}
    let events = 0, runs = 0, commits = 0, looked = 0
    const t0 = performance.now()
    for (let seed = 1; performance.now() - t0 < 50000; seed += 8) {
        const batch = []
        for (let q = 0; q < 8; q++) {
            const sd = seed + q
            const r = rng(sd * 11 + 3)
            const int = (a, b) => a + Math.floor(r() * (b - a + 1))
            const pick = (l) => l[int(0, l.length - 1)]
            const sel = [':last-child', ':nth-last-child(2)', ':nth-last-child(-n+3)', ':nth-last-child(odd)', ':only-child', ':nth-last-child(n+2)']
            const c = `m${sd}`
            const names = ['ux', 'uy', 'uz']
            const one = () => `${pick(names)} ${pick([300, 1000, 2500])}ms linear ${pick([0, 0, 250, -130])}ms ${pick(['1', '3', 'infinite', '1.5'])} ${pick(['normal', 'alternate', 'reverse'])} ${pick(['none', 'both', 'forwards'])}`
            const rules = []
            for (let k = 0, m = int(1, 3); k < m; k++) rules.push(`.${c} > ${pick(sel)}${r() < 0.25 ? '::before' : ''} { animation: ${Array.from({ length: pick([1, 1, 2]) }, one).join(', ')} }`)
            if (r() < 0.5) rules.push(`.${c} > * { transition: margin-left ${pick([300, 900])}ms linear ${pick([0, 0, 200])}ms } .${c}.t > ${pick(sel)} { margin-left: 50px } .${c}.u > ${pick(sel)} { margin-left: 90px }`)
            const s = sheetOf(`@keyframes ux { from { translate: 0px } to { translate: 100px } } @keyframes uy { from { text-indent: 0px } to { text-indent: 100px } } @keyframes uz { from { color: red } } .${c} > *::before { content: 'x'; display: block; height: 3px } .${c}.held > *, .${c}.held > *::before { animation-play-state: paused !important } ${rules.join('\n')}`)
            const ids = Array.from({ length: int(3, 8) }, (_, i) => `k${i}`)
            const host = make('position:absolute;left:0;top:0;width:900px')
            const mc = createManualClock()
            const strict = r() < 0.2
            const mk = (mode) => {
                const box = make('', host)
                const p = page(box, mode, ids, { list: c, mc, strict, exit: 0.08 })
                const got = []
                for (const t of KINDS) box.addEventListener(t, (e) => got.push(`${t} ${e.target.dataset.id}${e.pseudoElement} ${e.animationName ?? e.propertyName}`))
                return { p, box, got, list: box.firstChild }
            }
            batch.push({ sd, r, int, pick, s, ids, shown: [...ids], host, mc, both: [mk('sync'), mk('popLayout')], log: [], rules, stop: false, calm: 0 })
        }
        await raf(); await raf(); await raf(); await raf()
        for (let t = 0; t < 8; t++) {
            for (const b of batch) {
                if (b.stop) continue
                const { int, pick, r } = b
                const act = (what, op) => { b.log.push(what); for (const x of b.both) op(x) }
                if (r() < 0.65) for (let k = 0, m = pick([1, 1, 2, 3]); k < m; k++) {
                    if (r() < 0.2) b.shown = b.ids.filter((x) => b.shown.includes(x) || r() < 0.4)
                    else if (b.shown.length) { const gone = b.shown.filter(() => r() < 0.3); if (!gone.length) gone.push(pick(b.shown)); b.shown = b.shown.filter((x) => !gone.includes(x)) }
                    const next = [...b.shown]
                    act(`show ${next.map((x) => x.slice(1)).join('')}`, (x) => x.p.show(next)); commits++
                }
                else { const v = pick(['held', 't', 'u']); act(v, (x) => x.list.classList.toggle(v)) }
                const look = (x) => Array.from(x.box.querySelectorAll('.row:not(.leaves)')).flatMap((e) => e.getAnimations({ subtree: true }).map((a) => ({ k: `${e.dataset.id}${a.effect.pseudoElement ?? ''} ${a.animationName ?? a.transitionProperty}`, t: a.currentTime, s: a.playState, left: a.effect.getComputedTiming().endTime - a.currentTime }))).sort((a, z) => (a.k < z.k ? -1 : a.k > z.k ? 1 : a.t - z.t))
                const [a, z] = b.both.map(look)
                const open = (l) => l.filter((x) => x.left > 70)
                const A = open(a), Z = open(z)
                looked += A.length
                const wrong = []
                for (const x of A) if (!z.some((y) => y.k === x.k && Math.abs(y.t - x.t) <= 60 && (y.s === x.s))) wrong.push(`sync ${x.k} ${Math.round(x.t)} ${x.s}`)
                for (const y of Z) if (!a.some((x) => y.k === x.k && Math.abs(y.t - x.t) <= 60 && (y.s === x.s))) wrong.push(`pop ${y.k} ${Math.round(y.t)} ${y.s}`)
                if (wrong.length) { bad.push(`TIME #${b.sd} ${b.log.slice(-8).join('; ')}\n        ${wrong.slice(0, 5).join(' & ')}\n        ${b.rules.join(' ')}`); b.stop = true }
            }
            const wait = 4 + batch[0].int(0, 12)
            for (let f = 0; f < wait; f++) await raf()
            for (const b of batch) b.mc.frames(b.int(0, 9))
            await raf(); await raf(); await raf()
        }
        for (const b of batch) {
            runs++
            const [a, z] = b.both.map((x) => [...x.got].sort())
            events += a.length
            if (!b.stop && a.join() !== z.join()) {
                const left = [...z]
                const less = a.filter((g) => { const i = left.indexOf(g); if (i < 0) return true; left.splice(i, 1); return false })
                // one that came to its end as the last look was made
                for (const [w, l] of [['lost', less], ['more', left]]) for (const g of l) { const k = `${w} ${g.split(' ')[0]}`; kinds[k] = (kinds[k] ?? 0) + 1 }
                bad.push(`EVENTS #${b.sd} ${b.log.join('; ')}\n        lost ${less.slice(0, 4).join(' & ')} more ${left.slice(0, 4).join(' & ')}\n        ${b.rules.join(' ')}`)
            }
            for (const x of b.both) x.p.end()
            b.host.remove(); b.s.remove()
        }
    }
    hs.restore()
    const few = (k) => bad.filter((x) => x.startsWith(k))
    say(`runs ${runs} commits ${commits} events ${events} looked at ${looked}; times wrong ${few('TIME').length}, events wrong ${few('EVENTS').length} ${JSON.stringify(kinds)}\n    ${[...few('TIME').slice(0, 6), ...few('EVENTS').slice(0, 6)].join('\n    ')}`)
}

export async function E_MODEL3() {
    const hs = hush()
    const bad = [], kinds = {}
    let events = 0, runs = 0, commits = 0, looked = 0
    const t0 = performance.now()
    for (let seed = 1; performance.now() - t0 < 50000; seed += 8) {
        const batch = []
        for (let q = 0; q < 8; q++) {
            const sd = seed + q
            const r = rng(sd * 11 + 3)
            const int = (a, b) => a + Math.floor(r() * (b - a + 1))
            const pick = (l) => l[int(0, l.length - 1)]
            const sel = [':last-child', ':nth-last-child(2)', ':nth-last-child(-n+3)', ':nth-last-child(odd)', ':only-child', ':nth-last-child(n+2)']
            const c = `m${sd}`
            const names = ['ux', 'uy', 'uz']
            const one = () => `${pick(names)} ${pick([300, 1000, 2500])}ms linear ${pick([0, 0, 250, -130])}ms ${pick(['1', '3', 'infinite', '1.5'])} ${pick(['normal', 'alternate', 'reverse'])} ${pick(['none', 'both', 'forwards'])}`
            const rules = []
            for (let k = 0, m = int(1, 3); k < m; k++) rules.push(`.${c} > ${pick(sel)}${r() < 0.25 ? '::before' : ''} { animation: ${Array.from({ length: pick([1, 1, 2]) }, one).join(', ')} }`)
            if (r() < 0.5) rules.push(`.${c} > * { transition: outline-offset ${pick([300, 900])}ms linear ${pick([0, 0, 200])}ms } .${c}.t > ${pick(sel)} { outline-offset: 50px } .${c}.u > ${pick(sel)} { outline-offset: 90px }`)
            const s = sheetOf(`@keyframes ux { from { translate: 0px } to { translate: 100px } } @keyframes uy { from { text-indent: 0px } to { text-indent: 100px } } @keyframes uz { from { color: red } } .${c} > *::before { content: 'x'; display: block; height: 3px } .${c}.held > *, .${c}.held > *::before { animation-play-state: paused !important } ${rules.join('\n')}`)
            const ids = Array.from({ length: int(3, 8) }, (_, i) => `k${i}`)
            const host = make('position:absolute;left:0;top:0;width:900px')
            const mc = createManualClock()
            const strict = r() < 0.2
            const mk = (mode) => {
                const box = make('', host)
                const p = page(box, mode, ids, { list: c, mc, strict, exit: 0.08 })
                const got = []
                for (const t of KINDS) box.addEventListener(t, (e) => got.push(`${t} ${e.target.dataset.id}${e.pseudoElement} ${e.animationName ?? e.propertyName}`))
                return { p, box, got, list: box.firstChild }
            }
            batch.push({ sd, r, int, pick, s, ids, shown: [...ids], host, mc, both: [mk('sync'), mk('popLayout')], log: [], rules, stop: false, calm: 0 })
        }
        await raf(); await raf(); await raf(); await raf()
        for (let t = 0; t < 8; t++) {
            for (const b of batch) {
                if (b.stop) continue
                const { int, pick, r } = b
                const act = (what, op) => { b.log.push(what); for (const x of b.both) op(x) }
                if (r() < 0.65) for (let k = 0, m = pick([1, 1, 2, 3]); k < m; k++) {
                    if (r() < 0.2) b.shown = b.ids.filter((x) => b.shown.includes(x) || r() < 0.4)
                    else if (b.shown.length) { const gone = b.shown.filter(() => r() < 0.3); if (!gone.length) gone.push(pick(b.shown)); b.shown = b.shown.filter((x) => !gone.includes(x)) }
                    const next = [...b.shown]
                    act(`show ${next.map((x) => x.slice(1)).join('')}`, (x) => x.p.show(next)); commits++
                }
                else { const v = pick(['held', 't', 'u']); act(v, (x) => x.list.classList.toggle(v)) }
                const look = (x) => Array.from(x.box.querySelectorAll('.row:not(.leaves)')).flatMap((e) => e.getAnimations({ subtree: true }).map((a) => ({ k: `${e.dataset.id}${a.effect.pseudoElement ?? ''} ${a.animationName ?? a.transitionProperty}`, t: a.currentTime, s: a.playState, left: a.effect.getComputedTiming().endTime - a.currentTime }))).sort((a, z) => (a.k < z.k ? -1 : a.k > z.k ? 1 : a.t - z.t))
                const [a, z] = b.both.map(look)
                const open = (l) => l.filter((x) => x.left > 70)
                const A = open(a), Z = open(z)
                looked += A.length
                const wrong = []
                for (const x of A) if (!z.some((y) => y.k === x.k && Math.abs(y.t - x.t) <= 60 && (y.s === x.s))) wrong.push(`sync ${x.k} ${Math.round(x.t)} ${x.s}`)
                for (const y of Z) if (!a.some((x) => y.k === x.k && Math.abs(y.t - x.t) <= 60 && (y.s === x.s))) wrong.push(`pop ${y.k} ${Math.round(y.t)} ${y.s}`)
                if (wrong.length) { bad.push(`TIME #${b.sd} ${b.log.slice(-8).join('; ')}\n        ${wrong.slice(0, 5).join(' & ')}\n        ${b.rules.join(' ')}`); b.stop = true }
            }
            const wait = 4 + batch[0].int(0, 12)
            for (let f = 0; f < wait; f++) await raf()
            for (const b of batch) b.mc.frames(b.int(0, 9))
            await raf(); await raf(); await raf()
        }
        for (const b of batch) {
            runs++
            const [a, z] = b.both.map((x) => [...x.got].sort())
            events += a.length
            if (!b.stop && a.join() !== z.join()) {
                const left = [...z]
                const less = a.filter((g) => { const i = left.indexOf(g); if (i < 0) return true; left.splice(i, 1); return false })
                // one that came to its end as the last look was made
                for (const [w, l] of [['lost', less], ['more', left]]) for (const g of l) { const k = `${w} ${g.split(' ')[0]}`; kinds[k] = (kinds[k] ?? 0) + 1 }
                bad.push(`EVENTS #${b.sd} ${b.log.join('; ')}\n        lost ${less.slice(0, 4).join(' & ')} more ${left.slice(0, 4).join(' & ')}\n        ${b.rules.join(' ')}`)
            }
            for (const x of b.both) x.p.end()
            b.host.remove(); b.s.remove()
        }
    }
    hs.restore()
    const few = (k) => bad.filter((x) => x.startsWith(k))
    say(`runs ${runs} commits ${commits} events ${events} looked at ${looked}; times wrong ${few('TIME').length}, events wrong ${few('EVENTS').length} ${JSON.stringify(kinds)}\n    ${[...few('TIME').slice(0, 6), ...few('EVENTS').slice(0, 6)].join('\n    ')}`)
}

/** An item is taken out of the list in the handler of an event of one that stays (or as that event's frame goes on). */
export async function E_ENDS() {
    const hs = hush()
    const s = sheetOf(`
      @keyframes ux { from { translate: 0px } to { translate: 100px } }
      .n1 > * { transition: translate 250ms linear } .n1.go > :last-child { translate: 100px 0 }
      .n2 > * { transition: translate 250ms linear } .n2 > :last-child { translate: 100px 0 } .n2.go > * { translate: 0px 0 }
      .n3.go > :last-child { animation: ux 250ms linear }
      .n4.go > :last-child { animation: ux 250ms linear both }
      .n5.go > :last-child { animation: ux 250ms linear infinite alternate }
      .n6 > * { transition: margin-left 250ms linear } .n6.go > :nth-last-child(-n+2) { margin-left: 100px }
      .n7 > * { transition: opacity 250ms linear } .n7.go > :last-child { opacity: 0.2 }`)
    const out = {}
    const ids = ['a', 'b', 'c', 'd']
    for (const n of [1, 2, 3, 4, 5, 6, 7]) for (const at of ['handler', 'frame of it', 'task after', '4 frames after']) for (const mode of ['sync', 'popLayout']) {
        const host = make('position:absolute;left:0;top:0;width:400px')
        const p = page(host, mode, ids, { list: `n${n}` })
        const d = host.querySelector('[data-id=d]')
        const list = host.firstChild
        await raf(); await raf(); await sleep(20)
        const got = []
        for (const t of KINDS) host.addEventListener(t, (e) => { if (e.target === d) got.push(t.replace('animation', 'a-').replace('transition', 't-')) })
        let left = false
        const leave = () => { if (!left) { left = true; got.push('|'); p.show(['a', 'c', 'd']) } }
        const type = [1, 2, 6, 7].includes(n) ? 'transitionend' : n === 5 ? 'animationiteration' : 'animationend'
        host.addEventListener(type, (e) => {
            if (e.target !== d || left) return
            if (at === 'handler') leave()
            if (at === 'frame of it') requestAnimationFrame(leave)
            if (at === 'task after') setTimeout(leave, 0)
            if (at === '4 frames after') requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(leave))))
        })
        list.classList.add('go')
        const see = () => (n === 7 ? r1(getComputedStyle(d).opacity * 100) : Math.round(rect(d)[0]))
        const t0 = performance.now()
        while (!left && performance.now() - t0 < 900) await raf()
        const row = [see()]
        for (let f = 0; f < 22; f++) { await raf(); row.push(see()) }
        const spread = n === 5 ? '' : Math.max(...row) - Math.min(...row)
        out[`n${n} ${at} ${mode}`] = `${spread > 1 ? `MOVES ${row.join(' ')}` : n === 5 ? 'loop' : `still at ${row[0]}`} told ${got.join()}`
        p.end(); host.remove()
    }
    s.remove(); hs.restore()
    say(lines(out))
}

/** One minimal case for each thing found, for the same run on older commits. */
export async function B_SET() {
    const hs = hush()
    const out = {}
    const turn = async (name, css, o = {}) => {
        const host = make('position:absolute;left:40px;top:10px;width:500px')
        const p = page(host, 'popLayout', ['a', 'b', 'c'], { css: () => css, listCss: o.listCss })
        await raf(); await raf()
        const b = host.querySelector('[data-id=b]')
        const c = host.querySelector('[data-id=c]')
        const was = [rect(b).join(), rect(c).join()]
        p.show(['a', 'c'])
        const lifted = rect(b).join()
        p.mc.frame(16); await raf()
        p.show(['a', 'b', 'c'])
        for (let i = 0; i < 20; i++) { p.mc.frame(16); await sleep(0) }
        const now = [rect(b).join(), rect(c).join()]
        out[name] = `${was[0] === lifted ? 'lift ok' : `LIFT ${was[0]} -> ${lifted}`}; ${was.join() === now.join() ? 'back ok' : `BACK ${was.join(' ; ')} -> ${now.join(' ; ')}`}`
        p.end(); host.remove()
    }
    await turn('margin 0 + marginInline auto', { margin: 0, marginInline: 'auto', width: 200, height: 20 })
    await turn('margin 8 + marginInlineStart 24', { margin: 8, marginInlineStart: 24, height: 20 })
    await turn('margin 0 auto + marginBlockEnd 12', { margin: '0 auto', marginBlockEnd: 12, width: 200, height: 20 })
    await turn('marginTop + marginBlock', { marginTop: 3, marginBlock: 9, height: 20 })
    await turn('inset 0 + insetInlineStart 10', { position: 'relative', inset: 0, insetInlineStart: 10, height: 20 })
    await turn('minWidth 100%, static list', { minWidth: '100%', height: 20 }, { listCss: { position: 'static', width: 300 } })
    await turn('minWidth 100%, padded list', { minWidth: '100%', height: 20 }, { listCss: { padding: 16, width: 300 } })
    await turn('minHeight 50%, static list', { minHeight: '50%' }, { listCss: { position: 'static', width: 300, height: 200 } })
    await turn('maxWidth 50%, static list', { maxWidth: '50%', height: 20 }, { listCss: { position: 'static', width: 300 } })
    await turn('maxHeight 30%, padded list', { maxHeight: '30%', height: 90 }, { listCss: { padding: 16, width: 300, height: 200 } })
    await turn('aspectRatio 1, height 20 with a word', { aspectRatio: '1 / 1', width: 30 }, {})
    // the bar that shows how far the page is read, and an exit anywhere on it
    const bar = async (name, css, pos) => {
        const s = sheetOf(`@keyframes grow { from { width: 0px } to { width: 100px } } .bar { position: fixed; top: 0; left: 0; height: 4px; animation: grow linear both; ${css} } .bar2 .list > * { animation: grow linear both; animation-timeline: view() }`)
        const tall = make('position:absolute;left:0;top:0;width:200px')
        const host = make('', tall)
        if (pos) host.className = 'bar2'
        const p = page(host, 'popLayout', ['a', 'b', 'c', 'd', 'e', 'f'], { css: { height: 200 } })
        make('height:1500px', tall)
        const el = make('', document.body); el.className = 'bar'
        const e = pos ? host.querySelector('[data-id=f]') : el
        window.scrollTo(0, 500); await raf(); await raf(); await raf()
        const w = () => r1(Number.parseFloat(getComputedStyle(e).width))
        const row = [w()]
        for (const shown of [['a', 'c', 'd', 'e', 'f'], ['a', 'd', 'e', 'f'], ['a', 'e', 'f']]) { p.show(shown); p.mc.frames(20); await raf(); await raf(); row.push(w()) }
        window.scrollTo(0, 400); await raf(); await raf()
        row.push(`at 400: ${w()}`)
        // the same, made anew: what is right
        el.remove(); document.body.append(el); if (pos) { host.style.display = 'none'; host.offsetWidth; host.style.display = '' }
        window.scrollTo(0, 400); await raf(); await raf()
        row.push(`due ${w()}`)
        window.scrollTo(0, 0); el.remove(); p.end(); tall.remove(); s.remove()
        out[name] = row.join(' ')
    }
    if (CSS.supports('animation-timeline: scroll()')) { await bar('scroll bar of the page', 'animation-timeline: scroll(root)'); await bar('rows by view()', 'animation: none', true) }
    // a component inside an item that leaves, with a transition of its own width
    const s = sheetOf('.in { width: 200px; transition: width 300ms linear } .in.out { width: 0px }')
    const host = make('position:absolute;left:0;top:0;width:400px')
    const mc = createManualClock()
    const t = { enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(0.1)) }
    let set
    const In = () => { const p = usePresence(t, { clock: mc.clock }); return h('b', { ref: p.ref, className: `in${p.isPresent ? '' : ' out'}`, style: { display: 'block', height: 9, ...p.style } }) }
    const Row = () => { const p = usePresence(t, { clock: mc.clock }); return h('div', { ref: p.ref, style: { ...p.style } }, h(In)) }
    const App = () => { const [on, go] = useState(true); set = go; return h(AnimatePresence, { mode: 'popLayout', initial: false }, on ? h(Row, { key: 1 }) : null) }
    const root = createRoot(host)
    flushSync(() => root.render(h(App)))
    await raf(); await raf()
    const inner = host.querySelector('.in')
    flushSync(() => set(false))
    const row = [rect(inner)[2]]
    for (let i = 0; i < 4; i++) { await sleep(50); row.push(rect(inner)[2]) }
    out['width of one inside'] = row.join(' ')
    flushSync(() => root.unmount()); host.remove(); s.remove()
    hs.restore()
    say(lines(out))
}

/** Whether an item that stays is left paused with no rule or script that pauses it. */
export async function E_PAUSED() {
    const hs = hush()
    const out = []
    const V = {
        same2: '.pz > :nth-last-child(odd) { animation: ux 300ms linear -130ms 1 alternate none, ux 300ms linear -130ms infinite reverse none } .pz > :nth-last-child(2) { animation: ux 1000ms linear 0ms 1 reverse both }',
        names2: '.pz > :nth-last-child(odd) { animation: ux 300ms linear -130ms 1 alternate none, uy 300ms linear -130ms infinite reverse none } .pz > :nth-last-child(2) { animation: ux 1000ms linear 0ms 1 reverse both }',
        one: '.pz > :nth-last-child(odd) { animation: ux 300ms linear infinite } .pz > :nth-last-child(2) { animation: ux 1000ms linear 0ms 1 both }',
        last: '.pz > :last-child { animation: ux 2000ms linear infinite } .pz > :nth-last-child(2) { animation: ux 300ms linear 1 both }',
        spin: '.pz > :nth-last-child(odd) { animation: ux 2s linear infinite } .pz > :nth-last-child(even) { animation: ux 1s linear infinite reverse }',
    }
    for (const [name, css] of Object.entries(V)) for (const mode of ['sync', 'popLayout']) {
        const s = sheetOf(`@keyframes ux { from { translate: 0px } to { translate: 100px } } @keyframes uy { from { text-indent: 0px } to { text-indent: 100px } } ${css}`)
        let paused = 0, looks = 0, stuck = 0, first = ''
        const runs = []
        for (let k = 0; k < 12; k++) {
            const host = make(`position:absolute;left:${k * 60}px;top:0;width:400px`)
            const mc = createManualClock()
            const ids = ['a', 'b', 'c', 'd', 'e', 'f']
            runs.push({ k, host, mc, r: rng(k * 7 + 1), ids, shown: [...ids], log: [], p: page(host, mode, ids, { list: 'pz', mc, exit: 0.08 }) })
        }
        for (let t = 0; t < 8; t++) {
            for (let f = 0; f < 5 + (t * 5) % 9; f++) await raf()
            for (const x of runs) {
                x.shown = x.ids.filter((i) => (x.shown.includes(i) ? x.r() < 0.75 : x.r() < 0.4))
                if (!x.shown.length) x.shown = ['a', 'f']
                x.log.push(x.shown.join(''))
                x.p.show([...x.shown])
            }
            for (let f = 0; f < 3; f++) await raf()
            for (const x of runs) x.mc.frames(6)
            await raf(); await raf()
            for (const x of runs) for (const e of x.host.querySelectorAll('.row')) for (const a of e.getAnimations()) { looks++; if (a.playState === 'paused') { paused++; first ||= `#${x.k} ${x.log.join(' ')} ${e.dataset.id} ${a.animationName} ${r1(a.currentTime)}` } }
        }
        const at = runs.flatMap((x) => [...x.host.querySelectorAll('.row')].flatMap((e) => e.getAnimations().filter((a) => a.playState === 'paused').map((a) => [a, a.currentTime])))
        await sleep(400)
        for (const [a, was] of at) if (a.playState === 'paused' && a.currentTime === was) stuck++
        out.push(`${name} ${mode}: looked ${looks} paused ${paused} still paused 400 ms later ${stuck} ${first}`)
        for (const x of runs) { x.p.end(); x.host.remove() }
        s.remove()
    }
    hs.restore()
    say(`\n      ${out.join('\n      ')}`)
}

/** An animation of an item that stays was over when another left; then another rule gives the same keyframes again. */
export async function E_LOST() {
    const hs = hush()
    const out = []
    const V = {
        again: ['.lo > :last-child { animation: ux 300ms linear } .lo.again > :last-child { animation: ux 1s linear infinite }', true],
        both: ['.lo > :last-child { animation: ux 300ms linear } .lo.again > :last-child { animation: ux 400ms linear both }', true],
        hover: ['.lo > :last-child { animation: ux 300ms linear 2 } .lo.again > :last-child { animation-iteration-count: infinite }', true],
        place: ['.lo > :nth-last-child(odd) { animation: ux 300ms linear } .lo > :nth-last-child(2) { animation: ux 1s linear infinite }', false],
    }
    for (const [name, [css, toggle]] of Object.entries(V)) for (const mode of ['sync', 'popLayout']) {
        const s = sheetOf(`@keyframes ux { from { translate: 0px } to { translate: 100px } } ${css}`)
        const host = make('position:absolute;left:0;top:0;width:400px')
        const mc = createManualClock()
        const p = page(host, mode, ['a', 'b', 'c', 'd'], { list: 'lo', mc, exit: 0.08 })
        await sleep(500)
        p.show(toggle ? ['a', 'c', 'd'] : ['a', 'b', 'd'])
        await raf(); await raf(); await raf()
        mc.frames(12)
        await raf(); await raf()
        if (toggle) { host.firstChild.classList.add('again') }
        await sleep(250)
        const e = host.querySelector(toggle ? '[data-id=d]' : '[data-id=b]')
        const look = (x) => x.getAnimations().map((a) => `${a.animationName} ${a.playState}`).join()
        const t = []
        for (let k = 0; k < 4; k++) { t.push(r1(Number.parseFloat(getComputedStyle(e).translate) || 0)); await sleep(70) }
        out.push(`${name} ${mode}: [${look(e)}] at ${t.join(' ')}`)
        p.end(); host.remove(); s.remove()
    }
    hs.restore()
    say(`\n      ${out.join('\n      ')}`)
}

export async function E_SIX() {
    const hs = hush()
    const bad = [], kinds = {}
    let events = 0, runs = 0, commits = 0, looked = 0
    const t0 = performance.now()
    for (let n6 = 0, seed = 1; performance.now() - t0 < 50000; n6++, seed = [1, 25, 161][n6 % 3]) {
        const batch = []
        for (let q = 0; q < 8; q++) {
            const sd = seed + q
            const r = rng(sd * 11 + 3)
            const int = (a, b) => a + Math.floor(r() * (b - a + 1))
            const pick = (l) => l[int(0, l.length - 1)]
            const sel = [':last-child', ':nth-last-child(2)', ':nth-last-child(-n+3)', ':nth-last-child(odd)', ':only-child', ':nth-last-child(n+2)']
            const c = `m${sd}`
            const names = ['ux', 'uy', 'uz']
            const one = () => `${pick(names)} ${pick([300, 1000, 2500])}ms linear ${pick([0, 0, 250, -130])}ms ${pick(['1', '3', 'infinite', '1.5'])} ${pick(['normal', 'alternate', 'reverse'])} ${pick(['none', 'both', 'forwards'])}`
            const rules = []
            for (let k = 0, m = int(1, 3); k < m; k++) rules.push(`.${c} > ${pick(sel)}${r() < 0.25 ? '::before' : ''} { animation: ${Array.from({ length: pick([1, 1, 2]) }, one).join(', ')} }`)
            if (r() < 0.5) rules.push(`.${c} > * { transition: outline-offset ${pick([300, 900])}ms linear ${pick([0, 0, 200])}ms } .${c}.t > ${pick(sel)} { outline-offset: 50px } .${c}.u > ${pick(sel)} { outline-offset: 90px }`)
            const s = sheetOf(`@keyframes ux { from { translate: 0px } to { translate: 100px } } @keyframes uy { from { text-indent: 0px } to { text-indent: 100px } } @keyframes uz { from { color: red } } .${c} > *::before { content: 'x'; display: block; height: 3px } .${c}.held > *, .${c}.held > *::before { animation-play-state: paused !important } ${rules.join('\n')}`)
            const ids = Array.from({ length: int(3, 8) }, (_, i) => `k${i}`)
            const host = make('position:absolute;left:0;top:0;width:900px')
            const mc = createManualClock()
            const strict = r() < 0.2
            const mk = (mode) => {
                const box = make('', host)
                const p = page(box, mode, ids, { list: c, mc, strict, exit: 0.08 })
                const got = []
                for (const t of KINDS) box.addEventListener(t, (e) => got.push(`${t} ${e.target.dataset.id}${e.pseudoElement} ${e.animationName ?? e.propertyName}`))
                return { p, box, got, list: box.firstChild }
            }
            batch.push({ sd, r, int, pick, s, ids, shown: [...ids], host, mc, both: [mk('sync'), mk('popLayout')], log: [], rules, stop: false, calm: 0 })
        }
        await raf(); await raf(); await raf(); await raf()
        for (let t = 0; t < 8; t++) {
            for (const b of batch) {
                if (b.stop) continue
                const { int, pick, r } = b
                const act = (what, op) => { b.log.push(what); for (const x of b.both) op(x) }
                if (r() < 0.65) for (let k = 0, m = pick([1, 1, 2, 3]); k < m; k++) {
                    if (r() < 0.2) b.shown = b.ids.filter((x) => b.shown.includes(x) || r() < 0.4)
                    else if (b.shown.length) { const gone = b.shown.filter(() => r() < 0.3); if (!gone.length) gone.push(pick(b.shown)); b.shown = b.shown.filter((x) => !gone.includes(x)) }
                    const next = [...b.shown]
                    act(`show ${next.map((x) => x.slice(1)).join('')}`, (x) => x.p.show(next)); commits++
                }
                else { const v = pick(['held', 't', 'u']); act(v, (x) => x.list.classList.toggle(v)) }
                const look = (x) => Array.from(x.box.querySelectorAll('.row:not(.leaves)')).flatMap((e) => e.getAnimations({ subtree: true }).map((a) => ({ k: `${e.dataset.id}${a.effect.pseudoElement ?? ''} ${a.animationName ?? a.transitionProperty}`, t: a.currentTime, s: a.playState, left: a.effect.getComputedTiming().endTime - a.currentTime }))).sort((a, z) => (a.k < z.k ? -1 : a.k > z.k ? 1 : a.t - z.t))
                const [a, z] = b.both.map(look)
                const open = (l) => l.filter((x) => x.left > 70)
                const A = open(a), Z = open(z)
                looked += A.length
                const wrong = []
                for (const x of A) if (!z.some((y) => y.k === x.k && Math.abs(y.t - x.t) <= 60 && (y.s === x.s))) wrong.push(`sync ${x.k} ${Math.round(x.t)} ${x.s}`)
                for (const y of Z) if (!a.some((x) => y.k === x.k && Math.abs(y.t - x.t) <= 60 && (y.s === x.s))) wrong.push(`pop ${y.k} ${Math.round(y.t)} ${y.s}`)
                if (wrong.length) { bad.push(`TIME #${b.sd} ${b.log.slice(-8).join('; ')}\n        ${wrong.slice(0, 5).join(' & ')}\n        ${b.rules.join(' ')}`); b.stop = true }
            }
            const wait = 4 + batch[0].int(0, 12)
            for (let f = 0; f < wait; f++) await raf()
            for (const b of batch) b.mc.frames(b.int(0, 9))
            await raf(); await raf(); await raf()
        }
        for (const b of batch) {
            runs++
            const [a, z] = b.both.map((x) => [...x.got].sort())
            events += a.length
            if (!b.stop && a.join() !== z.join()) {
                const left = [...z]
                const less = a.filter((g) => { const i = left.indexOf(g); if (i < 0) return true; left.splice(i, 1); return false })
                // one that came to its end as the last look was made
                for (const [w, l] of [['lost', less], ['more', left]]) for (const g of l) { const k = `${w} ${g.split(' ')[0]}`; kinds[k] = (kinds[k] ?? 0) + 1 }
                bad.push(`EVENTS #${b.sd} ${b.log.join('; ')}\n        lost ${less.slice(0, 4).join(' & ')} more ${left.slice(0, 4).join(' & ')}\n        ${b.rules.join(' ')}`)
            }
            for (const x of b.both) x.p.end()
            b.host.remove(); b.s.remove()
        }
    }
    hs.restore()
    const few = (k) => bad.filter((x) => x.startsWith(k))
    say(`runs ${runs} commits ${commits} events ${events} looked at ${looked}; times wrong ${few('TIME').length}, events wrong ${few('EVENTS').length} ${JSON.stringify(kinds)}\n    ${[...few('TIME').slice(0, 6), ...few('EVENTS').slice(0, 6)].join('\n    ')}`)
}

export async function E_SIXC() {
    const hs = hush()
    const bad = [], kinds = {}
    let events = 0, runs = 0, commits = 0, looked = 0
    const t0 = performance.now()
    for (let n6 = 0, seed = 1; performance.now() - t0 < 50000; n6++, seed = [1, 25, 161][n6 % 3]) {
        const batch = []
        for (let q = 0; q < 8; q++) {
            const sd = seed + q
            const r = rng(sd * 11 + 3)
            const int = (a, b) => a + Math.floor(r() * (b - a + 1))
            const pick = (l) => l[int(0, l.length - 1)]
            const sel = [':last-child', ':nth-last-child(2)', ':nth-last-child(-n+3)', ':nth-last-child(odd)', ':only-child', ':nth-last-child(n+2)']
            const c = `m${sd}`
            const names = ['ux', 'uy', 'uz']
            const one = () => `${pick(names)} ${pick([300, 1000, 2500])}ms linear ${pick([0, 0, 250, -130])}ms ${pick(['1', '3', 'infinite', '1.5'])} ${pick(['normal', 'alternate', 'reverse'])} ${pick(['none', 'both', 'forwards'])}`
            const rules = []
            for (let k = 0, m = int(1, 3); k < m; k++) rules.push(`.${c} > ${pick(sel)}${r() < 0.25 ? '::before' : ''} { animation: ${Array.from({ length: pick([1, 1, 2]) }, one).join(', ')} }`)
            if (r() < 0.5) rules.push(`.${c} > * { transition: outline-offset ${pick([300, 900])}ms linear ${pick([0, 0, 200])}ms } .${c}.t > ${pick(sel)} { outline-offset: 50px } .${c}.u > ${pick(sel)} { outline-offset: 90px }`)
            const s = sheetOf(`@keyframes ux { from { translate: 0px } to { translate: 100px } } @keyframes uy { from { text-indent: 0px } to { text-indent: 100px } } @keyframes uz { from { color: red } } .${c} > *::before { content: 'x'; display: block; height: 3px } .${c}.held > *, .${c}.held > *::before { animation-play-state: paused !important } ${rules.join('\n')}`)
            const ids = Array.from({ length: int(3, 8) }, (_, i) => `k${i}`)
            const host = make('position:absolute;left:0;top:0;width:900px')
            const mc = createManualClock()
            const strict = r() < 0.2
            const mk = (mode) => {
                const box = make('', host)
                const p = page(box, mode, ids, { list: c, mc, strict, exit: 0.08 })
                const got = []
                for (const t of KINDS) box.addEventListener(t, (e) => got.push(`${t} ${e.target.dataset.id}${e.pseudoElement} ${e.animationName ?? e.propertyName}`))
                return { p, box, got, list: box.firstChild }
            }
            batch.push({ sd, r, int, pick, s, ids, shown: [...ids], host, mc, both: [mk('sync'), mk('sync')], log: [], rules, stop: false, calm: 0 })
        }
        await raf(); await raf(); await raf(); await raf()
        for (let t = 0; t < 8; t++) {
            for (const b of batch) {
                if (b.stop) continue
                const { int, pick, r } = b
                const act = (what, op) => { b.log.push(what); for (const x of b.both) op(x) }
                if (r() < 0.65) for (let k = 0, m = pick([1, 1, 2, 3]); k < m; k++) {
                    if (r() < 0.2) b.shown = b.ids.filter((x) => b.shown.includes(x) || r() < 0.4)
                    else if (b.shown.length) { const gone = b.shown.filter(() => r() < 0.3); if (!gone.length) gone.push(pick(b.shown)); b.shown = b.shown.filter((x) => !gone.includes(x)) }
                    const next = [...b.shown]
                    act(`show ${next.map((x) => x.slice(1)).join('')}`, (x) => x.p.show(next)); commits++
                }
                else { const v = pick(['held', 't', 'u']); act(v, (x) => x.list.classList.toggle(v)) }
                const look = (x) => Array.from(x.box.querySelectorAll('.row:not(.leaves)')).flatMap((e) => e.getAnimations({ subtree: true }).map((a) => ({ k: `${e.dataset.id}${a.effect.pseudoElement ?? ''} ${a.animationName ?? a.transitionProperty}`, t: a.currentTime, s: a.playState, left: a.effect.getComputedTiming().endTime - a.currentTime }))).sort((a, z) => (a.k < z.k ? -1 : a.k > z.k ? 1 : a.t - z.t))
                const [a, z] = b.both.map(look)
                const open = (l) => l.filter((x) => x.left > 70)
                const A = open(a), Z = open(z)
                looked += A.length
                const wrong = []
                for (const x of A) if (!z.some((y) => y.k === x.k && Math.abs(y.t - x.t) <= 60 && (y.s === x.s))) wrong.push(`sync ${x.k} ${Math.round(x.t)} ${x.s}`)
                for (const y of Z) if (!a.some((x) => y.k === x.k && Math.abs(y.t - x.t) <= 60 && (y.s === x.s))) wrong.push(`pop ${y.k} ${Math.round(y.t)} ${y.s}`)
                if (wrong.length) { bad.push(`TIME #${b.sd} ${b.log.slice(-8).join('; ')}\n        ${wrong.slice(0, 5).join(' & ')}\n        ${b.rules.join(' ')}`); b.stop = true }
            }
            const wait = 4 + batch[0].int(0, 12)
            for (let f = 0; f < wait; f++) await raf()
            for (const b of batch) b.mc.frames(b.int(0, 9))
            await raf(); await raf(); await raf()
        }
        for (const b of batch) {
            runs++
            const [a, z] = b.both.map((x) => [...x.got].sort())
            events += a.length
            if (!b.stop && a.join() !== z.join()) {
                const left = [...z]
                const less = a.filter((g) => { const i = left.indexOf(g); if (i < 0) return true; left.splice(i, 1); return false })
                // one that came to its end as the last look was made
                for (const [w, l] of [['lost', less], ['more', left]]) for (const g of l) { const k = `${w} ${g.split(' ')[0]}`; kinds[k] = (kinds[k] ?? 0) + 1 }
                bad.push(`EVENTS #${b.sd} ${b.log.join('; ')}\n        lost ${less.slice(0, 4).join(' & ')} more ${left.slice(0, 4).join(' & ')}\n        ${b.rules.join(' ')}`)
            }
            for (const x of b.both) x.p.end()
            b.host.remove(); b.s.remove()
        }
    }
    hs.restore()
    const few = (k) => bad.filter((x) => x.startsWith(k))
    say(`runs ${runs} commits ${commits} events ${events} looked at ${looked}; times wrong ${few('TIME').length}, events wrong ${few('EVENTS').length} ${JSON.stringify(kinds)}\n    ${[...few('TIME').slice(0, 6), ...few('EVENTS').slice(0, 6)].join('\n    ')}`)
}

