import type { RecorderHost } from './recorder'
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

/**
 * `touch-action` and scroll state along the chain from `target` to the root:
 * the target itself, and every ancestor that sets a `touch-action` other than
 * `auto`, can scroll, or is scrolled. (`touch-action` does not inherit; the
 * effective value of a gesture is the intersection of the chain's values.)
 */
export function chainOf(target: EventTarget | null): ChainEntry[] {
    const out: ChainEntry[] = []
    if (!isElement(target)) return out
    for (
        let node: Element | null = target;
        node && out.length < MAX_CHAIN;
        node = node.parentElement
    ) {
        const touchAction = getComputedStyle(node).touchAction || 'auto'
        const scrollRange = Math.max(0, node.scrollHeight - node.clientHeight)
        const scrollTop = node.scrollTop
        if (
            node === target ||
            touchAction !== 'auto' ||
            scrollRange > 0 ||
            scrollTop !== 0
        )
            out.push({
                node: describeNode(node),
                touchAction,
                scrollTop,
                scrollRange,
            })
    }
    return out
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

/** The recorder's page ports for `document` and `window`. */
export function domRecorderHost(
    doc: Document,
    win: IdentityWindow,
    revision: string | null
): RecorderHost {
    return {
        target: doc,
        ignore: insideHud,
        bedOf,
        chainOf,
        identity: () => readIdentity(win, revision),
    }
}
