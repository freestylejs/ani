// @ts-nocheck temporary audit probes (rehearsal/judge), second audit: Svelte, React groups
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup } from '@freestylejs/ani-layout'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '@freestylejs/ani-react/layout'
import { createElement as h, StrictMode, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { mount, tick, unmount, flushSync as flushSvelte } from 'svelte'
import Control from './judge_control.svelte'
import List from './judge_list.svelte'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { E_LIST: 60000, E_LIST_PAINTED: 60000, E_REACT: 90000 }
export const E_LIST = () => lists(false)
export const E_LIST_PAINTED = () => lists(true)
async function lists(painted) {
    const bad = []
    const hs = hush()
    const errors = []
    let note = (e) => errors.push(e)
    const onError = (e) => { e.preventDefault(); note(String((e.reason ?? e.error)?.stack ?? e.message).slice(0, 900)) }
    addEventListener('error', onError)
    addEventListener('unhandledrejection', onError)
    for (let seed = 1; seed < 80; seed++) {
        const r = rng(seed)
        const mc = createManualClock()
        const line = linear(0.2)
        const group = createLayoutGroup({ clock: mc.clock, transition: line })
        const host = make('position:absolute;left:10px;top:10px;width:300px')
        const ends = []
        let it
        const app = mount(List, { target: host, props: { clock: mc.clock, group, line, ends, give: (x) => (it = x) } })
        flushSvelte()
        await tick()
        const log = []
        const off = []
        note = (e) => { errors.push(`#${seed} ${e}`); log.push('ERROR') }
        let goal = 0
        let left = 0
        for (let s = 0; s < 7; s++) {
            const was = new Map(Array.from(host.querySelectorAll('[data-id]')).map((e) => [e, rect(e)]))
            const k = r()
            if (k < 0.5) { const next = ['a', 'b', 'c', 'd', 'e'].filter(() => r() < 0.75).sort(() => r() - 0.5); log.push(`[${next}]`); void it.show(next).catch((e) => note(`show ${e.stack}`.slice(0, 900))); await tick(); await tick() }
            else if (k < 0.7) { goal = Math.floor(r() * 9); log.push(`goal ${goal}`); it.goal(goal); await tick() }
            else { const e = host.querySelector('[data-id]'); if (e && left === 0) { left++; log.push(`leave ${e.dataset.id}`); void it.leave(e.dataset.id).then(() => left--, () => left--) } }
            log.push(`<${Array.from(host.querySelectorAll('b')).map((b) => `${b.closest('[data-id]').dataset.id}${r1(b.getBoundingClientRect().left - b.parentElement.getBoundingClientRect().left)}`)}>`)
            for (const [e, b] of was) if (e.isConnected) { const now = rect(e); if (now.some((x, i) => Math.abs(x - b[i]) > 1.2)) off.push(`s${s} ${e.dataset.id} ${b} -> ${now}`) }
            { const f = Math.floor(r() * 16); log.push(`${f}f`); for (let j = 0; j < f; j++) { mc.frame(16); await Promise.resolve() } }
            if (painted) await raf()
        }
        const shot = () => Array.from(host.querySelectorAll('b')).map((b) => `${b.closest('[data-id]').dataset.id}${r1(b.getBoundingClientRect().left - b.parentElement.getBoundingClientRect().left)}`).join()
        for (let i = 0; i < 60; i++) { mc.frame(16); await tick(); if (i % 6 === 0) log.push(shot()) }
        log.push(`end ${shot()} left ${left}`)
        Array.from(host.querySelectorAll('b')).forEach((b, i) => {
            const s = getComputedStyle(b)
            const x = r1(b.getBoundingClientRect().left - b.parentElement.getBoundingClientRect().left)
            if (Math.abs(x - goal * 10 - i) > 0.1 || Math.abs(+s.opacity - 1 + goal / 10) > 0.01) off.push(`item ${i} at ${x} ${s.opacity} for goal ${goal}`)
        })
        if (Array.from(host.querySelectorAll('[data-id]')).some((e) => e.getAttribute('style') !== 'height:30px' && e.getAttribute('style') !== 'height: 30px;')) off.push(`a style is left ${host.querySelector('[data-id]').getAttribute('style')}`)
        if (left) off.push('an exit never ended')
        if (mc.pending) off.push('the clock still runs')
        await unmount(app)
        group.dispose()
        host.remove()
        if (off.length) bad.push(`#${seed} ${off.slice(0, 3).join(' ;; ')} | ${log.join(' ')} | ${ends.join(' ')}`)
    }
    hs.restore()
    removeEventListener('error', onError)
    removeEventListener('unhandledrejection', onError)
    say(`svelte bad ${bad.length} errors ${errors.length} ${JSON.stringify(errors.slice(0, 2))} warned ${JSON.stringify([...new Set(hs.said)].slice(0, 3))}\n    ${bad.slice(0, 8).join('\n    ')}`)
}
/** React lists in a group: no change lets anything jump. */
export async function E_REACT() {
    const bad = []
    const hs = hush()
    for (let seed = 1; seed < 260; seed++) {
        const r = rng(seed)
        const mode = ['sync', 'popLayout', 'wait'][seed % 3]
        const mc = createManualClock()
        const strict = r() < 0.3
        const full = r() < 0.5
        const mo = { enter: ani.to({ opacity: 1 }, linear(0.1)), exit: ani.to({ opacity: 0 }, linear(0.1)) }
        function Row({ id, big }) {
            const p = usePresence(mo, { clock: mc.clock })
            const layout = useLayout({ ref: p.ref, ...(full ? {} : { layout: 'position' }) })
            return h('div', { 'data-id': id, ref: layout, style: { height: big ? 34 : 20, ...p.style } })
        }
        let set
        const some = () => { const all = ['a', 'b', 'c', 'd', 'e'].filter(() => r() < 0.55); return all.sort(() => r() - 0.5) }
        const first = { ids: some(), big: false }
        function App() {
            const [s, go] = useState(first)
            set = go
            return h(LayoutGroup, { clock: mc.clock, transition: linear(0.15) }, h('div', { style: { position: 'relative' } }, h(AnimatePresence, { mode }, s.ids.map((id) => h(Row, { key: id, id, big: s.big })))))
        }
        const host = make('position:absolute;left:10px;top:10px;width:200px')
        const root = createRoot(host)
        flushSync(() => root.render(strict ? h(StrictMode, null, h(App)) : h(App)))
        const log = [`${mode} strict=${strict} full=${full} [${first.ids}]`]
        const off = []
        await raf()
        for (let s = 0; s < 8 && !off.length; s++) {
            const was = new Map(Array.from(host.querySelectorAll('[data-id]')).map((e) => [e, rect(e)]))
            const next = { ids: some(), big: r() < 0.3 }
            hs.said.length = 0
            flushSync(() => set(next))
            await Promise.resolve(); await Promise.resolve()
            log.push(`[${next.ids}]${next.big ? ' big' : ''}`)
            for (const [e, b] of was) { if (!e.isConnected) continue; const now = rect(e); if (now.some((x, j) => (full || (j < 2 && now[3] === b[3])) && Math.abs(x - b[j]) > 1.2)) off.push(`#${s} ${e.dataset.id} ${b} -> ${now} ${hs.said[0]?.slice(1, 26) ?? ''}`) }
            let last = new Map(Array.from(host.querySelectorAll('[data-id]')).map((e) => [e, rect(e)]))
            for (let f = Math.floor(r() * 9); f > 0; f--) {
                mc.frame(16)
                await sleep(0)
                for (const [e, b] of last) { if (!e.isConnected) continue; const now = rect(e); if (now.some((x, j) => (full || j < 2) && Math.abs(x - b[j]) > 30)) off.push(`#${s} frame ${e.dataset.id} ${b} -> ${now}`) }
                last = new Map(Array.from(host.querySelectorAll('[data-id]')).map((e) => [e, rect(e)]))
            }
            await raf()
        }
        flushSync(() => root.unmount())
        host.remove()
        if (off.length) bad.push({ seed, off, log })
    }
    hs.restore()
    say(`react groups bad ${bad.length} [${bad.map((b) => b.seed)}]\n    ${bad.slice(0, 8).map((b) => `#${b.seed} ${b.off.slice(0, 3).join(' ;; ')}\n        ${b.log.join(' ')}`).join('\n    ')}`)
}

/** The same lists with actions of no library: does Svelte itself run them all? */
export async function E_CONTROL() {
    const bad = []
    let steps = 0
    for (let seed = 1; seed < 80; seed++) {
        const r = rng(seed)
        const host = make('position:absolute;left:10px;top:10px;width:300px')
        let it
        const app = mount(Control, { target: host, props: { give: (x) => (it = x) } })
        flushSvelte()
        await tick()
        const log = []
        for (let s = 0; s < 20; s++) {
            const next = ['a', 'b', 'c', 'd', 'e'].filter(() => r() < 0.75).sort(() => r() - 0.5)
            log.push(`[${next}]`)
            await it.show(next)
            await tick()
            steps++
            const now = Array.from(host.querySelectorAll('b')).map((b, i) => [b.closest('[data-id]').dataset.id, b.said, b.style.getPropertyValue('--i'), !!b.closest('[data-id]').mounted])
            if (now.some((x, i) => x[1] !== i || x[2] !== String(i) || !x[3])) { bad.push(`#${seed} ${log.slice(-3).join(' ')} ${JSON.stringify(now)}`); break }
        }
        await unmount(app)
        host.remove()
    }
    say(`control ${steps} bad ${bad.length}\n    ${bad.slice(0, 6).join('\n    ')}`)
}
