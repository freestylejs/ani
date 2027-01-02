import { popStyle } from '../../../packages/binding/src/presence_binding'
const raf = () => new Promise((r) => requestAnimationFrame(r))
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
export const caseTimeouts: Record<string, number> = { P: 30000 }
export async function P() {
    const out: string[] = []
    const all: Record<string, string> = {
        moves: '.pw.moved > :last-child { transition: translate 4s linear; translate: 400px; }',
        loop: '.pw > :nth-last-child(2) { animation: pw 4s linear infinite; } .pw.held > * { animation-play-state: paused; }',
        over: '.pw > :nth-last-child(3) { animation: pw 200ms linear both; }',
        before: `.pw > :nth-last-child(4)::before { content: ''; animation: pw 4s linear; }`,
        before2: `.pw > :nth-last-child(4)::before { content: ''; } .pw > :nth-last-child(4)::before { animation: pw 4s linear; }`,
    }
    for (const which of ['moves', 'loop', 'moves,loop', 'loop,over', 'moves,over', 'loop,before', 'moves,before', 'moves,loop,over,before']) for (const how of ['raw', 'pop']) {
        const s = document.createElement('style')
        s.textContent = `@keyframes pw { from { translate: 0px; } to { translate: 400px; } } .pw > * { height: 20px }` + which.split(',').map((w) => all[w]).join('\n')
        document.head.append(s)
        const list = document.createElement('div'); list.className = 'pw'; document.body.append(list)
        for (let i = 0; i < 5; i++) list.append(Object.assign(document.createElement('div'), { id: `r${i}` }))
        await raf(); await raf(); list.classList.add('moved'); await sleep(400); list.classList.add('held'); await raf(); await raf()
        const lines: string[] = []
        const say = (w: string) => lines.push(`${w}: ${(list.getAnimations({ subtree: true }) as any[]).map((a) => `${a.effect.target.id}${a.effect.pseudoElement ?? ''} ${a.animationName ?? a.transitionProperty} ${Math.round(a.currentTime)} ${a.playState}${a.pending ? ' pending' : ''}`).join(' | ')}`)
        say('was')
        const first = list.firstElementChild as HTMLElement
        if (how === 'raw') {
            const probe = document.createElement('i'); list.append(probe); probe.getBoundingClientRect(); say('with'); probe.remove(); say('gone')
        } else popStyle(first, {} as any)
        say('now'); await raf(); say('f1'); await sleep(100); say('later')
        out.push(`${which} ${how}\n   ${lines.join('\n   ')}`); list.remove(); s.remove()
    }
    throw new Error(`OBS ${out.join('\n')}`)
}
