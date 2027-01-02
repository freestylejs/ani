// @ts-nocheck temporary audit probes (rehearsal/judge), second audit: view transitions
import { ani } from '@freestylejs/ani-core'
import { createLayoutGroup, retimeViewTransition, shareElement, viewTransition } from '@freestylejs/ani-layout'
import { hush, linear, make, r1, raf, rect, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { T_VT: 30000 }
export async function T_VT() {
    const out = { agent: navigator.userAgent.replace(/.*?(Firefox|Chrome|Version)/, '$1'), has: typeof document.startViewTransition }
    const mine = document.createElement('style')
    mine.textContent = `@keyframes jfrom { 0% { translate: 0 0 } 50% { translate: 100px 0; animation-timing-function: steps(1) } 100% { translate: 200px 0 } }
      .own::view-transition-group(hero) { animation-name: jfrom }`
    document.head.append(mine)
    for (const [name, transition, own] of [['linear', linear(0.5)], ['spring', ani.spring({ duration: 0.4, bounce: 0.3 })], ['curve', ani.curve({ duration: 0.5, ease: 'inOut' })], ['own keyframes', linear(0.5), true]]) {
        const h = hush()
        document.documentElement.className = own ? 'own' : ''
        const el = make('position:absolute;left:0;top:0;width:100px;height:100px;background:red;view-transition-name:hero')
        const row = {}
        const ran = viewTransition(() => void (el.style.cssText += ';left:400px;width:200px'), { transition })
        void ran
        await sleep(0)
        for (let i = 0; i < 60 && !document.getAnimations().some((a) => a.effect?.pseudoElement?.includes('group(hero)')); i++) await raf()
        await raf()
        const all = document.getAnimations().filter((a) => a.effect?.pseudoElement?.startsWith('::view-transition'))
        row.names = [...new Set(all.map((a) => `${a.effect.pseudoElement} ${a.animationName}`))]
        for (const a of all) a.pause()
        const g = (p, k) => getComputedStyle(document.documentElement, p)[k]
        row.at = {}
        for (const q of [0, 0.25, 0.5, 0.75, 0.999]) {
            for (const a of all) a.currentTime = a.effect.getComputedTiming().duration * q
            const t = g('::view-transition-group(hero)', 'transform')
            row.at[q] = [t === 'none' ? 0 : r1(new DOMMatrix(t).e), g('::view-transition-group(hero)', 'width'), g('::view-transition-group(hero)', 'translate'), r1(+g('::view-transition-old(hero)', 'opacity')), r1(+g('::view-transition-new(hero)', 'opacity'))]
        }
        row.timing = all.map((a) => [a.effect.getComputedTiming().duration, a.effect.getTiming().easing.slice(0, 30), a.effect.getKeyframes().map((k) => k.easing).join()]).slice(0, 3)
        // the element goes on moving while it is shown
        el.style.left = '500px'
        await raf()
        await raf()
        for (const a of all) a.currentTime = a.effect.getComputedTiming().duration * 0.999
        row.moved = g('::view-transition-group(hero)', 'transform')
        for (const a of document.getAnimations()) a.finish()
        await sleep(100)
        row.left = document.getAnimations().length
        row.warned = h.said
        h.restore()
        el.remove()
        out[name] = row
    }
    mine.remove()
    say(out)
}
