// @ts-nocheck temporary audit probes (rehearsal/judge), fifth audit: layout in uncommon parents
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup } from '@freestylejs/ani-layout'
import { hush, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { L_WIDE: 90000, L_WIDE2: 90000, L_CLEAN: 90000, L_CLEAN2: 90000, L_CLEAN3: 90000, W_TRACE: 60000, L_WIDE3: 90000 }
const line = (d) => ani.curve({ duration: d, ease: 'linear' })
const box = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height] }
const far = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
const show = (a) => a.map(r1).join()

function wide(from, clean = false, want = null) {
    const hs = hush()
    const bad = []
    const why = {}
    let runs = 0, flushes = 0, moved = 0, snaps = {}
    const t0 = performance.now()
    for (let seed = from; performance.now() - t0 < 38000 && seed < from + 5000; seed++) {
        const r = rng(seed * 31 + 7)
        const int = (a, b) => a + Math.floor(r() * (b - a + 1))
        const pick = (l) => l[int(0, l.length - 1)]
        const mc = createManualClock()
        const snapped = new Map()
        const g = createLayoutGroup({ clock: mc.clock, transition: pick([line(0.32), line(0.32), ani.spring({ duration: 0.4, bounce: 0.2 })]), reducedMotion: 'ignore', onSnap: (e, why) => snapped.set(e, why) })
        const PARENTS = {
            block: 'display:flow-root', rtl: 'display:flow-root;direction:rtl', vrl: 'display:flow-root;writing-mode:vertical-rl;height:300px', flex: 'display:flex;flex-wrap:wrap;gap:5px;align-items:flex-start', flexc: 'display:flex;flex-wrap:wrap;justify-content:center;align-content:flex-start;align-items:center',
            col: 'display:flex;flex-direction:column;align-items:flex-end', colrev: 'display:flex;flex-direction:column-reverse;height:380px', grid: 'display:grid;grid-template-columns:1fr 2fr auto;gap:3px;justify-items:start', dense: 'display:grid;grid-template-columns:repeat(4,1fr);grid-auto-flow:dense', columns: 'columns:3;height:260px', inline: 'display:flow-root;line-height:1.3;text-align:center',
            table: 'display:table;border-spacing:3px', scroll: 'overflow:auto;height:200px', scrollrtl: 'overflow:auto;height:200px;direction:rtl', padded: 'display:flow-root;padding:3% 7px;border:3px solid;box-sizing:border-box', scaled: 'display:flow-root;scale:1.3;transform-origin:0 0', moved: 'display:flow-root;transform:translate(12.5px,3px) scale(0.8)', baseline: 'display:flex;align-items:baseline;flex-wrap:wrap',
        }
        const KIDS = ['', '', '', 'position:sticky;top:0', 'position:relative;left:7px;top:3px', 'float:right', 'position:absolute;right:5px;bottom:9%', 'position:absolute;left:30%;top:20%', 'position:fixed;right:20px;top:40px', 'display:inline-block;vertical-align:middle', 'display:table', 'margin:0 auto', 'margin-left:auto', 'scale:0.9', 'translate:4px 10%', 'transform-origin:20% 80%', 'zoom:1.2', 'box-sizing:border-box;padding:6px;border:2px solid', 'max-width:55%', 'aspect-ratio:2;height:auto', 'contain:layout', 'overflow:hidden;resize:both']
        const size = () => `width:${pick([`${int(20, 220)}px`, `${int(10, 90)}%`, 'auto', 'fit-content', `${int(20, 200)}.4px`])};height:${pick([`${int(12, 120)}px`, 'auto', `${int(20, 90)}.6px`])}`
        const host = make('position:absolute;left:25px;top:15px;width:640px;height:600px')
        const kinds = Object.keys(PARENTS).filter((k) => !clean || k !== 'columns')
        const kind = pick(kinds)
        const root = make(`width:${pick([600, 433.3, 250])}px;position:${clean ? (r(), 'relative') : pick(['relative', 'static'])};${PARENTS[kind]}`, host)
        const parts = []
        const css = new Map()
        const addKid = (parent, depth) => {
            const own = kind === 'table' && depth === 0 ? 'display:table-row' : pick(clean ? KIDS.filter((k) => !k.includes('fixed')) : KIDS)
            const e = make('', parent, r() < 0.5 ? 'some words here' : '')
            const inner = depth < 2 && r() < 0.35 ? pick(['block', 'flex', 'grid', 'flexc', 'rtl', 'padded']) : null
            const write = () => { e.style.cssText = `${own.includes('table-row') ? '' : size()};${inner ? `${PARENTS[inner]};` : ''}${own}${clean && !/position|table-row/.test(own) ? ';position:relative' : ''}` }
            write()
            css.set(e, write)
            if (r() < 0.8) parts.push(e)
            if (inner) for (let i = 0, n = int(1, 3); i < n; i++) addKid(e, depth + 1)
        }
        for (let i = 0, n = int(2, 6); i < n; i++) addKid(root, 0)
        for (const e of parts) g.add(e, r() < 0.15 ? { radius: true } : {})
        void g.update(() => {})
        mc.frame(16)
        runs++
        const log = [kind, root.style.cssText.slice(0, 60)]
        const fail = (k, t) => { why[k] = (why[k] ?? 0) + 1; if (bad.length < 14 || !bad.some((b) => b.startsWith(k))) bad.push(`${k} #${seed} ${log.slice(-5).join('; ')}: ${t}`) }
        const name = (e) => `${parts.indexOf(e)}<${e.style.cssText.replace(/(will-change|translate|scale): [^;]*!important;/g, '').slice(0, 130)}> in <${e.parentNode.style.cssText.slice(0, 90)}>`
        // the same page without Ani, for where all ends
        const truth = () => {
            const copy = host.cloneNode(true)
            for (const e of copy.querySelectorAll('div')) for (const k of ['translate', 'scale', 'border-radius', 'will-change', 'overflow-anchor']) if (e.style.getPropertyPriority(k)) e.style.removeProperty(k)
            return copy
        }
        let stop = false
        for (let t = 0; t < 5 && !stop; t++) {
            snapped.clear()
            const was = parts.map(box)
            const rest = g.stats.tracks === 0
            const ops = []
            const all = Array.from(root.querySelectorAll('div'))
            flushes++
            const run = g.update(() => {
                for (let k = 0, n = int(1, 3); k < n; k++) {
                    const v = int(0, 6)
                    const e = pick(all)
                    if (v <= 1) { css.get(e)?.(); ops.push(`size ${parts.indexOf(e)}`) }
                    if (v === 2) { const p = e.parentNode; p.insertBefore(e, pick([...p.children, null])); ops.push(`order ${parts.indexOf(e)}`) }
                    if (v === 3) { root.style.width = `${pick([600, 433.3, 250, 512])}px`; ops.push(`root ${root.style.width}`) }
                    if (v === 4) { root.style.paddingLeft = `${int(0, 50)}px`; ops.push('pad') }
                    if (v === 5) { e.firstChild?.nodeType === 3 && (e.firstChild.data = pick(['x', 'many more words than there were before, in several lines', 'some words'])); ops.push('text') }
                    if (v === 6) { root.style.cssText = root.style.cssText.replace(/justify-content: [^;]*;/, ''); root.style.justifyContent = pick(['center', 'end', 'start']); ops.push('justify') }
                }
            })
            void run
            log.push(ops.join('+'))
            const now = parts.map(box)
            const snap = (e) => { for (let a = e; a && a !== host; a = a.parentElement) if (snapped.has(a)) return snapped.get(a); return Array.from(e.querySelectorAll('div')).some((x) => snapped.has(x)) ? 'below' : null }
            parts.forEach((e, i) => {
                const s = snap(e)
                if (s) { snaps[s] = (snaps[s] ?? 0) + 1; return }
                if (was[i][2] < 1 || was[i][3] < 1 || now[i][2] < 1 || now[i][3] < 1) return
                const d = far(was[i], now[i])
                moved++
                if (d > 1.3 && !stop) { fail(`START ${rest ? 'rest' : 'flight'}`, `${name(e)} ${show(was[i])} -> ${show(now[i])} (${d.toFixed(1)})`); stop = true }
            })
            if (stop) break
            const go = int(0, 3)
            if (go === 0) {
                let last = parts.map(box)
                let n = 0
                for (; n < 300 && g.stats.tracks; n++) {
                    mc.frame(16)
                    if (n % 4) continue
                    const at = parts.map(box)
                    last = at
                }
                if (n >= 300) {
                    const held = () => parts.filter((e) => e.style.getPropertyPriority('translate') || e.style.getPropertyPriority('scale')).map((e) => `${name(e)} ${show(box(e))} ${e.style.translate} ${e.style.scale}`).join(' & ')
                    const first = held()
                    let m = n
                    for (; m < 4000 && g.stats.tracks; m++) mc.frame(16)
                    fail('NO END', `${g.stats.tracks} tracks, over at ${m}, held ${first} THEN ${held()}`)
                }
                const end = parts.map(box)
                for (const e of parts) for (const k of ['translate', 'scale']) if (e.style.getPropertyPriority(k)) fail('LEFT', `${name(e)} ${k} ${e.style.getPropertyValue(k)}`)
                const copy = truth()
                const order = Array.from(host.querySelectorAll('div'))
                host.after(copy)
                host.style.display = 'none'
                const same = Array.from(copy.querySelectorAll('div'))
                if (kind.startsWith('scroll')) same[0].scrollTop = Number(host.dataset.top ?? 0)
                const due = parts.map((e) => box(same[order.indexOf(e)]))
                copy.remove()
                host.style.display = ''
                if (kind.startsWith('scroll')) { const top = Number(host.dataset.top ?? 0); root.scrollTop = top }
                end.forEach((b, i) => { if (far(b, due[i]) > 0.5) fail('END', `${name(parts[i])} ${show(b)} due ${show(due[i])}`) })
                log.push('ended')
            } else if (go < 3) { const n = int(1, 9); mc.frames(n); log.push(`${n}f`) }
            else if (kind.startsWith('scroll')) {
                // scrolled by hand between two changes: what is drawn goes with it
                const a = parts.map(box), y = root.scrollTop
                root.scrollTop = int(0, 120)
                host.dataset.top = root.scrollTop
                const d = root.scrollTop - y
                log.push(`scroll ${d}`)
                mc.frame(0.001)
            }
        }
        g.dispose()
        host.remove()
    }
    hs.restore()
    say(`runs ${runs} flushes ${flushes} looked at ${moved} snapped ${JSON.stringify(snaps)} bad ${JSON.stringify(why)}\n    ${bad.join('\n    ')}`)
}
export async function L_WIDE() { await raf(); wide(1) }
export async function L_CLEAN() { await raf(); wide(50000, true) }
export async function L_CLEAN2() { await raf(); wide(80000, true) }
export async function L_WIDE2() { await raf(); wide(20000) }
/** From rest, one linear change: every participant is drawn on the straight line between its two boxes, at all times. */
export async function L_WIDE3() {
    await raf()
    const hs = hush()
    const bad = []
    let n = 0, looked = 0
    const t0 = performance.now()
    for (let seed = 1; performance.now() - t0 < 30000 && seed < 9000; seed++) {
        const r = rng(seed * 17 + 3)
        const int = (a, b) => a + Math.floor(r() * (b - a + 1))
        const pick = (l) => l[int(0, l.length - 1)]
        const mc = createManualClock()
        const snapped = new Set()
        const g = createLayoutGroup({ clock: mc.clock, transition: line(0.32), reducedMotion: 'ignore', onSnap: (e) => snapped.add(e) })
        const P = ['display:flow-root', 'display:flow-root;direction:rtl', 'display:flex;flex-wrap:wrap;justify-content:center', 'display:grid;grid-template-columns:1fr 2fr', 'display:flow-root;writing-mode:vertical-rl', 'display:flow-root;padding:5%;border:2px solid', 'overflow:auto;direction:rtl', 'columns:2', 'display:flex;flex-direction:column;align-items:flex-end']
        const K = ['', '', 'position:sticky;top:0', 'float:right', 'position:absolute;right:5px;bottom:9%', 'position:fixed;right:20px;top:40px', 'scale:0.8;transform-origin:10% 90%', 'translate:4px 10%', 'transform-origin:0 0', 'margin:0 auto', 'transform:scale(1.2) translate(10%, 3px)', 'box-sizing:border-box;padding:6px;border:2px solid']
        const host = make('position:absolute;left:25px;top:15px;width:640px;height:600px')
        const root = make(`width:500px;height:${pick(['400px', '150px'])};position:relative;${pick(P)}`, host)
        const parts = [], all = []
        const size = () => `width:${pick([`${int(20, 220)}px`, `${int(10, 90)}%`])};height:${int(12, 120)}px`
        const kid = (parent, depth) => { const e = make('', parent); const inner = depth < 2 && r() < 0.5 ? `${pick(P)};` : ''; const own = pick(K); e.write = () => { e.style.cssText = `${size()};${inner}${own}` }; e.write(); all.push(e); if (r() < 0.75) parts.push(e); if (inner) for (let i = 0, m = int(1, 2); i < m; i++) kid(e, depth + 1) }
        for (let i = 0, m = int(1, 4); i < m; i++) kid(root, 0)
        for (const e of parts) g.add(e)
        void g.update(() => {}); mc.frame(16)
        if (r() < 0.3) root.scrollTop = int(0, 50)
        const a = parts.map(box)
        const top = root.scrollTop
        void g.update(() => { for (const e of all) if (r() < 0.5) e.write(); if (r() < 0.4) root.style.width = '380px'; if (r() < 0.3) root.append(root.firstChild) })
        // where each goes: the same page, without what Ani wrote
        const kept = all.map((e) => ['translate', 'scale', 'border-radius'].map((k) => [k, e.style.getPropertyValue(k), e.style.getPropertyPriority(k)]))
        const z = (() => { const g2 = all.map((e) => e.style.cssText); all.forEach((e) => { const m = e.style; for (const k of ['translate', 'scale']) if (m.getPropertyPriority(k)) { m.removeProperty(k); const css = (K.find((x) => x.includes(`${k}:`) && e.write.toString && g2[all.indexOf(e)].includes(x.split(';').pop().split(':')[0]))); void css } }); return null })()
        void z; void kept
        all.forEach((e, i) => { for (const [k, v, p] of kept[i]) if (v) e.style.setProperty(k, v, p) })
        n++
        const seen = []
        const clean = ![...snapped].length && root.scrollTop === top
        for (let f = 0; f < 19; f++) { mc.frame(16); seen.push([f + 1, parts.map(box)]) }
        for (let f = 0; f < 10; f++) mc.frame(16)
        const end = parts.map(box)
        if (clean && root.scrollTop === top) for (const [f, at] of seen) at.forEach((b, i) => {
            if (a[i][2] < 1 || end[i][2] < 1 || a[i][3] < 1 || end[i][3] < 1) return
            looked++
            const q = (f * 16) / 320
            const due = a[i].map((v, k) => v + (end[i][k] - v) * q)
            const d = far(b, due)
            if (d > 1.2 && !bad.some((x) => x.startsWith(`#${seed} `))) bad.push(`#${seed} frame ${f}: ${i}<${parts[i].style.cssText.slice(0, 130)}> in <${parts[i].parentNode.style.cssText.slice(0, 110)}> ${show(b)} due ${show(due)} (${show(a[i])} to ${show(end[i])})`)
        })
        g.dispose(); host.remove()
    }
    hs.restore()
    say(`runs ${n} looked at ${looked} bad ${bad.length}\n    ${bad.slice(0, 14).join('\n    ')}`)
}

export async function L_CLEAN3() {
    await raf()
    const hs = hush()
    const bad = []
    let n = 0, looked = 0
    const t0 = performance.now()
    for (let seed = 1; performance.now() - t0 < 30000 && seed < 9000; seed++) {
        const r = rng(seed * 17 + 3)
        const int = (a, b) => a + Math.floor(r() * (b - a + 1))
        const pick = (l) => l[int(0, l.length - 1)]
        const mc = createManualClock()
        const snapped = new Set()
        const g = createLayoutGroup({ clock: mc.clock, transition: line(0.32), reducedMotion: 'ignore', onSnap: (e) => snapped.add(e) })
        const P = ['display:flow-root', 'display:flow-root;direction:rtl', 'display:flex;flex-wrap:wrap;justify-content:center', 'display:grid;grid-template-columns:1fr 2fr', 'display:flow-root;writing-mode:vertical-rl', 'display:flow-root;padding:5%;border:2px solid', 'overflow:auto;direction:rtl', 'display:flex;flex-direction:column;align-items:flex-end']
        const K = ['', '', 'position:sticky;top:0', 'float:right', 'position:absolute;right:5px;bottom:9%', 'scale:0.8;transform-origin:10% 90%', 'translate:4px 10%', 'transform-origin:0 0', 'margin:0 auto', 'transform:scale(1.2) translate(10%, 3px)', 'box-sizing:border-box;padding:6px;border:2px solid']
        const host = make('position:absolute;left:25px;top:15px;width:640px;height:600px')
        const root = make(`width:500px;height:${pick(['400px', '150px'])};position:relative;${pick(P)}`, host)
        const parts = [], all = []
        const size = () => `width:${pick([`${int(20, 220)}px`, `${int(10, 90)}%`])};height:${int(12, 120)}px`
        const kid = (parent, depth) => { const e = make('', parent); const inner = depth < 2 && r() < 0.5 ? `${pick(P)};` : ''; const own = pick(K); e.write = () => { e.style.cssText = `${size()};${inner}${own}${/position/.test(own) ? '' : ';position:relative'}` }; e.write(); all.push(e); if (r() < 0.75) parts.push(e); if (inner) for (let i = 0, m = int(1, 2); i < m; i++) kid(e, depth + 1) }
        for (let i = 0, m = int(1, 4); i < m; i++) kid(root, 0)
        for (const e of parts) g.add(e)
        void g.update(() => {}); mc.frame(16)
        if (r() < 0.3) root.scrollTop = int(0, 50)
        const a = parts.map(box)
        const top = root.scrollTop
        void g.update(() => { for (const e of all) if (r() < 0.5) e.write(); if (r() < 0.4) root.style.width = '380px'; if (r() < 0.3) root.append(root.firstChild) })
        // where each goes: the same page, without what Ani wrote
        const kept = all.map((e) => ['translate', 'scale', 'border-radius'].map((k) => [k, e.style.getPropertyValue(k), e.style.getPropertyPriority(k)]))
        const z = (() => { const g2 = all.map((e) => e.style.cssText); all.forEach((e) => { const m = e.style; for (const k of ['translate', 'scale']) if (m.getPropertyPriority(k)) { m.removeProperty(k); const css = (K.find((x) => x.includes(`${k}:`) && e.write.toString && g2[all.indexOf(e)].includes(x.split(';').pop().split(':')[0]))); void css } }); return null })()
        void z; void kept
        all.forEach((e, i) => { for (const [k, v, p] of kept[i]) if (v) e.style.setProperty(k, v, p) })
        n++
        const seen = []
        const clean = ![...snapped].length && root.scrollTop === top
        for (let f = 0; f < 19; f++) { mc.frame(16); seen.push([f + 1, parts.map(box)]) }
        for (let f = 0; f < 10; f++) mc.frame(16)
        const end = parts.map(box)
        if (clean && root.scrollTop === top) for (const [f, at] of seen) at.forEach((b, i) => {
            if (a[i][2] < 1 || end[i][2] < 1 || a[i][3] < 1 || end[i][3] < 1) return
            looked++
            const q = (f * 16) / 320
            const due = a[i].map((v, k) => v + (end[i][k] - v) * q)
            const d = far(b, due)
            if (d > 1.2 && !bad.some((x) => x.startsWith(`#${seed} `))) bad.push(`#${seed} frame ${f}: ${i}<${parts[i].style.cssText.slice(0, 130)}> in <${parts[i].parentNode.style.cssText.slice(0, 110)}> ${show(b)} due ${show(due)} (${show(a[i])} to ${show(end[i])})`)
        })
        g.dispose(); host.remove()
    }
    hs.restore()
    say(`runs ${n} looked at ${looked} bad ${bad.length}\n    ${bad.slice(0, 14).join('\n    ')}`)
}

export async function W_TRACE() {
    await raf()
    const hs = hush()
    const bad = []
    let n = 0, looked = 0
    const t0 = performance.now()
    for (const [seed, who] of [[640, 1], [691, 1], [1018, 5]]) {
        const r = rng(seed * 17 + 3)
        const int = (a, b) => a + Math.floor(r() * (b - a + 1))
        const pick = (l) => l[int(0, l.length - 1)]
        const mc = createManualClock()
        const snapped = new Set()
        const g = createLayoutGroup({ clock: mc.clock, transition: line(0.32), reducedMotion: 'ignore', onSnap: (e) => snapped.add(e) })
        const P = ['display:flow-root', 'display:flow-root;direction:rtl', 'display:flex;flex-wrap:wrap;justify-content:center', 'display:grid;grid-template-columns:1fr 2fr', 'display:flow-root;writing-mode:vertical-rl', 'display:flow-root;padding:5%;border:2px solid', 'overflow:auto;direction:rtl', 'display:flex;flex-direction:column;align-items:flex-end']
        const K = ['', '', 'position:sticky;top:0', 'float:right', 'position:absolute;right:5px;bottom:9%', 'scale:0.8;transform-origin:10% 90%', 'translate:4px 10%', 'transform-origin:0 0', 'margin:0 auto', 'transform:scale(1.2) translate(10%, 3px)', 'box-sizing:border-box;padding:6px;border:2px solid']
        const host = make('position:absolute;left:25px;top:15px;width:640px;height:600px')
        const root = make(`width:500px;height:${pick(['400px', '150px'])};position:relative;${pick(P)}`, host)
        const parts = [], all = []
        const size = () => `width:${pick([`${int(20, 220)}px`, `${int(10, 90)}%`])};height:${int(12, 120)}px`
        const kid = (parent, depth) => { const e = make('', parent); const inner = depth < 2 && r() < 0.5 ? `${pick(P)};` : ''; const own = pick(K); e.write = () => { e.style.cssText = `${size()};${inner}${own}${/position/.test(own) ? '' : ';position:relative'}` }; e.write(); all.push(e); if (r() < 0.75) parts.push(e); if (inner) for (let i = 0, m = int(1, 2); i < m; i++) kid(e, depth + 1) }
        for (let i = 0, m = int(1, 4); i < m; i++) kid(root, 0)
        for (const e of parts) g.add(e)
        void g.update(() => {}); mc.frame(16)
        if (r() < 0.3) root.scrollTop = int(0, 50)
        const a = parts.map(box)
        const top = root.scrollTop
        const said = g.update(() => { for (const e of all) if (r() < 0.5) e.write(); if (r() < 0.4) root.style.width = '380px'; if (r() < 0.3) root.append(root.firstChild) })
        // where each goes: the same page, without what Ani wrote
        const kept = all.map((e) => ['translate', 'scale', 'border-radius'].map((k) => [k, e.style.getPropertyValue(k), e.style.getPropertyPriority(k)]))
        const z = (() => { const g2 = all.map((e) => e.style.cssText); all.forEach((e) => { const m = e.style; for (const k of ['translate', 'scale']) if (m.getPropertyPriority(k)) { m.removeProperty(k); const css = (K.find((x) => x.includes(`${k}:`) && e.write.toString && g2[all.indexOf(e)].includes(x.split(';').pop().split(':')[0]))); void css } }); return null })()
        void z; void kept
        all.forEach((e, i) => { for (const [k, v, p] of kept[i]) if (v) e.style.setProperty(k, v, p) })
        n++
        const seen = []
        const clean = ![...snapped].length && root.scrollTop === top
        const e0 = parts[who]
        const tell = (w) => bad.push(`#${seed} ${w}: rect ${show(box(e0))} own ${e0.offsetWidth}x${e0.offsetHeight} translate ${e0.style.translate} scale ${e0.style.scale} computed ${getComputedStyle(e0).scale} parent ${show(box(e0.parentNode))} pscale ${e0.parentNode.style.scale}`)
        bad.push(`#${seed} from ${show(a[who])} root ${root.style.cssText.slice(0, 160)} top ${root.scrollTop}`); all.forEach((e, q) => bad.push(`#${seed}   ${q}${parts.includes(e) ? ` p${parts.indexOf(e)}` : ''} in ${all.indexOf(e.parentNode)} ${e.style.cssText.replace(/will-change[^;]*;/, '').slice(0, 260)} now ${show(box(e))} ${parts.includes(e) ? `was ${show(a[parts.indexOf(e)])}` : ''}`)); void said.then((x) => bad.push(`#${seed} REPORT ${JSON.stringify(x, (k, v) => (v instanceof Element ? `p${parts.indexOf(v)}` : v)).slice(0, 700)}`))
        tell('at once')
        for (let f = 0; f < 19; f++) { mc.frame(16); if (f < 3) { tell(`frame ${f + 1}`); if (f === 1) { await raf(); await raf(); tell('two real frames later'); void document.body.offsetHeight; e0.style.outline = '1px solid'; tell('after a touch') } } seen.push([f + 1, parts.map(box)]) }
        for (let f = 0; f < 10; f++) mc.frame(16)
        const end = parts.map(box)
        if (clean && root.scrollTop === top) for (const [f, at] of seen) at.forEach((b, i) => {
            if (a[i][2] < 1 || end[i][2] < 1 || a[i][3] < 1 || end[i][3] < 1) return
            looked++
            const q = (f * 16) / 320
            const due = a[i].map((v, k) => v + (end[i][k] - v) * q)
            const d = far(b, due)
            if (d > 1.2 && !bad.some((x) => x.startsWith(`#${seed} `))) bad.push(`#${seed} frame ${f}: ${i}<${parts[i].style.cssText.slice(0, 130)}> in <${parts[i].parentNode.style.cssText.slice(0, 110)}> ${show(b)} due ${show(due)} (${show(a[i])} to ${show(end[i])})`)
        })
        await sleep(20); g.dispose(); host.remove()
    }
    hs.restore()
    say(`runs ${n} looked at ${looked} bad ${bad.length}\n    ${bad.slice(0, 150).join('\n    ')}`)
}
