// @ts-nocheck temporary audit probes (rehearsal/judge), third audit: holds and landings
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup } from '@freestylejs/ani-layout'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { H_A: 90000, H_B: 90000, H_C: 90000, H_D: 90000 }

function run(seed, flags, watch = []) {
    const r = rng(seed)
    const pick = (a) => a[Math.floor(r() * a.length)]
    const int = (a, b) => Math.round(a + r() * (b - a))
    const mc = createManualClock()
    const snapped = new Set()
    const transition = r() < 0.6 ? ani.spring({ duration: pick([0.25, 0.4, 0.6]), bounce: pick([0, 0.2, 0.35]) }) : ani.curve({ duration: pick([0.25, 0.5]), ease: 'inOut' })
    const group = createLayoutGroup({ clock: mc.clock, transition, reducedMotion: flags.reduced ? 'jump' : 'ignore', onSnap: (el) => snapped.add(el) })
    const root = make(`position:absolute;left:${int(0, 40)}px;top:${int(0, 40) + 0.3}px;width:${int(300, 800) + 0.4}px;height:900px;${pick(['display:flex;flex-wrap:wrap;align-content:flex-start;gap:7px;', 'display:grid;grid-template-columns:repeat(3,1fr);align-content:start;gap:5px;', ''])}${r() < 0.15 ? 'direction:rtl;' : ''}${r() < 0.3 ? 'overflow:auto;height:400px;' : ''}`)
    const parts = []
    const add = (parent, css) => {
        const el = make(`box-sizing:border-box;position:relative;${css}`, parent)
        el.dataset.n = String(parts.length)
        el.drop = group.add(el, r() < 0.2 ? { radius: true } : {})
        parts.push(el)
        return el
    }
    for (let i = int(3, 5); i > 0; i--) {
        const el = add(root, `width:${pick([`${int(60, 220)}px`, '31.7%', '47.3%'])};height:${pick([`${int(40, 160)}px`, 'auto'])};padding:${int(3, 9)}px;min-height:30px;flex:none;`)
        for (let k = int(0, 2); k > 0; k--) {
            const kid = add(el, `width:${pick(['60%', `${int(20, 90)}px`, '33.3%'])};height:${int(12, 50)}px;margin-top:3px;`)
            if (r() < 0.3) add(kid, `width:50%;height:${int(6, 14)}px;`)
        }
    }
    const log = [`root ${root.style.cssText}`, ...parts.map((e) => `${e.dataset.n}<${e.parentElement.dataset.n ?? '-'} ${e.style.cssText}`)]
    const off = []
    void group.update(() => {})
    mc.frame(16)
    const open = []
    const holds = []
    const under = (el) => [...snapped].some((s) => s === el || s.contains(el) || el.contains(s))
    const owned = (e) => e.style.translate !== '' || e.style.scale !== ''
    let reduced = false
    let last = new Map()
    let speed = new Map()
    const mark = () => { last = new Map(parts.map((e) => [e, rect(e)])) }
    const delta = (a, b) => Math.max(...a.map((x, j) => Math.abs(x - b[j])))
    const frame = (what) => {
        mark()
        const was = new Map(parts.map((e) => [e, owned(e)]))
        mc.frame(16)
        dirty = false
        tell('frame')
        fresh('frame')
        for (const e of parts) {
            const d = delta(last.get(e), rect(e))
            const before = speed.get(e) ?? 0
            if (was.get(e) && !owned(e) && d > 1.6 + 1.3 * before) off.push(`${what}: ${e.dataset.n} jumps as it lands ${last.get(e)} -> ${rect(e)} (before ${r1(before)})`)
            speed.set(e, d)
        }
    }
    const tell = (w) => {
        for (const i of watch) {
            const e = parts[i]
            log.push(`   ${w} ${i}: ${rect(e)} layout ${e.offsetLeft},${e.offsetTop},${e.offsetWidth},${e.offsetHeight} scroll ${root.scrollTop} T[${e.style.translate}] S[${e.style.scale}] O[${e.style.transformOrigin}]`)
        }
    }
    // what the browser lays out for the same page when it does so from nothing
    const fresh = (w) => {
        const copy = root.cloneNode(true)
        document.body.append(copy)
        for (const i of watch) {
            const e = parts[i], c = copy.querySelector(`[data-n="${i}"]`)
            if (c.offsetWidth !== e.offsetWidth || c.offsetHeight !== e.offsetHeight) log.push(`   ${w} ${i}: LAYOUT IS OLD ${e.offsetWidth}x${e.offsetHeight}, a copy is ${c.offsetWidth}x${c.offsetHeight}`)
        }
        copy.remove()
    }
    let dirty = false
    const steady = (what, op) => {
        // a move no frame has drawn is drawn by the next write
        if (dirty) frame(what)
        mark()
        snapped.clear()
        tell('before')
        op()
        tell('after')
        fresh('after')
        for (const e of parts) {
            if (under(e)) continue
            const now = rect(e)
            if (delta(last.get(e), now) > 1.3) off.push(`${what}: ${e.dataset.n} ${last.get(e)} -> ${now}`)
        }
    }
    const change = () => {
        const e = pick(parts)
        const which = int(0, 6)
        const v = int(0, 1000) / 1000
        log.push(`  ${e.dataset.n}:${which}:${v}`)
        return () => {
            if (which === 0) e.style.width = `${Math.round(30 + v * 220)}px`
            if (which === 1) e.style.height = `${Math.round(20 + v * 150)}px`
            if (which === 2) e.style.marginLeft = `${r1(v * 60)}px`
            if (which === 3) e.parentElement.prepend(e)
            if (which === 4) root.style.width = `${r1(300 + v * 500)}px`
            if (which === 5) e.style.width = `calc(${e.style.width} + ${r1(v)}px)`
            if (which === 6) e.style.marginTop = `${r1(v)}px`
        }
    }
    for (let s = 0; s < 14 && off.length === 0; s++) {
        const k = r()
        if (k < 0.34) {
            log.push(`#${s} update`)
            const ops = Array.from({ length: int(1, 2) }, change)
            const op = () => open.push(group.update(() => ops.forEach((f) => f())))
            if (reduced) op()
            else steady(`#${s}`, op)
        } else if (k < 0.42 && flags.unflushed) {
            log.push(`#${s} unflushed`)
            change()()
        } else if (k < 0.62) {
            const e = pick(parts)
            log.push(`#${s} take ${e.dataset.n}`)
            steady(`#${s} take`, () => {
                try {
                    holds.push({ e, h: group.take(e) })
                } catch (error) {
                    log.push(`refused ${error.message.slice(-70)}`)
                    if (!/held|landing/.test(error.message)) off.push(error.message)
                }
            })
        } else if (k < 0.72) {
            const live = holds.filter((x) => x.h.state === 'held')
            if (live.length) {
                const x = pick(live)
                const o = { x: int(-160, 160) / 3, y: int(-160, 160) / 3 }
                log.push(`#${s} move ${x.e.dataset.n} ${o.x},${o.y}`)
                x.h.move(o)
                dirty = true
            }
        } else if (k < 0.92) {
            const live = holds.filter((x) => x.h.state === 'held')
            if (live.length) {
                const x = pick(live)
                const v = r() < 0.5 ? { x: int(-900, 900), y: int(-900, 900) } : { x: 0, y: 0 }
                const cancel = r() < 0.4
                log.push(`#${s} ${cancel ? 'cancel' : `release ${v.x},${v.y}`} ${x.e.dataset.n}`)
                const op = () => open.push(cancel ? x.h.cancel() : x.h.release(v))
                if (reduced) op()
                else steady(`#${s} let go`, op)
            }
        } else if (k < 0.96 && flags.scroll) {
            const y = int(0, 60)
            log.push(`#${s} scroll ${y}`)
            root.scrollTop = y
        } else if (flags.reduced) {
            reduced = !reduced
            log.push(`#${s} reduced ${reduced}`)
            mc.setReducedMotion(reduced)
        }
        const n = pick([0, 0, 1, 1, 2, 5, 9, 17])
        if (n) log.push(`  ${n} frames`)
        for (let f = 0; f < n && off.length === 0; f++) frame(`#${s} f${f}`)
    }
    const live = holds.filter((x) => x.h.state === 'held')
    for (const x of live) open.push(x.h.release({ x: 0, y: 0 }))
    if (off.length === 0) {
        let n = 0
        for (; n < 260 && (group.stats.holds || group.stats.tracks || mc.pending); n++) frame(`end f${n}`)
        if (group.stats.tracks && !group.stats.holds && !mc.pending) globalThis.STALE = (globalThis.STALE ?? 0) + 1
        else if (group.stats.holds || group.stats.tracks || mc.pending) off.push(`left ${group.stats.holds} holds ${group.stats.tracks} tracks ${mc.pending} frames`)
        const styles = parts.map((e) => [e.style.translate, e.style.scale, e.style.opacity, e.style.borderRadius].join(''))
        if (styles.some(Boolean)) off.push(`styles left ${styles}`)
        const drawn = parts.map(rect)
        group.dispose()
        parts.forEach((e, i) => { if (delta(rect(e), drawn[i]) > 0.1) off.push(`end ${e.dataset.n} ${drawn[i]} not ${rect(e)}`) })
    } else group.dispose()
    return { off, log, open, root, mc }
}
async function sweep(from, to, flags) {
    const bad = []
    const hs = hush()
    const t0 = performance.now()
    let n = 0
    let letgo = 0
    for (let seed = from; seed < to && performance.now() - t0 < 70000; seed++) {
        n++
        const x = run(seed, flags)
        let got = 0
        for (const p of x.open) void p.then(() => got++)
        letgo += x.open.length
        await sleep(0)
        if (got !== x.open.length) x.off.push(`${x.open.length - got} promises open`)
        if (x.mc.pending) x.off.push('a frame is asked for after the end')
        x.root.remove()
        if (x.off.length) bad.push({ seed, ...x })
    }
    hs.restore()
    const said = {}
    for (const w of hs.said) { const k = w.slice(0, 60); said[k] = (said[k] ?? 0) + 1 }
    say(`holds ${n} from ${from}, ${letgo} promises, bad ${bad.length} [${bad.map((b) => b.seed)}] stale stats ${globalThis.STALE ?? 0} ${JSON.stringify(said)}\n    ${bad.slice(0, 40).map((b) => `#${b.seed} ${b.off[0]}${b.off.length > 1 ? ` (+${b.off.length - 1})` : ''}`).join('\n    ')}\n  LOGS\n    ${[...bad].sort((x, y) => x.log.length - y.log.length).slice(0, 7).map((b) => `#${b.seed} ${b.off.slice(0, 3).join(' ;; ')}\n        ${b.log.join('\n        ')}`).join('\n    ')}`)
}
export const H_A = () => sweep(1, 1400, {})
export const H_B = () => sweep(2000, 3400, { unflushed: true })
export const H_C = () => sweep(4000, 5400, { scroll: true, reduced: true })
export const H_D = () => sweep(6000, 7400, { scroll: true, reduced: true, unflushed: true })

const trace = (list, flags) => {
    const hs = hush()
    const out = []
    for (const [seed, ...watch] of list) {
        const x = run(seed, flags, watch)
        x.root.remove()
        out.push(`#${seed} ${x.off.slice(0, 3).join(' ;; ')}\n        ${x.log.slice(-70).join('\n        ')}`)
    }
    hs.restore()
    say(out.join('\n    '))
}
export const T_OLD = () => trace([[4476, 6], [4959, 6], [4966, 0, 1, 2, 3, 4, 5, 6], [5018, 3], [5353, 4]], { scroll: true, reduced: true })
export const T_A = () => trace([[1370, 2], [205, 5], [486, 3], [824, 0], [929, 10], [94, 3]], {})
export const T_C = () => trace([[4476, 6, 5], [4959, 6], [4966, 0], [5018, 3], [5353, 4], [5386, 8]], { scroll: true, reduced: true })
