// @ts-nocheck temporary audit probes (rehearsal/judge), second audit: layout
import { ani } from '@freestylejs/ani-core'
import { createManualClock } from '@freestylejs/ani-core/testing'
import { createLayoutGroup, createPresence, layoutRuntime } from '@freestylejs/ani-layout'
import { hush, linear, make, r1, raf, rect, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { S_SEQ_A: 90000, S_SEQ_B: 90000, S_SEQ_C: 90000, S_WAAPI: 90000, S_IDS: 30000, S_SCROLL: 30000, S_CARRIED: 20000, S_ZOOM: 20000 }

/** A participant the engine cannot follow, in a parent that grows: what is drawn on the way, and what is said. */
export async function S_CARRIED() {
    const out = {}
    for (const [name, css, inner] of [
        ['hidden child', 'display:none', ''],
        ['empty child', 'height:0;width:0;padding:0', ''],
        ['inline child', 'display:inline', 'text'],
        ['contents child', 'display:contents', 'text'],
        ['rotated', 'rotate:30deg', ''],
        ['zoomed', 'zoom:1.25', ''],
        ['skewed', 'transform:skewX(20deg)', ''],
        ['rotating (css animation on rotate)', 'animation: jspin 1s linear infinite', ''],
        ['plain', '', ''],
        ['detached display none parent', 'display:none', ''],
    ]) {
        const h = hush()
        const snaps = []
        const group = createLayoutGroup({ transition: linear(), onSnap: (_, why) => snaps.push(why) })
        const parent = make('position:absolute;left:20px;top:20px;width:100px;height:120px')
        const child = make(`width:60px;height:40px;${css}`, parent, inner)
        group.add(parent)
        group.add(child)
        await raf()
        const was = rect(child)
        const wasP = rect(parent)
        const done = group.update(() => void (parent.style.width = '300px'))
        const t0 = rect(child)
        await sleep(240)
        const mid = rect(child)
        const again = group.update(() => {})
        const report = await done
        await again
        out[name] = { was, wasP, t0, mid, end: rect(child), snaps, status: report.status, reported: report.snapped.length, warned: h.said.length, warn: h.said[0]?.slice(0, 110) }
        h.restore()
        group.dispose()
        parent.remove()
    }
    say(out)
}
/** CSS zoom around participants, and a shared element between one zoom and another. */
export async function S_ZOOM() {
    const out = {}
    for (const how of ['in a zoomed wrapper', 'from outside into a zoomed wrapper', 'out of a zoomed wrapper', 'html zoom', 'zoomed wrapper, scrolled']) {
        const h = hush()
        const snaps = []
        const group = createLayoutGroup({ transition: linear(), onSnap: (_, why) => snaps.push(why) })
        const wrap = make(`position:absolute;left:0;top:0;width:600px;height:500px;${how === 'html zoom' ? '' : 'zoom:1.5;'}${how.endsWith('scrolled') ? 'overflow:auto' : ''}`)
        if (how.endsWith('scrolled')) make('height:3000px', wrap)
        if (how === 'html zoom') document.documentElement.style.zoom = '1.5'
        if (how.endsWith('scrolled')) wrap.scrollTop = 40
        const plain = make('position:absolute;left:0;top:0;width:600px;height:500px')
        const [first, second] = how.startsWith('from') ? [plain, wrap] : how.startsWith('out') ? [wrap, plain] : [wrap, wrap]
        const a = make('position:absolute;left:40px;top:60px;width:80px;height:50px', first)
        let seen = a
        const drop = group.add(a, { layoutId: 'z' })
        await group.update(() => {})
        await raf()
        // what the browser draws, whatever it says: hit tests
        const drawn = (el) => {
            const hit = (x, y) => document.elementsFromPoint(x, y).includes(el)
            let l = -1, t = -1, r = -1, b = -1
            for (let y = 0; y < 560; y += 4) for (let x = 0; x < 900; x += 4) if (hit(x, y)) { if (l < 0 || x < l) l = x; if (t < 0) t = y; if (x > r) r = x; b = y }
            return [l, t, r - l, b - t]
        }
        const was = { rect: rect(a), drawn: drawn(a) }
        const p = first === second
            ? group.update(() => { a.style.left = '240px'; a.style.top = '160px' })
            : group.update(() => {
                  drop()
                  a.remove()
                  seen = make('position:absolute;left:240px;top:160px;width:80px;height:50px', second)
                  group.add(seen, { layoutId: 'z' })
              })
        const t0 = { rect: rect(seen), drawn: drawn(seen), translate: seen.style.translate, scale: seen.style.scale }
        await p
        out[how] = { was, t0, end: { rect: rect(seen), drawn: drawn(seen) }, snaps, warned: h.said[0] }
        h.restore()
        group.dispose()
        wrap.remove()
        plain.remove()
        document.documentElement.style.zoom = ''
    }
    say(out)
}
/** The first handoff of a group, in its variations. */
export async function S_IDS() {
    const out = {}
    const card = 'position:absolute;left:500px;top:300px;width:80px;height:80px'
    const sheet = 'position:absolute;left:300px;top:100px;width:200px;height:200px'
    const run = async (name, fn) => {
        const h = hush()
        const snaps = []
        const group = createLayoutGroup({ transition: linear(0.3), onSnap: (_, why) => snaps.push(why) })
        const keep = []
        const row = {}
        try {
            await fn(group, row, keep)
        } catch (e) {
            row.threw = e.message.slice(0, 200)
        }
        row.snaps = snaps
        row.warned = h.said.map((w) => w.slice(0, 90))
        h.restore()
        group.dispose()
        for (const el of keep) el.remove()
        out[name] = row
    }
    const swap = async (group, row, keep, a, drop, parent = document.body) => {
        let b
        const p = group.update(() => {
            drop()
            a.remove()
            b = make(sheet, parent)
            group.add(b, { layoutId: 'x' })
        })
        row.first = rect(b)
        keep.push(b)
        row.status = (await p).status
        row.end = rect(b)
    }
    await run('two cards with the id before any flush, the newest goes', async (g, row, keep) => {
        const other = make('position:absolute;left:10px;top:10px;width:30px;height:30px')
        keep.push(other)
        g.add(other, { layoutId: 'x' })
        const a = make(card)
        const drop = g.add(a, { layoutId: 'x' })
        await swap(g, row, keep, a, drop)
    })
    await run('two cards, the newest is hidden, the shown one goes', async (g, row, keep) => {
        const a = make(card)
        const drop = g.add(a, { layoutId: 'x' })
        const other = make(`${sheet};display:none`)
        keep.push(other)
        g.add(other, { layoutId: 'x' })
        await sleep(30)
        const p = g.update(() => {
            drop()
            a.remove()
            other.style.display = ''
        })
        row.first = rect(other)
        row.status = (await p).status
    })
    await run('the id is set later', async (g, row, keep) => {
        const a = make(card)
        const drop = g.add(a, {})
        await g.update(() => {})
        g.set(a, { layoutId: 'x' })
        await swap(g, row, keep, a, drop)
    })
    await run('capture, then flush by hand', async (g, row, keep) => {
        const a = make(card)
        const drop = g.add(a, { layoutId: 'x' })
        g.capture()
        drop()
        a.remove()
        const b = make(sheet)
        keep.push(b)
        g.add(b, { layoutId: 'x' })
        const p = g.flush()
        row.first = rect(b)
        row.status = (await p).status
    })
    await run('removed in one update, its place taken in the next', async (g, row, keep) => {
        const a = make(card)
        const drop = g.add(a, { layoutId: 'x' })
        await g.update(() => { drop(); a.remove() })
        await sleep(100)
        let b
        const p = g.update(() => { b = make(sheet); g.add(b, { layoutId: 'x' }) })
        keep.push(b)
        row.first = rect(b)
        row.status = (await p).status
    })
    await run('removed long ago, its place taken much later', async (g, row, keep) => {
        const a = make(card)
        const drop = g.add(a, { layoutId: 'x' })
        await g.update(() => { drop(); a.remove() })
        await sleep(1300)
        let b
        const p = g.update(() => { b = make(sheet); g.add(b, { layoutId: 'x' }) })
        keep.push(b)
        row.first = rect(b)
        row.status = (await p).status
    })
    await run('the first leaves by presence and crossfades', async (g, row, keep) => {
        const a = make(card)
        g.add(a, { layoutId: 'x' })
        const pr = createPresence(a, { enter: { scale: 1 }, exit: { scale: 1 } })
        keep.push(a)
        await sleep(30)
        let b
        const p = g.update(() => { void pr.exit(); b = make(sheet); g.add(b, { layoutId: 'x' }) })
        keep.push(b)
        row.first = rect(b)
        row.opacities = [getComputedStyle(a).opacity, getComputedStyle(b).opacity]
        row.status = (await p).status
        row.after = [a.getAttribute('style'), b.getAttribute('style')]
    })
    await run('in a closed shadow root', async (g, row, keep) => {
        const host = make('')
        keep.push(host)
        const root = host.attachShadow({ mode: 'closed' })
        const a = make(card, root)
        const drop = g.add(a, { layoutId: 'x' })
        await swap(g, row, keep, a, drop, root)
    })
    await run('in an iframe', async (g, row, keep) => {
        const frame = document.createElement('iframe')
        frame.style.cssText = 'position:absolute;left:0;top:0;width:900px;height:600px;border:0'
        document.body.append(frame)
        keep.push(frame)
        const doc = frame.contentDocument
        doc.body.style.margin = '0'
        const mk = (css) => { const el = doc.createElement('div'); el.style.cssText = css; doc.body.append(el); return el }
        const a = mk(card)
        const drop = g.add(a, { layoutId: 'x' })
        let b
        const p = g.update(() => { drop(); a.remove(); b = mk(sheet); g.add(b, { layoutId: 'x' }) })
        row.first = rect(b)
        row.status = (await p).status
    })
    await run('a throwing update, then a right one', async (g, row, keep) => {
        const a = make(card)
        const drop = g.add(a, { layoutId: 'x' })
        try { g.update(() => { throw new Error('mine') }) } catch {}
        await swap(g, row, keep, a, drop)
    })
    await run('a manual clock whose time is not the page\'s', async (_, row, keep) => {
        const mc = createManualClock()
        const g = createLayoutGroup({ transition: linear(0.3), clock: mc.clock })
        const a = make(card)
        const drop = g.add(a, { layoutId: 'x' })
        let b
        const p = g.update(() => { drop(); a.remove(); b = make(sheet); g.add(b, { layoutId: 'x' }) })
        keep.push(b)
        row.first = rect(b)
        mc.frames(10)
        row.mid = rect(b)
        mc.frames(40)
        row.status = (await p).status
        g.dispose()
    })
    say(out)
}
/** A handoff out of a page that still scrolls, with the main thread held for a while. */
export async function S_SCROLL() {
    const out = {}
    for (const busy of [0, 200]) {
        const diag = []
        const off = layoutRuntime.onDiagnostic((d) => diag.push(d.code))
        const group = createLayoutGroup({ transition: linear(0.3) })
        const host = make('position:absolute;left:0;top:0;width:400px;height:400px;overflow:auto')
        const tall = make('height:30000px;position:relative', host)
        const a = make('position:absolute;left:10px;top:20px;width:80px;height:80px', tall)
        const drop = group.add(a, { layoutId: 'x' })
        await group.update(() => {})
        host.scrollTo({ top: 20000, behavior: 'smooth' })
        await sleep(120)
        const t = performance.now()
        while (performance.now() - t < busy);
        const at = host.scrollTop
        a.style.top = `${at + 50}px`
        let b
        const p = group.update(() => {
            drop()
            a.remove()
            b = make('position:fixed;left:300px;top:100px;width:200px;height:200px')
            group.add(b, { layoutId: 'x' })
        })
        out[`busy ${busy}`] = { first: rect(b), diag: [...new Set(diag)], scrolled: [at, host.scrollTop] }
        await p
        off()
        group.dispose()
        b.remove()
        host.remove()
    }
    say(out)
}

const natural = (group, parts) => {
    const styles = parts.map((e) => e.getAttribute('style'))
    const drawn = parts.map(rect)
    group.dispose()
    const now = parts.map(rect)
    const off = []
    parts.forEach((e, i) => {
        if (now[i].some((x, j) => Math.abs(x - drawn[i][j]) > 0.1)) off.push(`end ${e.dataset.n} ${drawn[i]} natural ${now[i]}`)
        if (styles[i] !== e.getAttribute('style')) off.push(`style ${e.dataset.n} ${styles[i]} | ${e.getAttribute('style')}`)
    })
    return off
}
/** Sequences of changes, takes, releases and handoffs; each starts from what was drawn. */
async function sequences(from, to, only = null) {
    const bad = []
    const counts = {}
    const h = hush()
    for (let seed = from; seed < to; seed++) {
        if (only && !only.includes(seed)) continue
        const traj = new Map(); const odd = new Set()
        const r = rng(seed)
        const pick = (a) => a[Math.floor(r() * a.length)]
        const int = (a, b) => Math.round(a + r() * (b - a))
        const mc = createManualClock()
        const snapped = new Set()
        const spring = r() < 0.5
        const transition = spring ? ani.spring({ duration: 0.4, bounce: pick([0, 0.2, 0.4]) }) : pick([linear(0.4), ani.curve({ duration: 0.4, ease: 'inOut' })])
        const group = createLayoutGroup({ clock: mc.clock, transition, reducedMotion: 'ignore', onSnap: (el, why) => { snapped.add(el); counts[why] = (counts[why] ?? 0) + 1 } })
        const root = make(`position:absolute;left:${int(0, 40)}px;top:${int(0, 40)}px;width:900px;height:900px;${r() < 0.5 ? 'display:flex;flex-wrap:wrap;align-content:flex-start;gap:8px;' : ''}${r() < 0.2 ? 'direction:rtl;' : ''}${r() < 0.3 ? 'overflow:auto;height:500px;' : ''}`)
        let n = 0
        const parts = []
        const add = (parent, opts = {}) => {
            const el = make(`width:${int(40, 260)}px;height:${int(30, 200)}px;flex:none;position:relative;${r() < 0.2 ? 'box-sizing:border-box;padding:5px;border:2px solid;' : ''}${r() < 0.2 ? 'border-radius:12px;' : ''}`, parent)
            el.dataset.n = String(n++)
            el.opts = { radius: r() < 0.3, ...(r() < 0.15 ? { layout: 'position' } : {}), ...opts }
            el.drop = group.add(el, el.opts)
            parts.push(el)
            return el
        }
        for (let i = int(2, 4); i > 0; i--) {
            const el = add(root, r() < 0.3 ? { layoutId: `id${i}` } : {})
            if (r() < 0.6) { const kid = add(el); if (r() < 0.3) add(kid) }
            if (r() < 0.3) add(el)
        }
        const log = [`root ${root.style.cssText} ${spring ? 'spring' : 'curve'}`, ...parts.map((e) => `${e.dataset.n}<${e.parentElement.dataset.n ?? '-'} ${e.style.cssText} ${JSON.stringify(e.opts)}`)]
        const off = []
        void group.update(() => {})
        mc.frame(16)
        let hold = null
        const open = []
        const under = (el) => [...snapped].some((s) => s === el || s.contains(el))
        const near = (a, b, eps) => a.every((x, j) => Math.abs(x - b[j]) <= eps)
        const steady = (what, before, op, skip = () => false) => {
            const was = new Map(parts.filter((e) => e.isConnected).map((e) => [e, rect(e)]))
            snapped.clear()
            op()
            for (const [e, b] of was) {
                if (!e.isConnected || under(e) || skip(e)) continue
                const now = rect(e)
                const mode = e.opts.layout
                if (mode === 'position' ? !near(b.slice(0, 2), now.slice(0, 2), 1e9) : !near(b, now, 1.3)) off.push(`${what}: ${e.dataset.n} ${b} -> ${now}`)
            }
            void before
        }
        for (let s = 0; s < 9 && off.length === 0; s++) {
            const k = r()
            if (k < 0.45) {
                const e = pick(parts)
                const which = int(0, 4)
                const what = `#${s} change ${e.dataset.n}:${which}`
                log.push(what)
                steady(what, null, () => open.push(group.update(() => {
                    if (which === 0) e.style.width = `${int(40, 260)}px`
                    if (which === 1) e.style.height = `${int(30, 200)}px`
                    if (which === 2) e.style.marginLeft = `${int(0, 90)}px`
                    if (which === 3) e.parentElement.prepend(e)
                    if (which === 4) root.scrollTop = int(0, 80)
                })))
            } else if (k < 0.6 && hold === null) {
                const e = pick(parts)
                log.push(`#${s} take ${e.dataset.n}`)
                steady(`#${s} take ${e.dataset.n}`, null, () => {
                    try {
                        hold = { e, h: group.take(e), at: null, o: { x: 0, y: 0 } }
                    } catch (error) {
                        log.push('refused')
                        counts.refused = (counts.refused ?? 0) + 1
                        if (!error.message.includes('held ancestor')) off.push(error.message)
                    }
                })
                if (hold) hold.at = rect(e)
            } else if (k < 0.75 && hold !== null) {
                const o = { x: int(-120, 120), y: int(-120, 120) }
                log.push(`#${s} move ${hold.e.dataset.n} ${o.x},${o.y}`)
                hold.h.move(o)
                hold.o = o
                mc.frame(16)
                const now = rect(hold.e)
                const origin = (b) => [b[0] + b[2] / 2, b[1] + b[3] / 2]
                const [ax, ay] = origin(hold.at)
                const [bx, by] = origin(now)
                if (hold.h.state === 'held' && (Math.abs(bx - ax - o.x) > 1.5 || Math.abs(by - ay - o.y) > 1.5)) off.push(`#${s} held ${hold.e.dataset.n} at ${r1(bx - ax)},${r1(by - ay)} not ${o.x},${o.y}`)
            } else if (hold !== null) {
                const how = r() < 0.5 ? 'release' : 'cancel'
                log.push(`#${s} ${how}`)
                const { h } = hold
                steady(`#${s} ${how}`, null, () => void (how === 'release' ? h.release({ x: int(-400, 400), y: int(-400, 400) }) : h.cancel()))
                hold = null
            } else {
                const e = parts.find((p) => p.opts.layoutId && p.children.length === 0)
                if (e) {
                    log.push(`#${s} handoff ${e.dataset.n}`)
                    const was = rect(e)
                    let b
                    steady(`#${s} handoff`, null, () => open.push(group.update(() => {
                        e.drop()
                        e.remove()
                        parts.splice(parts.indexOf(e), 1)
                        b = add(root, { layoutId: e.opts.layoutId, layout: true })
                    })))
                    if (!under(b) && !near(was, rect(b), 1.3)) off.push(`#${s} handoff from ${was} first ${rect(b)}`)
                }
            }
            // frames in between: nothing jumps
            for (const t of traj.values()) t.push(`|${log[log.length - 1] ?? ''}|`)
            let last = new Map(parts.map((e) => [e, rect(e)]))
            for (let f = int(0, 14); f > 0; f--) {
                mc.frame(16)
                for (const e of parts) {
                    const now = rect(e)
                    const b = last.get(e)
                    if (!traj.has(e)) traj.set(e, []); traj.get(e).push(now.slice(0, 2).map((x) => Math.round(x)).join('/'))
                    if (b && now.some((x, j) => Math.abs(x - b[j]) > 70)) odd.add(e), off.push(`#${s} frame jump ${e.dataset.n} ${b} -> ${now}`)
                    last.set(e, now)
                }
            }
        }
        if (hold) void hold.h.cancel()
        mc.frames(140)
        let resolved = 0
        for (const p of open) void p.then(() => resolved++)
        await sleep(0)
        if (resolved !== open.length) off.push(`${open.length - resolved} reports never came`)
        if (group.stats.tracks || group.stats.holds) off.push(`left ${group.stats.tracks} tracks ${group.stats.holds} holds`)
        for (const e of odd) off.push(`TRAJ ${spring} ${e.dataset.n} ${traj.get(e).join(' ')}`)
        if (mc.pending) off.push('the clock still runs')
        off.push(...natural(group, parts))
        if (off.length) bad.push({ seed, off, log })
        root.remove()
    }
    h.restore()
    say(`sequences ${from}-${to} snaps ${JSON.stringify(counts)} bad ${bad.length} [${bad.map((b) => b.seed)}]\n    ${bad.slice(0, 8).map((b) => `#${b.seed} ${b.off.slice(0, 9).join(' ;; ')}\n        ${b.log.join('\n        ')}`).join('\n    ')}`)
}
export const S_SEQ_A = () => sequences(1, 400)
export const S_SEQ_B = () => sequences(400, 800)
export const S_SEQ_C = () => sequences(800, 1200)
/** The browser's layout engine: changes in flight start where the browser draws, and end where layout is. */
export async function S_WAAPI() {
    const bad = []
    const h = hush()
    let checked = 0
    let drift = 0
    const moved = []
    await Promise.all(Array.from({ length: 40 }, async (_, k) => {
        const r = rng(700 + k)
        const int = (a, b) => Math.round(a + r() * (b - a))
        const snaps = []
        const transition = k % 3 === 0 ? ani.spring({ duration: 0.3, bounce: 0.3 }) : linear(0.3)
        const group = createLayoutGroup({ engine: 'waapi', transition, reducedMotion: 'ignore', onSnap: (el, why) => snaps.push(`${el.dataset.n} ${why}`) })
        const root = make(`position:absolute;left:0;top:0;width:${int(300, 800)}px;height:900px;${k % 2 ? 'display:flex;flex-wrap:wrap;align-content:flex-start;' : ''}${k % 5 === 0 ? 'direction:rtl;' : ''}`)
        const parts = Array.from({ length: 5 }, (_, i) => {
            const el = make(`width:${int(40, 200)}px;height:${int(20, 90)}px;flex:none;${i === 1 ? 'translate:10px 20%;' : ''}${i === 2 ? 'transform:translate(7px,3px);' : ''}`, root)
            el.dataset.n = `${k}.${i}`
            el.own = el.getAttribute('style')
            group.add(el, { layout: 'position' })
            return el
        })
        const open = []
        for (let s = 0; s < 7; s++) {
            const which = int(0, 3)
            const e = parts[int(0, 4)]
            snaps.length = 0
            const idle = parts.map(rect)
            const was = parts.map(rect)
            if (idle.some((b, i) => b.some((x, j) => Math.abs(x - was[i][j]) > 0.01))) drift++
            const time = document.timeline.currentTime
            open.push(group.update(() => {
                if (which === 0) root.prepend(e)
                if (which === 1) root.append(e)
                if (which === 2) e.style.marginLeft = `${int(0, 120)}px`
                if (which === 3) e.style.marginTop = `${int(0, 120)}px`
            }))
            const now = parts.map(rect)
            if (document.timeline.currentTime !== time) moved.push(r1(document.timeline.currentTime - time))
            parts.forEach((p, i) => {
                checked++
                if (snaps.some((x) => x.startsWith(p.dataset.n))) return
                if ([0, 1].some((j) => Math.abs(was[i][j] - now[i][j]) > 1.2)) bad.push(`${p.dataset.n} s${s}:${which} ${was[i]} -> ${now[i]}`)
            })
            if (snaps.length) bad.push(`snaps ${snaps}`)
            await sleep(int(10, 260))
        }
        const reports = await Promise.all(open)
        void reports
        await sleep(50)
        const left = parts.filter((p) => p.getAnimations().length)
        if (left.length) bad.push(`${k}: ${left.length} animations left`)
        bad.push(...natural(group, parts))
        root.remove()
    }))
    h.restore()
    say({ checked, drift, moved: moved.length, most: Math.max(...moved), bad: bad.length, first: bad.slice(0, 12), warned: [...new Set(h.said)].slice(0, 4) })
}
/** What is asked of the browser once, in a page not shown yet; a radius at rest under a scale; scrollbars that take place. */
export async function S_ONCE() {
    const out = {}
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:absolute;left:0;top:0;width:900px;height:600px;border:0'
    document.body.append(frame)
    const doc = frame.contentDocument
    doc.body.style.margin = '0'
    for (const hidden of [false, true]) {
        const f = document.createElement('iframe')
        f.style.cssText = frame.style.cssText
        document.body.append(f)
        const d = f.contentDocument
        d.body.style.cssText = `margin:0;${hidden ? 'display:none' : ''}`
        const el = d.createElement('div')
        el.style.cssText = 'position:absolute;left:10px;top:10px;width:100.3px;height:40px'
        d.body.append(el)
        const g = createLayoutGroup({ transition: linear(0.3) })
        const h = hush()
        g.add(el)
        await g.update(() => void (el.style.width = '120.3px'))
        d.body.style.display = ''
        await raf()
        const was = rect(el)
        const p = g.update(() => void (el.style.cssText = 'position:absolute;left:10px;top:10px;width:901.3px;height:40px'))
        out[hidden ? 'asked while hidden' : 'asked while shown'] = { was, first: el.getBoundingClientRect().left + ' ' + el.getBoundingClientRect().width }
        await p
        h.restore()
        g.dispose()
        f.remove()
    }
    frame.remove()
    for (const css of ['', 'scale:0.5', 'scale:2']) {
        const g = createLayoutGroup({ transition: linear(0.4) })
        const el = make(`position:absolute;left:100px;top:100px;width:100px;height:100px;border-radius:20px;${css}`)
        g.add(el, { radius: true })
        await g.update(() => {})
        await raf()
        const seen = () => {
            const s = getComputedStyle(el)
            const [x, y = x] = s.borderTopLeftRadius.split(' ').map((p) => p.endsWith('%') ? Number.parseFloat(p) / 100 * 1 : Number.parseFloat(p))
            const b = el.getBoundingClientRect()
            return [r1(x * b.width / el.offsetWidth), r1(y * b.height / el.offsetHeight), r1(b.width)]
        }
        const was = seen()
        const p = g.update(() => { el.style.width = '200px' })
        const first = seen()
        await sleep(200)
        const mid = seen()
        await p
        out[`radius ${css || 'plain'}`] = { was, first, mid, end: seen() }
        g.dispose()
        el.remove()
    }
    say(out)
}

export const S_ODD = () => sequences(1, 800, [135, 401, 503, 694, 588, 769])
