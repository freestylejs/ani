// @ts-nocheck temporary audit probes (rehearsal/judge)
import { ani } from '@freestylejs/ani-core'
import { Pan, PointerTracker } from '@freestylejs/ani-gesture'
import { createLayoutGroup, retimeViewTransition, viewTransition } from '@freestylejs/ani-layout'
import { popBox } from '../../../packages/binding/src/pop_geometry'

export const pageOptions = {}
export const knownFailures: Record<string, string> = {}
export const caseTimeouts: Record<string, number> = {}
const raf = () => new Promise((r) => requestAnimationFrame(r))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const r1 = (x) => Math.round(x * 100) / 100
const say = (o) => {
    throw new Error(`OBS ${typeof o === 'string' ? o : JSON.stringify(o)}`)
}
const make = (css, parent = document.body, text = '') => {
    const el = document.createElement('div')
    el.style.cssText = css
    el.textContent = text
    parent.append(el)
    return el
}
const rect = (el) => {
    const r = el.getBoundingClientRect()
    return [r1(r.left), r1(r.top), r1(r.width), r1(r.height)]
}

// N4: the default engine, real time
export async function P_N4() {
    const out = {}
    for (const [name, from, to] of [['width', 300, 0], ['borderRadius', 40, 0], ['paddingLeft', 80, 0], ['height', 200, 0]]) {
        const el = make('position:absolute;width:300px;height:80px;overflow:hidden')
        const v = ani.value({ [name]: from })
        v.bind(el)
        const run = v.to({ [name]: to }, ani.spring({ duration: 0.5, bounce: 0.5 }))
        const rows = []
        const t0 = performance.now()
        while (performance.now() - t0 < 1500) {
            await raf()
            const raw = v.get(name)
            const drawn = Number.parseFloat(getComputedStyle(el)[name === 'borderRadius' ? 'borderTopLeftRadius' : name])
            rows.push([Math.round(performance.now() - t0), r1(raw), r1(drawn)])
        }
        const neg = rows.filter((r) => r[1] < 0)
        out[name] = { framesBelowZero: neg.length, stuckAt: [...new Set(neg.map((r) => r[2]))].slice(0, 5), around: rows.slice(Math.max(0, rows.indexOf(neg[0]) - 2), rows.indexOf(neg[0]) + 6) }
        void run
        v.dispose()
        el.remove()
    }
    say(out)
}
// N1: default engine, real time
export async function P_N1() {
    const el = make('position:absolute;width:100px;height:40px;background:#000')
    const v = ani.value({ p: 0 })
    v.bind(el, ani.style({ opacity: ani.css`${'p'}%` }))
    v.to({ p: 100 }, ani.curve({ duration: 0.6, ease: 'linear' }))
    const rows = []
    for (let i = 0; i < 8; i++) {
        await sleep(90)
        rows.push([r1(v.get('p')), getComputedStyle(el).opacity])
    }
    say({ rows, keyframes: el.getAnimations().length })
}
// interruption: default and browser engine; same-task continuity
export async function P_INTERRUPT() {
    let seed = 7
    const r = () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
    const worst = []
    for (const engine of [undefined, ani.browser, ani.frames]) {
        const all = []
        await Promise.all(
            Array.from({ length: 24 }, async (_, n) => {
                const el = make('position:absolute;width:100px;height:40px')
                const v = ani.value({ translateX: 0, rotate: 0, opacity: 1 }, { ...(engine ? { engine } : {}), reducedMotion: 'ignore' })
                v.bind(el)
                const read = () => {
                    const s = getComputedStyle(el)
                    const m = new DOMMatrixReadOnly(s.transform === 'none' ? '' : s.transform)
                    return [m.e, (Math.atan2(m.b, m.a) * 180) / Math.PI, Number(s.opacity) * 100]
                }
                for (let i = 0; i < 6; i++) {
                    v.to({ translateX: r() * 600 - 300, rotate: r() * 120 - 60, opacity: 0.2 + r() * 0.6 }, r() < 0.5 ? ani.spring({ duration: 0.3 + r() * 0.5, bounce: r() * 0.6 }) : ani.curve({ duration: 0.2 + r() * 0.5, ease: 'inOut' }))
                    await sleep(30 + r() * 250)
                    const a = read()
                    const got = [v.get('translateX'), v.get('rotate'), v.get('opacity') * 100]
                    const vel = v.velocity
                    const speed = [vel.translateX, vel.rotate, vel.opacity * 100]
                    const k = r()
                    if (k < 0.3) v.stop()
                    else v.to({ translateX: r() * 600 - 300, rotate: r() * 120 - 60, opacity: 0.2 + r() * 0.6 }, ani.spring({ duration: 0.5, bounce: 0.2 }))
                    const b = read()
                    a.forEach((x, j) => {
                        const jump = Math.abs(b[j] - x)
                        const off = Math.abs(got[j] - x)
                        const ms = (d) => r1((1000 * Math.max(0, d - 0.3)) / Math.max(20, Math.abs(speed[j])))
                        all.push({ n, i, j, act: k < 0.3 ? 'stop' : 'to', jump: r1(jump), jumpMs: ms(jump), off: r1(off), offMs: ms(off), speed: r1(speed[j]) })
                    })
                }
                v.dispose()
                el.remove()
            })
        )
        worst.push({ engine: String(engine?.name ?? engine ?? 'default'), jump: all.sort((x, y) => y.jumpMs - x.jumpMs).slice(0, 4), off: [...all].sort((x, y) => y.offMs - x.offMs).slice(0, 4) })
    }
    say(worst)
}
caseTimeouts.P_INTERRUPT = 60000

// L1: an animation of a pseudo element
export async function P_L1() {
    const style = document.createElement('style')
    style.textContent = `@keyframes spin1{to{translate:10px 0}} .ps::before{content:'';position:absolute;width:4px;height:4px;animation:spin1 2s infinite alternate}`
    document.head.append(style)
    const out = {}
    for (const pseudo of [false, true]) {
        const snaps = []
        const group = createLayoutGroup({ transition: ani.curve({ duration: 0.4, ease: 'linear' }), onSnap: (_, why) => snaps.push(why) })
        const el = make('position:absolute;left:0;top:0;width:80px;height:80px')
        if (pseudo) el.className = 'ps'
        group.add(el)
        await raf()
        const p = group.update(() => {
            el.style.left = '300px'
        })
        await raf()
        await raf()
        out[pseudo ? 'animatedBefore' : 'plain'] = { at: rect(el)[0], snaps, report: await Promise.race([p, sleep(900).then(() => 'late')]) }
        group.dispose()
        el.remove()
    }
    style.remove()
    say(out)
}
// L2: scroll and scrollend order
export async function P_L2_EVENTS() {
    const out = {}
    const go = async (name, fn) => {
        const box = make('position:absolute;left:0;top:0;width:200px;height:200px;overflow:auto')
        const tall = make('height:2000px;position:relative', box)
        const mark = make('position:absolute;top:900px;height:20px;width:20px', tall)
        mark.tabIndex = 0
        if (name !== 'plain') {
            box.scrollTop = 800
            await sleep(400)
        }
        const log = []
        const t0 = performance.now()
        for (const type of ['scroll', 'scrollend']) document.addEventListener(type, (e) => e.target === box && log.push(`${type}@${Math.round(performance.now() - t0)}`), { capture: true })
        await fn(box, tall, mark)
        await sleep(900)
        out[name] = log.length > 8 ? [...log.slice(0, 3), '...', ...log.slice(-3)] : log
        box.remove()
    }
    await go('plain', (b) => void (b.scrollTop = 300))
    await go('intoView', (_b, _t, m) => m.scrollIntoView({ block: 'start' }))
    await go('focus', (b, _t, m) => {
        b.scrollTop = 0
        m.focus()
    })
    await go('shrink', (_b, t) => void (t.style.height = '400px'))
    await go('anchor', (_b, t) => void t.prepend(Object.assign(document.createElement('div'), { style: 'height:150px', textContent: 'x' })))
    await go('anchorFlow', (b, t) => {
        t.style.position = 'static'
        for (let i = 0; i < 40; i++) make('height:50px', t, `r${i}`)
        return sleep(50).then(() => make('height:130px', b, 'top') && b.prepend(b.lastChild))
    })
    await go('smooth', (b) => b.scrollTo({ top: 100, behavior: 'smooth' }))
    await go('smoothInterrupted', async (b) => {
        b.scrollTo({ top: 100, behavior: 'smooth' })
        await sleep(60)
        b.scrollTop = b.scrollTop + 0
        await sleep(60)
        b.style.overflow = 'hidden'
    })
    await go('hiddenMid', async (b) => {
        b.scrollTo({ top: 100, behavior: 'smooth' })
        await sleep(60)
        b.style.overflow = 'visible'
    })
    await go('displayNoneMid', async (b) => {
        b.scrollTo({ top: 100, behavior: 'smooth' })
        await sleep(60)
        b.style.display = 'none'
        await sleep(300)
        b.style.display = ''
    })
    await go('perFrame', async (b) => {
        for (let i = 0; i < 10; i++) {
            await raf()
            b.scrollTop += 5
        }
    })
    say({ onscrollend: 'onscrollend' in window, out })
}
caseTimeouts.P_L2_EVENTS = 40000
// L2b: the document clamps when a page shrinks, then a handoff to a fixed lead
export async function P_L2_HANDOFF() {
    const out = {}
    for (const how of ['none', 'shrink', 'scrollTo', 'lockMidSmooth']) {
        const snaps = []
        const diag = []
        const group = createLayoutGroup({ transition: ani.curve({ duration: 0.5, ease: 'linear' }), onSnap: (_, why) => snaps.push(why), onDiagnostic: (d) => diag.push(d.code ?? d.reason) })
        const page = make('height:5000px;position:relative')
        const card = make('position:absolute;left:10px;top:20px;width:80px;height:80px', page)
        group.add(card, { layoutId: 'x' })
        await raf()
        if (how !== 'none') {
            window.scrollTo(0, how === 'shrink' ? 3000 : 400)
            card.style.top = how === 'shrink' ? '1300px' : '450px'
            await sleep(300)
            if (how === 'shrink') page.style.height = '1500px'
            if (how === 'lockMidSmooth') {
                window.scrollTo({ top: 420, behavior: 'smooth' })
                await sleep(50)
                document.documentElement.style.overflow = 'hidden'
            }
            await sleep(700)
        }
        const before = rect(card)
        const sheet = document.createElement('div')
        sheet.style.cssText = 'position:fixed;left:300px;top:100px;width:200px;height:200px'
        let remove
        const p = group.update(() => {
            document.body.append(sheet)
            remove = group.add(sheet, { layoutId: 'x' })
        })
        await raf()
        out[how] = { before, first: rect(sheet), snaps, diag, scrollY: r1(scrollY) }
        await Promise.race([p, sleep(900)])
        remove()
        group.dispose()
        sheet.remove()
        page.remove()
        document.documentElement.style.overflow = ''
        window.scrollTo(0, 0)
        await sleep(200)
    }
    say(out)
}
caseTimeouts.P_L2_HANDOFF = 40000
// L3: a shared element handed over from one that is not displayed
export async function P_L3() {
    const out = {}
    for (const how of ['shown', 'hiddenBefore', 'hiddenParent', 'hiddenStays']) {
        const snaps = []
        const diag = []
        const group = createLayoutGroup({ transition: ani.curve({ duration: 0.5, ease: 'linear' }), onSnap: (_, why) => snaps.push(why), onDiagnostic: (d) => diag.push(d.code ?? d.reason) })
        const wrap = make(how === 'hiddenParent' ? 'display:none' : '')
        const a = make(`position:absolute;left:500px;top:300px;width:80px;height:80px;${how === 'hiddenBefore' || how === 'hiddenStays' ? 'display:none' : ''}`, wrap)
        const removeA = group.add(a, { layoutId: 'x' })
        await raf()
        await raf()
        const b = document.createElement('div')
        b.style.cssText = 'position:absolute;left:300px;top:100px;width:200px;height:200px'
        const kid = make('position:absolute;left:10px;top:10px;width:50px;height:50px', b)
        const p = group.update(() => {
            if (how !== 'hiddenStays') {
                removeA()
                a.remove()
            }
            document.body.append(b)
            group.add(b, { layoutId: 'x' })
            group.add(kid)
        })
        const rows = []
        for (let i = 0; i < 4; i++) {
            await raf()
            rows.push([rect(b), rect(kid), b.style.translate, b.style.scale, kid.style.scale])
        }
        out[how] = { rows, snaps, diag }
        await Promise.race([p, sleep(900)])
        group.dispose()
        b.remove()
        wrap.remove()
    }
    say(out)
}
caseTimeouts.P_L3 = 20000
// VT: what the retimed effects draw
export async function P_VT() {
    if (!document.startViewTransition) return 'no view transitions'
    const out = {}
    const el = make('position:absolute;left:0;top:0;width:100px;height:100px;background:red;view-transition-name:hero')
    const transition = ani.curve({ duration: 0.5, ease: 'linear' })
    const look = () =>
        document.getAnimations().filter((a) => a.effect?.pseudoElement?.startsWith('::view-transition')).map((a) => {
            a.pause()
            const d = a.effect.getComputedTiming().duration
            a.currentTime = d / 4
            const s = getComputedStyle(document.documentElement, a.effect.pseudoElement)
            return [a.effect.pseudoElement, a.effect.getTiming().easing.slice(0, 40), d, a.effect.getKeyframes().map((k) => k.easing), r1(Number(s.opacity)), s.transform, s.width]
        })
    const t = document.startViewTransition(() => {
        el.style.left = '400px'
    })
    await t.ready
    out.count = retimeViewTransition({ transition })
    out.retime = look()
    t.skipTransition()
    await t.finished.catch(() => {})
    await sleep(50)
    void viewTransition(() => {
        el.style.left = '0px'
    }, { transition })
    await sleep(120)
    out.viewTransition = look()
    for (const a of document.getAnimations()) a.finish()
    await sleep(100)
    el.remove()
    say(out)
}
// pop: where an exiting element lands
export async function P_POP() {
    const out = {}
    const read = { parent: (n) => n.parentElement, style: (n) => getComputedStyle(n), rect: (n) => n.getBoundingClientRect(), scrollLeft: (n) => n.scrollLeft, scrollTop: (n) => n.scrollTop, view: (n) => n.ownerDocument.defaultView }
    const cases = {
        plain: '',
        relative: 'position:relative',
        containerInline: 'container-type:inline-size',
        containerSize: 'container-type:size',
        contentVisibility: 'content-visibility:auto',
        containLayout: 'contain:layout',
        containStyle: 'contain:style size',
        backdrop: 'backdrop-filter:blur(1px)',
        filter: 'filter:blur(0px)',
        preserve3d: 'transform-style:preserve-3d',
        willFilter: 'will-change:filter',
        willOpacity: 'will-change:opacity',
        willBackdrop: 'will-change:backdrop-filter',
        willPosition: 'will-change:position',
        willContain: 'will-change:contain',
        offsetPath: 'offset-path:path("M0 0 L 1 0")',
        vtn: 'view-transition-name:zz',
        zoom: 'position:relative;zoom:1.5',
        zoomStatic: 'zoom:1.5',
        rtlScroll: 'position:relative;direction:rtl;overflow:scroll',
        scrolled: 'position:relative;overflow:auto',
        rotated: 'position:relative;rotate:20deg',
        scaled: 'scale:1.3 0.8',
        perspective: 'perspective:400px',
    }
    for (const [name, css] of Object.entries(cases)) {
        const outer = make('position:absolute;left:60px;top:70px;width:400px;height:400px')
        const mid = make(`margin:31px 0 0 37px;width:300px;height:300px;border:3px solid;padding:5px;${css}`, outer)
        const el = make('width:90px;height:40px;margin:11px;', mid)
        if (name === 'scrolled') {
            make('height:2000px', mid)
            mid.scrollTop = 33
        }
        const a = rect(el)
        const box = popBox(el, read)
        Object.assign(el.style, { position: 'absolute', left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: '0', boxSizing: 'border-box' })
        const b = rect(el)
        const off = Math.max(...a.map((x, i) => Math.abs(x - b[i])))
        out[name] = off < 0.2 ? 'ok' : { a, b }
        outer.remove()
    }
    say(out)
}
// G1: the click after a drag whose lift is outside the element
export async function P_G1() {
    const out = {}
    for (const [name, lift, capture] of [['inside', [150, 130], 1], ['outside', [350, 330], 1], ['outsideSibling', [350, 130], 1]]) {
        const host = make('position:fixed;left:0;top:0;width:600px;height:600px;background:#eee')
        const sib = make('position:absolute;left:300px;top:100px;width:100px;height:60px;background:#bbb', host)
        const el = make('position:absolute;left:100px;top:100px;width:80px;height:60px;background:#888', host)
        const log = []
        host.addEventListener('click', (e) => log.push(`host click target=${e.target === el ? 'el' : e.target === host ? 'host' : 'sib'}`))
        host.addEventListener('click', (e) => log.push(`captured prevented=${e.defaultPrevented}`), true)
        el.addEventListener('click', () => log.push('el click'))
        sib.addEventListener('click', () => log.push('sib click'))
        const pan = new Pan({ onBegin: () => log.push('begin'), onEnd: () => log.push('end'), onCancel: (_, w) => log.push(`cancel ${w}`) })
        pan.attach(el)
        await window.aniPointerInput('move', 120, 120)
        await window.aniPointerInput('down')
        for (let i = 1; i <= 6; i++) await window.aniPointerInput('move', 120 + ((lift[0] - 120) * i) / 6, 120 + ((lift[1] - 120) * i) / 6)
        await window.aniPointerInput('up')
        await sleep(120)
        // a following true click must still arrive
        log.push('--')
        await window.aniPointerInput('move', 120, 120)
        await window.aniPointerInput('down')
        await window.aniPointerInput('up')
        await sleep(60)
        out[name] = log
        pan.attach(null)
        host.remove()
        void capture
    }
    say(out)
}
// G2: coalesced samples
export async function P_G2() {
    const el = make('position:fixed;left:0;top:0;width:600px;height:600px')
    const rows = []
    el.addEventListener('pointermove', (e) => {
        const c = e.getCoalescedEvents?.() ?? null
        rows.push({ t: r1(e.timeStamp), x: e.clientX, n: c?.length, c: c?.slice(0, 4).map((x) => [r1(x.timeStamp), x.clientX, x.pointerId === e.pointerId]), last: c?.length ? [r1(c.at(-1).timeStamp), c.at(-1).clientX] : null })
        const t = performance.now()
        while (performance.now() - t < 60);
    })
    await window.aniPointerInput('move', 10, 10)
    await window.aniPointerInput('down')
    await Promise.all(Array.from({ length: 24 }, (_, i) => window.aniPointerInput('move', 20 + i * 15, 20 + i * 3)))
    await window.aniPointerInput('up')
    await sleep(100)
    el.remove()
    say(rows.slice(0, 10))
}
