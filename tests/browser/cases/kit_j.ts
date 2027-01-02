// @ts-nocheck temporary audit helpers (rehearsal/judge)
import { ani } from '@freestylejs/ani-core'
export const raf = () => new Promise((r) => requestAnimationFrame(r))
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export const r1 = (x) => Math.round(x * 100) / 100
export const say = (o) => { throw new Error(`OBS ${typeof o === 'string' ? o : JSON.stringify(o)}`) }
export const make = (css, parent = document.body, text = '') => {
    const el = document.createElement('div')
    el.style.cssText = css
    el.textContent = text
    parent.append(el)
    return el
}
export const rect = (el) => {
    const r = el.getBoundingClientRect()
    return [r1(r.left), r1(r.top), r1(r.width), r1(r.height)]
}
export const linear = (d = 0.5) => ani.curve({ duration: d, ease: 'linear' })
export function rng(seed) {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}
const original = console.warn
export function hush() {
    const said = []
    console.warn = (...a) => void said.push(a.map(String).join(' ').slice(0, 160))
    return { said, restore: () => (console.warn = original) }
}
