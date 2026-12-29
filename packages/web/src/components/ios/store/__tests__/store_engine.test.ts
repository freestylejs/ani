// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createManualClock } from '../../../../../../core/src/testing/index'
import { type ArticleSurface, StoreEngine } from '../store_engine'
import {
    articleFrame,
    cover,
    drawnRect,
    type Photo,
    photoTransform,
    pulledFrame,
    STORE,
} from '../store_geometry'

const CARD = { x: 145, y: 214, w: 574, h: 420 }
const ARTICLE = { x: 240, y: 40, w: 700, h: 1100 }
const VIEW = { x: 0, y: 0, w: 1180, h: 820 }
const PHOTO: Photo = { width: 750, height: 1200, focus: { x: 0.5, y: 0.6 } }

let manual: ReturnType<typeof createManualClock>
let engine: StoreEngine
let closed: string[]
let dismissed: string[]
let reopened: string[] = []
let card: HTMLButtonElement
let surface: ArticleSurface

/** A scripted layout box: jsdom has none. */
function place(
    element: Element,
    box: () => { x: number; y: number; w: number; h: number }
) {
    element.getBoundingClientRect = () => {
        const b = box()
        return {
            x: b.x,
            y: b.y,
            left: b.x,
            top: b.y,
            width: b.w,
            height: b.h,
            right: b.x + b.w,
            bottom: b.y + b.h,
            toJSON: () => b,
        } as DOMRect
    }
}

/** The card the surface draws now, parsed from what the engine wrote. */
function drawn() {
    const t = surface.surface.style.transform
    const m =
        /translate3d\((-?[\d.]+)px,(-?[\d.]+)px,0\) scale\(([\d.]+)\)/.exec(t)
    if (!m) throw new Error(`no transform: ${t}`)
    const [tx, ty, k] = [Number(m[1]), Number(m[2]), Number(m[3])]
    const clip = /inset\((-?[\d.]+)px (-?[\d.]+)px (-?[\d.]+)px 0/.exec(
        surface.surface.style.clipPath
    )
    const [top, right, bottom] = clip
        ? [Number(clip[1]), Number(clip[2]), Number(clip[3])]
        : [0, 0, 0]
    return {
        x: ARTICLE.x + tx,
        y: ARTICLE.y + ty + top * k,
        w: (ARTICLE.w - right) * k,
        h: (ARTICLE.h - top - bottom) * k,
        k,
    }
}
const near = (
    a: { x: number; y: number; w: number; h: number },
    b: typeof a,
    tol = 0.02
) => {
    for (const key of ['x', 'y', 'w', 'h'] as const)
        expect(
            Math.abs(a[key] - b[key]),
            `${key}: ${a[key]} vs ${b[key]}`
        ).toBeLessThanOrEqual(tol)
}
const opacity = (el: HTMLElement) =>
    el.style.opacity === '' ? 1 : Number(el.style.opacity)

/** Lets the promises that are due settle. */
async function told() {
    for (let i = 0; i < 8; i++) await Promise.resolve()
}

async function run(seconds: number, each?: () => void) {
    for (let i = 0; i < Math.round(seconds * 120); i++) {
        manual.frame(1000 / 120)
        // whoever waits for an end is told before the frame is shown
        await told()
        each?.()
    }
}

beforeEach(() => {
    manual = createManualClock()
    closed = []
    dismissed = []
    reopened = []
    engine = new StoreEngine({
        clock: manual.clock,
        onClosed: (id) => closed.push(id),
        onDismiss: (id) => dismissed.push(id),
        onReopen: (id) => reopened.push(id),
    })
    card = document.createElement('button')
    const title = document.createElement('div')
    title.dataset.storeTitle = 'a'
    card.append(title)
    document.body.append(card)
    // The card's drawn box follows its press scale (about its centre).
    place(card, () => {
        const k = Number(
            /scale\(([\d.]+)\)/.exec(card.style.transform)?.[1] ?? 1
        )
        return {
            x: CARD.x + (CARD.w * (1 - k)) / 2,
            y: CARD.y + (CARD.h * (1 - k)) / 2,
            w: CARD.w * k,
            h: CARD.h * k,
        }
    })
    engine.card('a', card)
    const make = () => document.createElement('div')
    surface = {
        scroller: make(),
        scrim: make(),
        surface: make(),
        photo: make(),
        chrome: make(),
        title: make(),
    }
    // The article's laid-out box, wherever its transform puts it (the engine clears it to measure).
    place(surface.surface, () => ({
        ...ARTICLE,
        y: ARTICLE.y - surface.scroller.scrollTop,
    }))
    place(surface.scroller, () => VIEW)
})
afterEach(() => {
    engine.dispose()
    card.remove()
})

describe('StoreEngine open', () => {
    it('starts exactly on the card: the photo cropped as the card crops it, the grid card hidden, nothing faded', () => {
        engine.open('a', surface, PHOTO)
        // Drawn over the CSS that hides it until the first open.
        expect(surface.surface.style.visibility).toBe('visible')
        near(drawn(), CARD)
        expect(drawn().k).toBe(1)
        expect(card.style.visibility).toBe('hidden')
        expect(opacity(surface.scrim)).toBe(0)
        expect(opacity(surface.surface)).toBe(1)
        const m = photoTransform(
            PHOTO,
            { w: ARTICLE.w, h: STORE.hero },
            { t: 0, w: CARD.w, h: CARD.h }
        )
        expect(surface.photo.style.transform).toBe(
            `translate3d(${m.x.toFixed(2)}px,${m.y.toFixed(2)}px,0) scale(${m.scale.toFixed(4)})`
        )
        // That is the card's own crop.
        const laid = cover(PHOTO, ARTICLE.w, STORE.hero)
        const want = cover(PHOTO, CARD.w, CARD.h)
        expect(laid.w * m.scale).toBeCloseTo(want.w, 6)
    })

    it('grows on a spring, never scaling the text, and lands on the article with nothing written', async () => {
        engine.open('a', surface, PHOTO)
        const widths: number[] = []
        let scaled = 1
        await run(1.4, () => {
            const d = drawn()
            widths.push(d.w)
            // The text is scaled only by the overshoot past the article's own
            // size (uniformly, a couple of percent at most).
            scaled = Math.max(scaled, d.k)
            const p = engine.pose()
            const over = Math.max(1, p.w / ARTICLE.w, (p.t + p.h) / ARTICLE.h)
            expect(d.k).toBeCloseTo(over, 3)
        })
        // The open spring's small overshoot is drawn, not clipped flat.
        expect(Math.max(...widths)).toBeGreaterThan(ARTICLE.w + 1)
        expect(scaled).toBeLessThan(1.03)
        expect(surface.surface.style.transform).toBe(
            'translate3d(0.00px,0.00px,0) scale(1.0000)'
        )
        expect(surface.surface.style.clipPath).toBe('')
        expect(surface.photo.style.transform).toBe('')
        expect(opacity(surface.scrim)).toBe(1)
        expect(opacity(surface.chrome)).toBe(1)
        expect(engine.state).toBe('open')
        manual.frame(16)
        expect(manual.clock.size).toBe(0)
    })

    it('a pressed card opens from where it is drawn, pressed', async () => {
        engine.press('a')
        await run(0.5)
        expect(card.style.transform).toBe(`scale(${STORE.press.toFixed(4)})`)
        const pressed = card.getBoundingClientRect()
        engine.open('a', surface, PHOTO)
        near(drawn(), {
            x: pressed.x,
            y: pressed.y,
            w: pressed.width,
            h: pressed.height,
        })
        expect(drawn().k).toBeCloseTo(STORE.press, 4)
        // The press is gone from the hidden card, ready for the return.
        expect(card.style.transform).toBe('')
    })
})

describe('StoreEngine close', () => {
    beforeEach(async () => {
        engine.open('a', surface, PHOTO)
        await run(1.5)
    })

    it('closes back into the card from where it is drawn, then shows the card in the same frame', async () => {
        engine.close()
        near(drawn(), { ...ARTICLE, h: VIEW.h - ARTICLE.y }, 0.02)
        let landed = false
        await run(1.5, () => {
            if (!closed.length) {
                expect(card.style.visibility).toBe('hidden')
                return
            }
            if (!landed) {
                landed = true
                near(drawn(), CARD, 0.1)
                expect(card.style.visibility).toBe('')
            }
        })
        expect(closed).toEqual(['a'])
        expect(engine.state).toBe('closed')
        expect(engine.openId).toBeNull()
        manual.frame(16)
        expect(manual.clock.size).toBe(0)
    })

    it('a scrolled article goes back to its top without a jump', async () => {
        // Scrolled by 300: rows 260… show from the view's top (the article's
        // top was at 40), down to the view's bottom.
        surface.scroller.scrollTop = 300
        const row = 300 - ARTICLE.y
        engine.close()
        expect(surface.scroller.scrollTop).toBe(0)
        // The frame starts at that row, drawn where it was, and keeps every
        // row that showed: nothing on screen moves at the close.
        const bottom = ARTICLE.h - row - VIEW.h
        expect(surface.surface.style.clipPath).toBe(
            `inset(${row}px 0px ${bottom}px 0 round 20px)`
        )
        near(drawn(), { x: ARTICLE.x, y: VIEW.y, w: ARTICLE.w, h: VIEW.h })
        // The top row then runs back to the hero as it flies home.
        await run(1.5)
        expect(closed).toEqual(['a'])
    })

    it('reversed mid-open, every frame channel keeps its velocity', async () => {
        engine.dispose()
        const own = new StoreEngine({
            clock: manual.clock,
            onClosed: (id) => closed.push(id),
            onDismiss: (id) => dismissed.push(id),
            onReopen: (id) => reopened.push(id),
        })
        own.card('a', card)
        own.open('a', surface, PHOTO)
        // What shows: rows below the view are re-based at the close.
        const seen = () => {
            const d = drawn()
            const bottom = Math.min(VIEW.y + VIEW.h, d.y + d.h)
            return { x: d.x, y: d.y, w: d.w, h: bottom - d.y }
        }
        await run(0.1)
        const a = seen()
        manual.frame(1000 / 120)
        const b = seen()
        own.close()
        manual.frame(1000 / 120)
        const c = seen()
        // The step across the reversal continues the step before it (the
        // close spring only begins to bend it back).
        for (const key of ['x', 'y', 'w', 'h'] as const)
            expect(
                Math.abs(c[key] - b[key] - (b[key] - a[key])),
                key
            ).toBeLessThan(Math.abs(b[key] - a[key]) * 0.6 + 0.5)
        own.dispose()
    })

    it('reopened while closing, it turns around from where it is drawn', async () => {
        engine.close()
        await run(0.12)
        const at = drawn()
        engine.open('a', surface, PHOTO)
        near(drawn(), at, 0.02)
        await run(1.5)
        expect(closed).toEqual([])
        expect(engine.state).toBe('open')
        expect(surface.surface.style.clipPath).toBe('')
    })
})

describe('StoreEngine pull to dismiss', () => {
    beforeEach(() => {
        engine.open('a', surface, PHOTO)
    })

    it('a touch catches the opening article where it is drawn: no jump, then the pull moves it from there (mutation: refuse-while-moving)', async () => {
        await run(0.1)
        const at = drawn()
        const press = engine.hold()
        expect(press).not.toBeNull()
        // caught: it stops where it is drawn
        near(drawn(), at, 0.02)
        await run(0.2)
        near(drawn(), at, 0.02)
        // the first move is a move, not a jump to the pull's frame at rest
        press!.hold.move(1)
        const first = drawn()
        for (const key of ['x', 'y', 'w', 'h'] as const)
            expect(Math.abs(first[key] - at[key])).toBeLessThan(2)
        press!.hold.move(60)
        expect(drawn().k).toBeLessThan(at.k)
        expect(press!.hold.land(0, 0, 60)).toBe(0)
        await run(1.5)
        expect(surface.surface.style.transform).toBe(
            'translate3d(0.00px,0.00px,0) scale(1.0000)'
        )
        expect(engine.state).toBe('open')
        expect(dismissed).toEqual([])
    })

    it('a touch catches a short pull springing back, and its flick dismisses with the velocity', async () => {
        await run(1.5)
        const pull = engine.hold()!
        pull.hold.move(80)
        pull.hold.land(0, 0, 80)
        await run(0.05)
        const moving = drawn()
        const again = engine.hold()
        expect(again).not.toBeNull()
        near(drawn(), moving, 0.02)
        again!.hold.move(150)
        expect(again!.hold.land(1, 900, 150)).toBe(STORE.dismiss)
        expect(engine.state).toBe('closing')
        expect(dismissed).toEqual(['a'])
        await run(1.5)
        expect(closed).toEqual(['a'])
    })

    it('a touch catches the closing article: held, it never finishes; a lift without a drag lets it close', async () => {
        await run(1.5)
        engine.close()
        await run(0.1)
        const at = drawn()
        const press = engine.hold()!
        await run(0.5)
        // under the finger, the close neither moves nor ends
        near(drawn(), at, 0.02)
        expect(engine.state).toBe('closing')
        expect(closed).toEqual([])
        press.hold.cancel()
        await run(1.5)
        expect(closed).toEqual(['a'])
        expect(reopened).toEqual([])
    })

    it('a closing article caught and landed open is open again, and the selection is told (mutation: reopen-silent)', async () => {
        await run(1.5)
        engine.close()
        await run(0.1)
        const press = engine.hold()!
        press.hold.move(30)
        expect(press.hold.land(0, 0, 30)).toBe(0)
        expect(engine.state).toBe('open')
        expect(reopened).toEqual(['a'])
        await run(1.5)
        expect(surface.surface.style.transform).toBe(
            'translate3d(0.00px,0.00px,0) scale(1.0000)'
        )
        expect(opacity(surface.scrim)).toBe(1)
        expect(closed).toEqual([])
    })

    it('a pull scales the card at once; released short it springs back', async () => {
        await run(1.5)
        const press = engine.hold()!
        expect(press.detents).toEqual([0, STORE.dismiss])
        press.hold.move(80)
        // the pull from where it was caught: the open article's offset from
        // the pull at rest fades out over the dismiss distance (no first-move jump)
        const rest = pulledFrame(ARTICLE, VIEW, 0, false)
        const at = pulledFrame(ARTICLE, VIEW, 80, false)
        const open = articleFrame(ARTICLE, false)
        const keep = 1 - 80 / STORE.dismiss
        const want = drawnRect({
            x: at.x + (open.x - rest.x) * keep,
            y: at.y + (open.y - rest.y) * keep,
            t: at.t + (open.t - rest.t) * keep,
            w: at.w + (open.w - rest.w) * keep,
            h: at.h + (open.h - rest.h) * keep,
            r: at.r + (open.r - rest.r) * keep,
            k: at.k + (open.k - rest.k) * keep,
        })
        near(drawn(), want, 0.05)
        expect(drawn().k).toBeLessThan(1)
        expect(press.hold.land(0, 0, 80)).toBe(0)
        await run(1.2)
        expect(surface.surface.style.transform).toBe(
            'translate3d(0.00px,0.00px,0) scale(1.0000)'
        )
        expect(dismissed).toEqual([])
        expect(engine.state).toBe('open')
    })

    it('released past the detent it closes with the release velocity, and the selection is told once', async () => {
        /** The first frame's scale change after a release at `velocity` (a fresh engine each). */
        const firstStep = async (velocity: number) => {
            const own = new StoreEngine({
                clock: manual.clock,
                onClosed: (id) => closed.push(id),
                onDismiss: (id) => dismissed.push(id),
                onReopen: (id) => reopened.push(id),
            })
            own.card('a', card)
            own.open('a', surface, PHOTO)
            await run(1.5)
            const press = own.hold()!
            press.hold.move(150)
            const k0 = drawn().k
            expect(press.hold.land(1, velocity, 150)).toBe(STORE.dismiss)
            expect(own.state).toBe('closing')
            manual.frame(1000 / 120)
            const dk = drawn().k - k0
            await run(1.5)
            own.dispose()
            return dk
        }
        engine.dispose()
        closed = []
        dismissed = []
        const still = await firstStep(0)
        const flung = await firstStep(900)
        // The finger's velocity carries on: pulled down faster, the card keeps
        // shrinking in the first frame instead of starting from rest.
        expect(flung).toBeLessThan(still - 0.002)
        expect(closed).toEqual(['a', 'a'])
        expect(dismissed).toEqual(['a', 'a'])
    })

    it('a press that ends without a drag gives it back', async () => {
        await run(1.5)
        const press = engine.hold()!
        press.hold.cancel()
        await run(0.5)
        expect(engine.state).toBe('open')
        expect(surface.surface.style.transform).toBe(
            'translate3d(0.00px,0.00px,0) scale(1.0000)'
        )
    })
})

describe('StoreEngine reduced motion and lifetime', () => {
    it('reduced motion: the article crossfades in place, and out over the card', async () => {
        manual.setReducedMotion(true)
        engine.press('a')
        expect(card.style.transform).toBe('')
        engine.open('a', surface, PHOTO)
        expect(surface.surface.style.transform).toBe(
            'translate3d(0.00px,0.00px,0) scale(1.0000)'
        )
        // the surface fades through --ani-store-fade, which its children apply to
        // themselves; the close button (a material) multiplies it into its own
        const fade = () => {
            const value =
                surface.surface.style.getPropertyValue('--ani-store-fade')
            return value === '' ? 1 : Number(value)
        }
        expect(fade()).toBe(0)
        expect(surface.surface.style.opacity).toBe('')
        await run(0.1)
        expect(fade()).toBeGreaterThan(0.2)
        expect(fade()).toBeLessThan(0.8)
        expect(surface.surface.style.opacity).toBe('')
        expect(opacity(surface.chrome)).toBeLessThanOrEqual(fade() + 0.001)
        await run(0.25)
        expect(fade()).toBe(1)
        engine.close()
        await run(0.1)
        expect(surface.surface.style.opacity).toBe('')
        expect(fade()).toBeLessThan(0.8)
        // The card shows under the fading article.
        expect(card.style.visibility).toBe('')
        await run(0.25)
        expect(closed).toEqual(['a'])
    })

    it('dispose leaves no subscription and writes nothing after', () => {
        engine.open('a', surface, PHOTO)
        manual.frame(16)
        expect(manual.clock.size).toBe(1)
        const before = surface.surface.style.transform
        engine.dispose()
        expect(manual.clock.size).toBe(0)
        manual.frames(10)
        expect(surface.surface.style.transform).toBe(before)
    })
})
