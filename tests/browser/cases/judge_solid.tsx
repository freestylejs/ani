/** @jsxImportSource @solidjs/web */
// @ts-nocheck temporary audit pages (rehearsal/judge)
import { ani } from '@freestylejs/ani-core'
import { AnimatePresence, LayoutGroup, useLayout, usePresence } from '@freestylejs/ani-solid/layout'
import { render } from '@solidjs/web'
import { createSignal, flush } from 'solid-js'
const line = ani.curve({ duration: 0.1, ease: 'linear' })
export function presencePage(clock, mode, host, first, ends, inGroup, told = true) {
    const [ids, setIds] = createSignal(first)
    function Row(props) {
        const p = usePresence({ enter: ani.to({ opacity: 1, translateY: 0 }, line), exit: ani.to({ opacity: 0, translateY: 20 }, line) }, { clock })
        const look = () => ({ height: '20px', ...globalThis.JLONG, ...p.style })
        if (globalThis.JLOOK) return <div data-id={props.id} ref={inGroup ? [p.ref, useLayout({ layout: 'position' })] : p.ref} style={look()} />
        return <div data-id={props.id} ref={inGroup ? [p.ref, useLayout({ layout: 'position' })] : p.ref} style={{ height: '20px', ...globalThis.JLONG, ...p.style }} />
    }
    const list = () => (
        <div style={{ position: 'relative' }}>
            <AnimatePresence each={ids()} mode={mode} onExitComplete={(k) => ends.push(k)}>
                {(id) => <Row id={id} />}
            </AnimatePresence>
        </div>
    )
    const dispose = render(() => (inGroup ? <LayoutGroup clock={clock} transition={line} on={told ? ids() : undefined}>{list()}</LayoutGroup> : list()), host)
    flush()
    return { show: (next) => flush(() => void setIds(next)), dispose }
}
export function controlPage(host) {
    const [popped, pop] = createSignal(false)
    const dispose = render(() => <div data-plain="" style={{ height: '20px', ...(popped() ? { position: 'absolute', height: '20px', left: '0px' } : {}) }} />, host)
    flush()
    return { pop: (x) => flush(() => void pop(x)), dispose }
}
