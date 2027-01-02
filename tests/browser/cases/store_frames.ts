// What the App Store bed draws, read back from the browser (P7 N3): the open
// article is one surface laid out at its open size, drawn through a transform
// (translate + uniform scale, origin top-left) and an `inset()` clip; its hero
// photo is an `object-fit: cover` element. These read the drawn card and the
// drawn bitmap from computed styles and boxes, independent of the engine.

export interface Box {
    readonly x: number
    readonly y: number
    readonly w: number
    readonly h: number
}

function scaleOf(element: Element): { k: number; uniform: boolean } {
    const t = getComputedStyle(element).transform
    if (!t || t === 'none') return { k: 1, uniform: true }
    const m = /matrix\(([^)]+)\)/.exec(t)
    if (!m) throw new Error(`unexpected transform ${t}`)
    const [a, b, c, d] = m[1]!.split(',').map(Number) as [
        number,
        number,
        number,
        number,
    ]
    return {
        k: a,
        uniform:
            Math.abs(a - d) < 1e-6 && Math.abs(b) < 1e-9 && Math.abs(c) < 1e-9,
    }
}

/** The article's `inset()` clip in its own px: top, right, bottom, left. */
function insetOf(element: Element): [number, number, number, number] {
    const clip = getComputedStyle(element).clipPath
    if (!clip || clip === 'none') return [0, 0, 0, 0]
    const m = /inset\(([^)]*?)(?: round [^)]*)?\)/.exec(clip)
    if (!m) throw new Error(`unexpected clip ${clip}`)
    const parts = m[1]!
        .trim()
        .split(/\s+/)
        .map((v) => Number.parseFloat(v))
    const [t, r = t, b = t, l = r] = parts as [
        number,
        number?,
        number?,
        number?,
    ]
    return [t!, r, b, l]
}

/** The card as drawn: the article's transformed box cut by its clip. */
export function drawnCard(
    article: Element
): Box & { k: number; uniform: boolean; top: number } {
    const box = article.getBoundingClientRect()
    const { k, uniform } = scaleOf(article)
    const [t, r, b, l] = insetOf(article)
    return {
        x: box.left + l * k,
        y: box.top + t * k,
        w: box.width - (l + r) * k,
        h: box.height - (t + b) * k,
        k,
        uniform,
        top: t,
    }
}

/**
 * The bitmap as drawn by an `object-fit: cover` image: inside its
 * (transformed) box, at its `object-position`. `intrinsic` is the photo's
 * declared size (WebKit reports an SVG's natural size rounded to whole px at
 * its current layout, which is not its aspect).
 */
export function drawnBitmap(
    image: HTMLImageElement,
    intrinsic: { width: number; height: number } = {
        width: image.naturalWidth,
        height: image.naturalHeight,
    }
): Box & { uniform: boolean } {
    const box = image.getBoundingClientRect()
    const style = getComputedStyle(image)
    const [px, py] = style.objectPosition
        .split(/\s+/)
        .map((v) => Number.parseFloat(v) / 100) as [number, number]
    const s = Math.max(
        box.width / intrinsic.width,
        box.height / intrinsic.height
    )
    const w = intrinsic.width * s
    const h = intrinsic.height * s
    return {
        x: box.left + (box.width - w) * px,
        y: box.top + (box.height - h) * py,
        w,
        h,
        uniform: scaleOf(image).uniform,
    }
}

/** The worst edge distance between two boxes. */
export function boxGap(a: Box, b: Box): number {
    return Math.max(
        Math.abs(a.x - b.x),
        Math.abs(a.y - b.y),
        Math.abs(a.w - b.w),
        Math.abs(a.h - b.h)
    )
}

/** How far `inner` sticks out of `outer` (0 when covered). */
export function uncovered(outer: Box, inner: Box): number {
    return Math.max(
        0,
        outer.x - inner.x,
        outer.y - inner.y,
        inner.x + inner.w - (outer.x + outer.w),
        inner.y + inner.h - (outer.y + outer.h)
    )
}

/** What of `box` is inside the viewport (a frame's rows below the screen are not drawn). */
export function visible(box: Box): Box {
    const x = Math.max(0, box.x)
    const y = Math.max(0, box.y)
    const right = Math.min(innerWidth, box.x + box.w)
    const bottom = Math.min(innerHeight, box.y + box.h)
    return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) }
}

/**
 * Waits for the opening article. Its photo is a new `<img>`, and until that
 * can paint the card stays as it is and the article is hidden: in Firefox a
 * photo is never complete in the click's own task. The wait is real time (the
 * decode is the browser's), no clock frame passes in it.
 */
export async function articleDrawn(
    card: HTMLElement,
    detail: HTMLElement
): Promise<void> {
    const deadline = performance.now() + 3000
    while (getComputedStyle(detail).visibility !== 'visible') {
        if (getComputedStyle(card).visibility !== 'visible')
            throw new Error('neither the card nor the article is drawn')
        if (performance.now() > deadline)
            throw new Error('the article never opened once its photo loaded')
        await new Promise((resolve) => setTimeout(resolve, 2))
    }
}
