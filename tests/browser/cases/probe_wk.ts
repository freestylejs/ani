import { ani } from '@freestylejs/ani-core'
import { createLayoutGroup } from '@freestylejs/ani-layout'
export const caseTimeouts: Record<string, number> = { W1: 60_000 }
const raf = () => new Promise<number>((r) => requestAnimationFrame(r))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const r2 = (x: number) => Math.round(x * 100) / 100
export async function W1(): Promise<string> {
    const out: string[] = []
    for (let k = 0; k < 12; k++) {
        const group = createLayoutGroup({ engine: 'waapi', transition: ani.curve({ duration: 0.6, ease: 'linear' }), reducedMotion: 'ignore' } as any)
        const el = document.createElement('div')
        el.style.cssText = 'position:absolute;left:0;top:0;width:50px;height:50px;background:red'
        document.body.append(el)
        group.add(el, { layout: 'position' })
        await raf()
        void group.update(() => { el.style.left = '600px' })
        await sleep(60 + k * 31)
        if (k % 2) await raf()
        const X = () => r2(el.getBoundingClientRect().left)
        const C = () => getComputedStyle(el).translate
        const A = () => el.getAnimations()[0]
        const say = (what: string) => {
            const a = A()
            const ct = a?.currentTime as number
            const kf = a ? (a.effect as KeyframeEffect).getKeyframes() : []
            const from = kf[0] ? Number.parseFloat(String((kf[0] as any).translate)) : 0
            const left = Number.parseFloat(el.style.left)
            const due = a ? left + from * (1 - ct / 600) : left
            return `${what}: rect ${X()} computed ${C()} due ${r2(due)} t ${r2(ct ?? -1)} ${a?.playState} tl ${r2(document.timeline.currentTime as number)} now ${r2(performance.now())}`
        }
        const lines = [say('before'), say('again')]
        void group.update(() => { el.style.left = '300px' })
        lines.push(say('after'))
        await raf(); lines.push(say('f1'))
        await raf(); lines.push(say('f2'))
        await raf(); lines.push(say('f3'))
        out.push(`#${k}\n  ${lines.join('\n  ')}`)
        group.dispose()
        el.remove()
    }
    return out.join('\n')
}
/** Which touch makes the rect of a native animation current. */
export async function W2(): Promise<string> {
    const out: string[] = []
    const ways: Record<string, (el: HTMLElement, a: Animation) => void> = {
        nothing: () => {},
        seek: (_, a) => { a.currentTime = a.currentTime },
        start: (_, a) => { a.startTime = a.startTime },
        pause: (_, a) => { a.pause(); a.play() },
        timing: (_, a) => { a.effect!.updateTiming({ duration: 600 }) },
        frames: (_, a) => { const e = a.effect as KeyframeEffect; e.setKeyframes(e.getKeyframes() as any) },
        style: (el) => { el.style.translate = '0px'; el.style.translate = '' },
        rate: (_, a) => { a.playbackRate = 1 },
        composite: (_, a) => { (a.effect as KeyframeEffect).composite = 'replace' },
    }
    for (const prop of ['translate', 'transform', 'opacity'])
        for (const [name, touch] of Object.entries(ways)) {
            const el = document.createElement('div')
            el.style.cssText = 'position:absolute;left:0;top:0;width:50px;height:50px;background:red'
            document.body.append(el)
            await raf()
            const kf = prop === 'translate' ? { translate: ['0px', '600px'] } : prop === 'transform' ? { transform: ['translateX(0px)', 'translateX(600px)'] } : { opacity: [0, 1], translate: ['0px', '600px'] }
            const a = el.animate(kf as any, { duration: 600, easing: 'linear' })
            await sleep(200)
            const X = () => r2(el.getBoundingClientRect().left)
            const t = () => r2((a.currentTime as number) ?? -1)
            const was = X()
            touch(el, a)
            const now = X()
            const at = t()
            await raf(); await raf()
            const then = [X(), t()]
            touch(el, a)
            out.push(`${prop} ${name}: ${was} -> ${now} due ${at} ${a.playState}; 2 frames on ${then} -> ${X()} due ${t()}`)
            a.cancel()
            el.remove()
        }
    return out.join('\n')
}
