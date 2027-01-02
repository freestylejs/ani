// @ts-nocheck temporary audit probes (rehearsal/judge), second audit: numbers CSS takes, colors
import { ani, createClock } from '@freestylejs/ani-core'
import { reachOf } from '../../../packages/core/src/style/reach'
import { hush, linear, make, r1, raf, rng, say, sleep } from './kit_j'
export const pageOptions = {}
export const knownFailures = {}
export const caseTimeouts = { Q_REACH: 60000, Q_COLOR: 30000, Q_FUZZ_A: 90000, Q_FUZZ_B: 90000 }

const camel = (n) => n.replace(/^-(webkit|moz)/, (_, a) => a[0].toUpperCase() + a.slice(1)).replace(/-(.)/g, (_, c) => c.toUpperCase())
const FORMS = ['#', '#px', '#%', '#deg', '#s', '#fr', '#px solid red', '#px 4px', '4px #px', '#fr 1fr', '1fr #fr', 'minmax(0px, #fr)', 'repeat(2, #fr)', 'repeat(2, #px)', '#px 1fr', 'fit-content(#px)', 'solid #px red', 'red #px 1px', 'red 1px #px', 'red 1px 2px #px', 'red 1px 2px 3px #px', '#px 1px red', '1px #px red', '1px 2px #px red', 'inset 1px 2px #px red', 'inset red 1px 2px #px', 'bold #px serif', '1 1 #px', '# 1 0px', '1 # 0px', 'all #s', 'all 1s #s', 'auto #px', 'repeating-radial-gradient(circle #px at 4px 4px, red, blue)', 'radial-gradient(#px 4px at 4px 4px, red, blue)', 'radial-gradient(4px #px at 4px 4px, red, blue)', 'radial-gradient(circle #px at 4px 4px, red, blue)', 'radial-gradient(red #px, blue)', 'repeating-linear-gradient(red, blue #px)', 'conic-gradient(from #deg, red, blue)', 'center / #px 4px url(x.png)', 'center / 4px #px url(x.png)', 'blur(#px)', 'brightness(#)', 'contrast(#%)', 'saturate(#)', 'grayscale(#)', 'sepia(#)', 'invert(#%)', 'opacity(#)', 'hue-rotate(#deg)', 'drop-shadow(1px 2px #px red)', 'drop-shadow(red 1px 2px #px)', 'drop-shadow(red 1px #px 2px)', 'circle(#px)', 'circle(#px at 50% 50%)', 'circle(#%)', 'ellipse(#px 4px)', 'ellipse(4px #px at 1px 1px)', 'inset(#px)', 'inset(1px round #px)', 'inset(1px round 1px / #px)', 'xywh(1px 1px #px 4px)', 'xywh(1px #px 4px 4px)', 'rect(1px 2px #px 4px round 3px)', 'rect(1px 2px 4px 4px round #px)', 'polygon(#px 0px, 1px 2px, 3px 4px)', 'perspective(#px)', 'translateX(#px)', 'scale(#)', 'rotate(#deg)', 'cubic-bezier(#, 0, 1, 1)', 'span #', '# / 2', '2 / #', '#px / 4px', '4px / #px', 'from-font', '"wght" #', '"liga" #', '#px under', 'auto 4px #px', '#dppx']
/** Every property of the browser, with a number in each place it takes one: what it refuses, and what the library says. */
export function Q_REACH() {
    const el = make('')
    const names = new Set()
    for (const n of getComputedStyle(el)) names.add(n)
    for (const n of ['background', 'border', 'border-radius', 'border-width', 'font', 'flex', 'grid', 'grid-template', 'grid-area', 'grid-column', 'grid-row', 'mask', 'outline', 'padding', 'margin', 'inset', 'gap', 'columns', 'column-rule', 'transition', 'animation', 'offset', 'overflow-clip-margin', 'border-image', 'border-spacing', 'text-decoration', 'scroll-margin', 'scroll-padding', 'place-items', 'list-style', 'shape-outside', 'shape-margin', 'mask-size', 'text-emphasis', '-webkit-text-stroke', '-webkit-text-stroke-width', '-webkit-line-clamp', '-webkit-box-reflect', 'initial-letter', 'hyphenate-limit-chars', 'contain-intrinsic-size', 'text-box', 'border-block-width', 'border-inline-width', 'padding-inline', 'padding-block', 'line-clamp', 'font-size-adjust', 'image-resolution', 'zoom', 'r', 'rx', 'ry', 'cx', 'd', 'stop-opacity', 'flood-opacity', 'backdrop-filter', '-webkit-backdrop-filter', 'border-start-start-radius', 'text-size-adjust', '-webkit-text-size-adjust', '-moz-osx-font-smoothing', 'corner-shape', 'interest-delay', 'reading-order', 'scale', 'rotate', 'translate']) names.add(n)
    const { style } = el
    const takes = (name, text) => {
        style.cssText = ''
        style.setProperty(name, text)
        return style.getPropertyValue(name)
    }
    const missing = {}
    const over = {}
    const top = {}
    let asked = 0
    for (const name of names) {
        for (const form of FORMS) {
            const at = form.indexOf('#')
            if (at < 0) continue
            const before = form.slice(0, at)
            const after = form.slice(at + 1)
            const s = (x) => before + x + after
            if (takes(name, s(3)) === '' && takes(name, s(0.5)) === '') continue
            asked++
            const { least, most } = reachOf(camel(name), before, after)
            const neg = takes(name, s(-3))
            if (neg === '' && least === -Infinity && takes(name, s(0)) !== '') (missing[form] ??= []).push(name)
            if (neg === '' && least > -Infinity && takes(name, s(least)) === '') (missing[`LEAST ${least} ${form}`] ??= []).push(name)
            if (neg !== '' && least > -Infinity && most === Infinity && /-3/.test(neg)) (over[form] ??= []).push(name)
            if (takes(name, s(1.5)) === '' && !/[\d.]/.test('') && most === Infinity && takes(name, s(0.5)) !== '') (top[form] ??= []).push(name)
        }
    }
    el.remove()
    say({ asked, missing, over, top })
}
const colorAt = (css, prop) => {
    const el = make('')
    el.style[prop] = css
    const v = getComputedStyle(el)[prop]
    el.remove()
    return v
}
const canvas = document.createElement('canvas')
canvas.width = canvas.height = 1
const g = canvas.getContext('2d', { willReadFrequently: true })
/** As it is seen on white. */
const seen = (css) => {
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = '#fff'
    g.fillRect(0, 0, 1, 1)
    g.fillStyle = '#fff'
    g.fillStyle = css
    g.fillRect(0, 0, 1, 1)
    return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3)
}
/** One color, as every style that takes one; default engine and the browser's, half way. */
export async function Q_COLOR() {
    const out = {}
    for (const prop of ['backgroundColor', 'borderTopColor', 'borderColor', 'outlineColor', 'color', 'columnRuleColor', 'textDecorationColor', 'caretColor', 'accentColor', 'fill', 'stroke']) {
        const row = []
        for (const engine of [undefined, ani.browser]) {
            const el = make('border:5px solid;outline:5px solid;width:50px;height:50px')
            const v = ani.value({ [prop]: ani.color('#ffffff') }, { ...(engine && { engine }), reducedMotion: 'ignore' })
            v.bind(el)
            const done = v.to({ [prop]: '#0000ff' }, linear(0.3))
            await sleep(150)
            const read = prop === 'borderColor' ? 'borderTopColor' : prop
            const mid = getComputedStyle(el)[read]
            const t = JSON.stringify(v.value)
            await done
            await raf()
            row.push({ mid: seen(mid), value: seen(JSON.parse(t)[prop]), end: getComputedStyle(el)[read], endSeen: seen(getComputedStyle(el)[read]) })
            v.dispose()
            el.remove()
        }
        out[prop] = row
    }
    say(out)
}
/** Shadows and borders with a color in a slot. */
export async function Q_SLOT() {
    const out = {}
    const go = async (name, from, to, style, read) => {
        for (const engine of [undefined, ani.browser]) {
            const el = make('width:50px;height:50px;position:absolute;left:100px;top:100px;')
            const v = ani.value(from, { ...(engine && { engine }), reducedMotion: 'ignore' })
            v.bind(el, style)
            await v.to(to, linear(0.15))
            await raf()
            out[`${name} ${engine ? 'browser' : 'default'}`] = [getComputedStyle(el)[read], JSON.stringify(v.value)]
            v.dispose()
            el.remove()
        }
    }
    await go('shadow: color, x, y, blur', { c: ani.color('#000'), y: 0, b: 4 }, { c: '#00f', y: -10, b: 8 }, ani.style({ boxShadow: ani.css`${'c'} 0px ${'y'}px ${'b'}px` }), 'boxShadow')
    await go('shadow: x, y, color', { c: ani.color('#000'), y: 0 }, { c: '#00f', y: -10 }, ani.style({ boxShadow: ani.css`0px ${'y'}px ${'c'}` }), 'boxShadow')
    await go('text-shadow: x, y, color', { c: ani.color('#000') }, { c: '#00f' }, ani.style({ textShadow: ani.css`1px 1px ${'c'}` }), 'textShadow')
    await go('border: w solid color', { c: ani.color('#000'), w: 0 }, { c: '#00f', w: 4 }, ani.style({ border: ani.css`${'w'}px solid ${'c'}` }), 'borderTopColor')
    await go('drop-shadow: color first', { c: ani.color('#000'), y: 0 }, { c: '#00f', y: -10 }, ani.style({ filter: ani.css`drop-shadow(${'c'} 0px ${'y'}px 4px)` }), 'filter')
    await go('grid rows 1fr to 0fr', { h: 1 }, { h: 0 }, ani.style({ gridTemplateRows: ani.css`${'h'}fr` }), 'gridTemplateRows')
    say(out)
}
/** What an accordion does: a grid row of `1fr` closes on a spring that goes past 0. */
export async function Q_GRID() {
    const out = {}
    for (const [name, style, from] of [
        ['rows fr', ani.style({ gridTemplateRows: ani.css`${'h'}fr` }), 1],
        ['rows px', ani.style({ gridTemplateRows: ani.css`${'h'}px` }), 200],
        ['columns', ani.style({ gridTemplateColumns: ani.css`${'h'}px 1fr` }), 200],
    ]) {
        for (const engine of [undefined, ani.browser]) {
            const el = make('display:grid;width:400px;grid-template-rows:1fr;grid-template-columns:1fr')
            const kid = make('overflow:hidden;min-height:0', el)
            make('height:200px', kid)
            const v = ani.value({ h: from }, { ...(engine && { engine }), reducedMotion: 'ignore' })
            v.bind(el, style)
            await raf()
            const was = el.getBoundingClientRect().height
            const run = v.to({ h: 0 }, ani.spring({ duration: 0.5, bounce: 0.5 }))
            const rows = []
            const t0 = performance.now()
            while (performance.now() - t0 < 1200) {
                await raf()
                rows.push([Math.round(performance.now() - t0), r1(v.value.h), el.style.gridTemplateRows || el.style.gridTemplateColumns, r1(kid.getBoundingClientRect()[name === 'columns' ? 'width' : 'height'])])
            }
            const neg = rows.filter((r) => r[1] < 0)
            out[`${name} ${engine ? 'browser' : 'default'}`] = { was, below: neg.length, drawnWhileBelow: [...new Set(neg.map((r) => r[3]))].slice(0, 6), written: [...new Set(neg.map((r) => r[2]))].slice(0, 3) }
            void run
            v.dispose()
            el.remove()
        }
    }
    say(out)
}
/** Red to transparent, as a CSS transition has it and as the library has it. */
export async function Q_TRANSPARENT() {
    const out = {}
    for (const [a, b] of [['red', 'transparent'], ['transparent', 'white'], ['transparent', 'rgb(0, 128, 255)'], ['rgba(255, 255, 255, 0)', 'white']]) {
        const css = make('width:10px;height:10px')
        css.style.backgroundColor = a
        const anim = css.animate([{ backgroundColor: a }, { backgroundColor: b }], 1000)
        anim.pause()
        const row = { css: [], ani: [] }
        const el = make('width:10px;height:10px')
        const clock = createClock({ frames: 'manual' })
        const v = ani.value({ backgroundColor: ani.color(a) }, { clock, reducedMotion: 'ignore' })
        v.bind(el)
        clock.frame(0)
        v.to({ backgroundColor: b }, linear(1))
        for (const t of [250, 500, 750]) {
            anim.currentTime = t
            clock.frame(t)
            row.css.push(seen(getComputedStyle(css).backgroundColor))
            row.ani.push(seen(getComputedStyle(el).backgroundColor))
        }
        out[`${a} -> ${b}`] = row
        v.dispose()
        el.remove()
        css.remove()
    }
    say(out)
}
/** An ease CSS knows and the library does not. */
export async function Q_EASE() {
    const out = {}
    for (const ease of ['ease-in-out', 'inOut', 'nope']) {
        for (const engine of [undefined, ani.browser, ani.frames]) {
            const el = make('width:10px;height:10px')
            let row
            try {
                const v = ani.value({ translateX: 0 }, { ...(engine && { engine }), reducedMotion: 'ignore' })
                v.bind(el)
                v.to({ translateX: 100 }, ani.curve({ duration: 0.4, ease }))
                await sleep(100)
                const m = new DOMMatrixReadOnly(getComputedStyle(el).transform)
                row = [r1(v.value.translateX), r1(m.e)]
                v.dispose()
            } catch (e) {
                row = `throws ${e.message.slice(0, 120)}`
            }
            out[`${ease} ${engine === undefined ? 'default' : engine === ani.browser ? 'browser' : 'frames'}`] = row
            el.remove()
        }
    }
    say(out)
}
