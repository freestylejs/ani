/**
 * The jsdom platform of the sequence tier: the rect model is the layout, and
 * the development checks read it through a counting `DevIO` (I7b), injected
 * with `vi.mock('../../dev')` in each entry file as `dev_prod.test.ts` does.
 * jsdom geometry is a pre-signal only; the browser tier certifies geometry.
 */
import { vi } from 'vitest'
import type { DevIO } from '../../dev'
import type { DevStyle } from '../../dev/io'
import { createRectModel, type RectModel } from '../rect_model'
import type { Platform } from './exec'
import type { Box } from './types'

interface Probe {
    model: RectModel | null
    /** Dev-check measurements outside a flush's read phase. */
    evaluations: number
    inFlushRead: boolean
}

export const probe: Probe = { model: null, evaluations: 0, inFlushRead: false }

/**
 * §4.3 order watch (I4): the scene's style attributes when a flush began. A
 * layout read (rect, offset, computed style) after any of them changed is a
 * read after the flush's first write.
 */
let order: { styles: Map<HTMLElement, string | null>; late: boolean } | null =
    null

function readNow(): void {
    if (order === null || order.late) return
    for (const [element, text] of order.styles)
        if (element.getAttribute('style') !== text) {
            order.late = true
            return
        }
}

const watched = new WeakMap<HTMLElement, () => DOMRect>()

const NONE: DevStyle = {
    transform: 'none',
    scale: 'none',
    rotate: 'none',
    position: 'static',
}

/** The counting reader the mocked `createLayoutDevChecks` receives. */
export function countingIO(): DevIO {
    const box = (element: HTMLElement): Box => {
        try {
            return probe.model?.layout(element) ?? { x: 0, y: 0, w: 0, h: 0 }
        } catch {
            return { x: 0, y: 0, w: 0, h: 0 }
        }
    }
    const count = () => {
        if (!probe.inFlushRead) probe.evaluations += 1
    }
    return {
        Observer: MutationObserver,
        position(element) {
            count()
            const b = box(element) ?? { x: 0, y: 0 }
            return [b.x ?? 0, b.y ?? 0]
        },
        size(element) {
            count()
            const b = box(element) ?? { w: 0, h: 0 }
            return [b.w ?? 0, b.h ?? 0]
        },
        style(element) {
            const style = (element as HTMLElement).style
            if (!style) return NONE
            return {
                transform: style.transform || 'none',
                scale: style.scale || 'none',
                rotate: style.rotate || 'none',
                position: style.position || 'static',
            }
        },
    }
}

/**
 * The rect model's computed-style stand-in, with jsdom's own cascade computed
 * only for a property the model does not answer (the same answers, without a
 * full jsdom style resolution on every engine read).
 */
function lazyComputedStyle(
    model: RectModel,
    real: (element: Element) => CSSStyleDeclaration
): void {
    const origin = (html: HTMLElement, layout: Box | undefined): string => {
        const value = html.style.transformOrigin
        if (!value) return '0px 0px'
        const [x, y] = value.split(' ')
        const resolve = (v: string | undefined, size: number) =>
            v?.endsWith('%')
                ? (Number.parseFloat(v) / 100) * size
                : Number.parseFloat(v ?? '0') || 0
        return `${resolve(x, layout?.w ?? 0)}px ${resolve(y, layout?.h ?? 0)}px`
    }
    const spy = vi.mocked(window.getComputedStyle)
    spy.mockImplementation((elt: Element) => {
        readNow()
        model.reads.styles += 1
        model.log.push('style')
        const html = elt as HTMLElement
        let layout: Box | undefined
        try {
            layout = model.layout(html)
        } catch {
            layout = undefined
        }
        let full: CSSStyleDeclaration | null = null
        const fallback = () => {
            full ??= real(elt)
            return full
        }
        return new Proxy({} as CSSStyleDeclaration, {
            get(_target, prop) {
                switch (prop) {
                    case 'translate':
                        return html.style.translate || 'none'
                    case 'scale':
                        return html.style.scale || 'none'
                    case 'rotate':
                        return html.style.rotate || 'none'
                    case 'transform':
                        return html.style.transform || 'none'
                    case 'transformOrigin':
                        return origin(html, layout)
                    case 'width':
                        if (layout) return `${layout.w}px`
                        break
                    case 'height':
                        if (layout) return `${layout.h}px`
                        break
                    case 'boxSizing':
                        return 'border-box'
                    case 'display':
                        return 'block'
                    case 'transitionDuration':
                        return html.style.transitionDuration || '0s'
                    case 'transitionDelay':
                        return html.style.transitionDelay || '0s'
                    case 'transitionProperty':
                        return html.style.transitionProperty || 'none'
                    case 'position':
                        return html.style.position || 'static'
                    case 'opacity':
                        return html.style.opacity || '1'
                    case 'getPropertyValue':
                        return (name: string) =>
                            html.style.getPropertyValue(name) ||
                            (name.endsWith('-radius')
                                ? '0px'
                                : fallback().getPropertyValue(name))
                }
                const value = Reflect.get(fallback(), prop)
                return typeof value === 'function'
                    ? value.bind(fallback())
                    : value
            },
        })
    })
}

export function createJsdomPlatform(): Platform & { dispose(): void } {
    const realComputed = window.getComputedStyle.bind(window)
    const model = createRectModel()
    probe.model = model
    if (!process.env.ANI_SEQUENCE_EXACT_STYLES)
        lazyComputedStyle(model, realComputed)
    probe.evaluations = 0
    const messages: string[] = []
    const record = (...args: unknown[]) => {
        messages.push(args.map(String).join(' '))
    }
    vi.spyOn(console, 'warn').mockImplementation(record)
    vi.spyOn(console, 'error').mockImplementation(record)
    window.requestAnimationFrame = () => 0
    window.cancelAnimationFrame = () => undefined
    document.body.style.margin = '0'
    const host = document.createElement('div')
    document.body.append(host)
    return {
        kind: 'jsdom',
        host,
        place(element, box) {
            model.place(element, box)
            if (element.getBoundingClientRect !== watched.get(element)) {
                const inner = element.getBoundingClientRect.bind(element)
                const wrapper = () => {
                    readNow()
                    return inner()
                }
                watched.set(element, wrapper)
                element.getBoundingClientRect = wrapper
            }
            Object.defineProperty(element, 'offsetLeft', {
                configurable: true,
                get: () => {
                    readNow()
                    return model.layout(element).x
                },
            })
            Object.defineProperty(element, 'offsetTop', {
                configurable: true,
                get: () => {
                    readNow()
                    return model.layout(element).y
                },
            })
        },
        flushOrder: {
            begin(elements) {
                order = {
                    styles: new Map(
                        elements.map((e) => [e, e.getAttribute('style')])
                    ),
                    late: false,
                }
            },
            end() {
                const late = order?.late ?? false
                order = null
                return late
            },
        },
        painted: (element) => model.rect(element),
        alpha(element, root) {
            let a = 1
            for (
                let node: HTMLElement | null = element;
                node && node !== root;
                node = node.parentElement
            ) {
                const o = node.style.opacity
                if (o !== '') a *= Number(o)
            }
            return a
        },
        messages: () => messages.splice(0),
        async settle() {
            for (let i = 0; i < 12; i++) await Promise.resolve()
        },
        get dev() {
            return probe
        },
        dispose() {
            host.remove()
            probe.model = null
            vi.restoreAllMocks()
        },
    }
}

/** The `vi.mock('../../dev')` factory: the real checks over the counting reader. */
export async function mockDev(
    original: <T>() => Promise<T>
): Promise<typeof import('../../dev')> {
    const actual = await original<typeof import('../../dev')>()
    return {
        ...actual,
        createLayoutDevChecks: (view) => {
            const checks = actual.createLayoutDevChecks(view, countingIO())
            return {
                ...checks,
                flushRead(list) {
                    probe.inFlushRead = true
                    try {
                        checks.flushRead(list)
                    } finally {
                        probe.inFlushRead = false
                    }
                },
            }
        },
    }
}
