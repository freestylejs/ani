import type { ChainScroll, PressChain, RecorderHost } from './recorder'
import { type ChainEntry, MAX_CHAIN, type TraceIdentity } from './trace_format'

/** The attribute of the lab's scene wrapper (`data-ios-scene={bed id}`). */
export const BED_ATTRIBUTE = 'data-ios-scene'

/** The attribute that marks the HUD's own elements (never measured or recorded). */
export const HUD_ATTRIBUTE = 'data-lab-hud'

const isElement = (target: EventTarget | null): target is Element =>
    typeof Element !== 'undefined' && target instanceof Element

/** Whether `target` is inside the HUD. */
export function insideHud(target: EventTarget | null): boolean {
    return isElement(target) && target.closest(`[${HUD_ATTRIBUTE}]`) !== null
}

/** The bed id of the closest scene wrapper, else `null`. */
export function bedOf(target: EventTarget | null): string | null {
    if (!isElement(target)) return null
    return (
        target.closest(`[${BED_ATTRIBUTE}]`)?.getAttribute(BED_ATTRIBUTE) ??
        null
    )
}

/** `tag#id.class` of an element, short enough to read in a trace. */
export function describeNode(element: Element): string {
    const id = element.id ? `#${element.id}` : ''
    const first = element.classList?.[0]
    const cls = first ? `.${first}` : ''
    return `${element.localName}${id}${cls}`.slice(0, 80)
}

function entryOf(node: Element): ChainEntry {
    const scrollLeft = node.scrollLeft
    return {
        node: describeNode(node),
        touchAction: getComputedStyle(node).touchAction || 'auto',
        scrollTop: node.scrollTop,
        scrollRange: Math.max(0, node.scrollHeight - node.clientHeight),
        ...(scrollLeft !== 0 && { scrollLeft }),
    }
}

/**
 * `touch-action` and scroll state along the chain from `target` to the root:
 * the target itself, and every ancestor that sets a `touch-action` other than
 * `auto`, can scroll, or is scrolled. (`touch-action` does not inherit; the
 * effective value of a gesture is the intersection of the chain's values.)
 * The returned chain can read the scroll positions of the same elements again.
 */
export function pressChainOf(target: EventTarget | null): PressChain {
    const nodes: Element[] = []
    const entries: ChainEntry[] = []
    if (isElement(target)) {
        for (
            let node: Element | null = target;
            node && entries.length < MAX_CHAIN;
            node = node.parentElement
        ) {
            const entry = entryOf(node)
            if (
                node === target ||
                entry.touchAction !== 'auto' ||
                entry.scrollRange > 0 ||
                entry.scrollTop !== 0 ||
                entry.scrollLeft !== undefined
            ) {
                nodes.push(node)
                entries.push(entry)
            }
        }
    }
    return {
        entries,
        scroll: (): ChainScroll => {
            const tops = new Array<number>(nodes.length)
            let lefts: number[] | null = null
            for (let i = 0; i < nodes.length; i += 1) {
                const node = nodes[i]!
                tops[i] = node.scrollTop
                const left = node.scrollLeft
                if (left !== 0) {
                    lefts ??= new Array<number>(nodes.length).fill(0)
                    lefts[i] = left
                }
            }
            return { tops, lefts }
        },
    }
}

/** The parts of `window` that {@link readIdentity} reads. */
export interface IdentityWindow {
    readonly navigator: {
        readonly userAgent: string
        readonly maxTouchPoints: number
        readonly language: string
    }
    readonly devicePixelRatio: number
    readonly screen: { readonly width: number; readonly height: number }
    readonly innerWidth: number
    readonly innerHeight: number
    readonly performance: { readonly timeOrigin: number }
    matchMedia(query: string): { readonly matches: boolean }
}

/** What the page and browser report by themselves. */
export function readIdentity(
    win: IdentityWindow,
    revision: string | null
): TraceIdentity {
    return {
        userAgent: win.navigator.userAgent,
        devicePixelRatio: win.devicePixelRatio,
        screen: { width: win.screen.width, height: win.screen.height },
        viewport: { width: win.innerWidth, height: win.innerHeight },
        reducedMotion: win.matchMedia('(prefers-reduced-motion: reduce)')
            .matches,
        pointerCoarse: win.matchMedia('(pointer: coarse)').matches,
        maxTouchPoints: Number.isFinite(win.navigator.maxTouchPoints)
            ? win.navigator.maxTouchPoints
            : 0,
        language: win.navigator.language ?? '',
        timeOrigin: win.performance.timeOrigin,
        revision,
    }
}

/** The parts of `window` the recorder host reads beyond the identity. */
export interface RecorderWindow extends IdentityWindow {
    readonly performance: IdentityWindow['performance'] & {
        now(): number
    }
    readonly visualViewport?: { readonly scale: number } | null
}

/** The recorder's page ports for `document` and `window`. */
export function domRecorderHost(
    doc: Document,
    win: RecorderWindow,
    revision: string | null
): RecorderHost {
    return {
        target: doc,
        ignore: insideHud,
        bedOf,
        press: pressChainOf,
        now: () => win.performance.now(),
        describe: (target) => (isElement(target) ? describeNode(target) : null),
        hasCapture: (target, pointerId) =>
            isElement(target) &&
            typeof target.hasPointerCapture === 'function' &&
            target.hasPointerCapture(pointerId),
        viewportScale: () => win.visualViewport?.scale ?? null,
        identity: () => readIdentity(win, revision),
    }
}
