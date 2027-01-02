// @ts-nocheck temporary audit probes (rehearsal/judge), second audit: Solid, Vue, gesture
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { Pan } from '@freestylejs/ani-gesture'
import { createLayoutGroup, createPresence } from '@freestylejs/ani-layout'
import { useAni, useAniList } from '@freestylejs/ani-vue'
import { createApp, h, nextTick, onBeforeUpdate, onUpdated, ref } from 'vue'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
import { presencePage } from './judge_solid.tsx'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { O_SOLID: 90000, V_LIST: 60000, V_PRESENCE: 30000 }
export async function O_SOLID() {
    const bad = []
    const hs = hush()
    const settle = async () => { await Promise.resolve(); await sleep(0) }
    for (let seed = 1; seed < 240; seed++) {
        const r = rng(seed)
        const int = (a, b) => Math.floor(a + r() * (b - a + 1))
        const mode = ['sync', 'popLayout', 'wait'][seed % 3]
        const inGroup = r() < 0.5
        const mc = createManualClock()
        const ends = []
        const some = () => { const all = ['a', 'b', 'c', 'd', 'e'].filter(() => r() < 0.5); return r() < 0.5 ? all.reverse() : all }
        let target = some()
        const host = make('position:absolute;left:10px;top:10px;width:200px')
        const log = [`${mode} group=${inGroup} [${target}]`]
        const page = presencePage(mc.clock, mode, host, target, ends, inGroup)
        const gone = []
        const off = []
        let seen = new Map()
        const look = (what) => {
            const now = new Map(Array.from(host.querySelectorAll('[data-id]')).map((e) => [e, e.dataset.id]))
            for (const [e, k] of seen) if (!now.has(e)) gone.push(k)
            seen = now
            const ids = [...now.values()]
            if (new Set(ids).size !== ids.length) off.push(`${what}: twice ${ids}`)
            return ids
        }
        look('first')
        await settle()
        for (let s = 0; s < 10 && !off.length; s++) {
            if (r() < 0.6) {
                target = some()
                log.push(`#${s} [${target}]`)
                const was = new Map([...seen.keys()].map((e) => [e, rect(e)]))
                page.show(target)
                await Promise.resolve(); await Promise.resolve()
                const ids = look(`#${s}`)
                const order = ids.filter((id) => target.includes(id))
                if (mode !== 'wait' && String(order) !== String(target)) off.push(`#${s} shows ${ids} of ${target}`)
                // in a group nothing jumps
                if (inGroup) for (const [e, b] of was) { if (!e.isConnected) continue; const now = rect(e); if (Math.abs(now[0] - b[0]) > 1.2 || Math.abs(now[1] - b[1]) > 1.2) off.push(`#${s} ${e.dataset.id} ${b} -> ${now}`) }
            } else {
                const f = int(1, 9)
                log.push(`#${s} ${f} frames`)
                for (let i = 0; i < f; i++) { mc.frame(16); await Promise.resolve() }
                await settle()
                look(`#${s}`)
            }
        }
        for (let i = 0; i < 90; i++) { mc.frame(16); await Promise.resolve(); if (i % 8 === 0) { await settle(); look('end') } }
        await settle()
        const ids = look('end')
        if (String(ids) !== String(target)) off.push(`ends ${ids} not ${target}`)
        for (const e of host.querySelectorAll('[data-id]')) if (e.getAttribute('style').replace(/;$/, '') !== 'height: 20px') off.push(`style of ${e.dataset.id}: ${e.getAttribute('style')}`)
        if (String([...ends].sort()) !== String([...gone].sort())) off.push(`exits told [${ends}] gone [${gone}]`)
        if (mc.pending) off.push('the clock still runs')
        page.dispose()
        host.remove()
        if (off.length) bad.push({ seed, off, log })
    }
    hs.restore()
    say(`solid bad ${bad.length} [${bad.map((b) => b.seed)}] warned ${JSON.stringify([...new Set(hs.said)].slice(0, 4))}\n    ${bad.slice(0, 6).map((b) => `#${b.seed} ${b.off.slice(0, 4).join(' ;; ')}\n        ${b.log.join('\n        ')}`).join('\n    ')}`)
}
/** Vue lists whose elements are moved about, with a group around them. */
export async function V_LIST() {
    const bad = []
    const hs = hush()
    for (let seed = 1; seed < 60; seed++) {
        const r = rng(seed)
        const mc = createManualClock()
        const ids = ref(['a', 'b', 'c', 'd'])
        const goal = ref(0)
        const group = createLayoutGroup({ clock: mc.clock, transition: linear(0.2) })
        const host = make('position:absolute;left:10px;top:10px;width:300px')
        const log = []
        const app = createApp({
            setup() {
                const rows = useAniList({ opacity: 1, translateX: 0 }, { to: () => (i) => ({ opacity: 1 - goal.value / 10, translateX: goal.value * 10 + i }), transition: linear(0.2), clock: mc.clock, count: () => ids.value.length })
                let p = null
                onBeforeUpdate(() => group.capture())
                onUpdated(() => void group.flush())
                const drops = new Map()
                const own = new Map()
                const given = (id) => own.get(id) ?? own.set(id, (el) => { const was = drops.get(id); if (el && was?.el === el) return; was?.drop(); drops.delete(id); if (el) drops.set(id, { el, drop: group.add(el) }) }).get(id)
                return () => h('div', ids.value.map((id, i) => h('div', { key: id, 'data-id': id, ref: given(id), style: 'height:30px' }, [h('b', { ref: rows.ref(i), style: [{ display: 'block', height: '10px' }, rows.style(i)] })])))
            },
        })
        const off = []
        try {
            app.mount(host)
            await nextTick()
            for (let s = 0; s < 6; s++) {
                const was = new Map(Array.from(host.querySelectorAll('[data-id]')).map((e) => [e, rect(e)]))
                const k = r()
                if (k < 0.6) { const all = ['a', 'b', 'c', 'd', 'e'].filter(() => r() < 0.75); ids.value = all.sort(() => r() - 0.5); log.push(`[${ids.value}]`) }
                else { goal.value = Math.floor(r() * 9); log.push(`goal ${goal.value}`) }
                await nextTick()
                for (const [e, b] of was) if (e.isConnected) { const now = rect(e); if (now.some((x, i) => Math.abs(x - b[i]) > 1.2)) off.push(`s${s} ${e.dataset.id} ${b} -> ${now}`) }
                for (let f = Math.floor(r() * 16); f > 0; f--) mc.frame(16)
            }
            mc.frames(60)
            await nextTick()
            Array.from(host.querySelectorAll('b')).forEach((b, i) => {
                const s = getComputedStyle(b)
                const x = r1(b.getBoundingClientRect().left - b.parentElement.getBoundingClientRect().left)
                if (Math.abs(x - goal.value * 10 - i) > 0.1 || Math.abs(+s.opacity - 1 + goal.value / 10) > 0.01) off.push(`item ${i} at ${x} ${s.opacity} for goal ${goal.value}`)
            })
            if (Array.from(host.querySelectorAll('[data-id]')).some((e) => e.getAttribute('style') !== 'height: 30px;')) off.push('a style is left')
            if (mc.pending) off.push('the clock still runs')
        } catch (e) { off.push(`threw ${e.message}`) }
        app.unmount()
        group.dispose()
        host.remove()
        if (off.length) bad.push(`#${seed} ${off.slice(0, 3).join(' ;; ')} | ${log.join(' ')}`)
    }
    hs.restore()
    say(`vue list bad ${bad.length} warned ${JSON.stringify([...new Set(hs.said)].slice(0, 3))}\n    ${bad.slice(0, 8).join('\n    ')}`)
}
/** Vue's own <Transition> and <TransitionGroup> hooks with createPresence, as the docs say to. */
export async function V_PRESENCE() {
    const { Transition, TransitionGroup } = await import('vue')
    const out = {}
    const hs = hush()
    const show = ref(true)
    const host = make('position:absolute;left:10px;top:10px;width:300px')
    const motion = { enter: ani.to({ opacity: 1, translateY: 0 }, linear(0.25)), exit: ani.to({ opacity: 0, translateY: 30 }, linear(0.25)) }
    const made = new WeakMap()
    const of = (el) => made.get(el) ?? made.set(el, createPresence(el, motion)).get(el)
    const app = createApp({ render: () => h(Transition, { css: false, onEnter: (el, done) => void of(el).enter().then(done), onLeave: (el, done) => void of(el).exit().then(done) }, () => (show.value ? h('div', { key: 1, 'data-id': 'x', style: 'height:20px' }) : null)) })
    app.mount(host)
    await nextTick()
    const el = host.querySelector('[data-id]')
    show.value = false
    await nextTick()
    await sleep(125)
    const before = [r1(+getComputedStyle(el).opacity), rect(el)[1]]
    show.value = true
    await nextTick()
    const now = host.querySelectorAll('[data-id]')
    out.back = { before, count: now.length, same: now[now.length - 1] === el, at: Array.from(now).map((e) => [r1(+getComputedStyle(e).opacity), rect(e)[1]]) }
    await sleep(600)
    out.end = host.innerHTML
    show.value = false
    await nextTick()
    await sleep(450)
    out.gone = host.innerHTML
    app.unmount()
    host.remove()
    hs.restore()
    void TransitionGroup
    out.warned = hs.said
    say(out)
}
/** A move of several samples, and one whose samples are of no use. */
export async function G_SAMPLES() {
    const out = {}
    const el = make('position:fixed;left:0;top:0;width:600px;height:600px')
    const fire = (type, x, t, more = {}) => {
        const e = new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 77, pointerType: 'mouse', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: 50 })
        Object.defineProperty(e, 'timeStamp', { value: t })
        if (more.samples) Object.defineProperty(e, 'getCoalescedEvents', { value: () => more.samples.map(([sx, st, id = 77]) => ({ clientX: sx, clientY: 50, timeStamp: st, pointerId: id, pointerType: 'mouse', pageX: sx, pageY: 50, screenX: sx, screenY: 50, buttons: 1, isPrimary: true })) })
        el.dispatchEvent(e)
    }
    // 1 px a ms, lifted in flight: 1000 px/s whatever the samples are
    const t0 = performance.now()
    const runs = {
        'one sample each': (x, t) => undefined,
        'four samples, the last is the event': (x, t) => [[x - 12, t - 12], [x - 8, t - 8], [x - 4, t - 4], [x, t]],
        'four samples, all before the event': (x, t) => [[x - 15, t - 15], [x - 12, t - 12], [x - 8, t - 8], [x - 4, t - 4]],
        'empty list': () => [],
        'all at the time of the event': (x, t) => [[x - 12, t], [x - 8, t], [x - 4, t], [x, t]],
        'from the future': (x, t) => [[x - 4, t - 4], [x, t], [x + 60, t + 5]],
        'of another pointer': (x, t) => [[900, t - 4, 5], [x, t]],
        'times of zero': (x, t) => [[x - 8, 0], [x - 4, 0], [x, 0]],
        'out of order': (x, t) => [[x, t], [x - 8, t - 8], [x - 4, t - 4], [x - 12, t - 12]],
    }
    let at = t0
    for (const [name, samples] of Object.entries(runs)) {
        const seen = { did: [] }
        const pan = new Pan({ onPress: () => seen.did.push('press'), onBegin: () => seen.did.push('begin'), onChange: (e) => { seen.change = [e.translation.x, r1(e.velocity.x)] }, onEnd: (e) => { seen.end = [e.translation.x, r1(e.velocity.x)] }, onCancel: (_, why) => { seen.cancel = why } })
        pan.attach(el)
        at += 2000
        fire('pointerdown', 100, at)
        for (let i = 1; i <= 8; i++) fire('pointermove', 100 + i * 16, at + i * 16, { samples: samples(100 + i * 16, at + i * 16) })
        fire('pointerup', 100 + 128, at + 130)
        out[name] = seen
        pan.attach(null)
        await sleep(5)
    }
    el.remove()
    say(out)
}

export const O_SOLID_LOOK = () => { globalThis.JLOOK = 1; return O_SOLID() }
caseTimeouts.O_SOLID_LOOK = 90000
