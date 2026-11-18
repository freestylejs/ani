import { describe, expect, it } from 'vitest'
import {
    articleFrame,
    cardFrame,
    cover,
    drawable,
    drawnRect,
    frameClip,
    frameTransform,
    type Photo,
    photoTransform,
    pulledFrame,
    STORE,
} from '../store_geometry'

const ARTICLE = { x: 240, y: 40, w: 700, h: 1100 }
const VIEW = { x: 0, y: 0, w: 1180, h: 820 }
const PHOTO: Photo = { width: 750, height: 1200, focus: { x: 0.5, y: 0.6 } }

describe('cover', () => {
    it('is object-fit: cover with object-position at the focus', () => {
        // Width-bound: the photo is as wide as the box, cropped vertically at the focus.
        const wide = cover(PHOTO, 600, 420)
        expect(wide.w).toBeCloseTo(600, 9)
        expect(wide.h).toBeCloseTo(960, 9)
        expect(wide.x).toBeCloseTo(0, 9)
        expect(wide.y).toBeCloseTo((420 - 960) * 0.6, 9)
        // Height-bound.
        const tall = cover(PHOTO, 100, 420)
        expect(tall.h).toBeCloseTo(420, 9)
        expect(tall.w).toBeCloseTo(262.5, 9)
        expect(tall.x).toBeCloseTo((100 - 262.5) * 0.5, 9)
        // The aspect never changes.
        for (const r of [wide, tall]) expect(r.h / r.w).toBeCloseTo(1.6, 12)
    })
})

describe('frames', () => {
    it('a grid card is the rest card’s rows of the article, scaled by its press', () => {
        const drawn = { x: 100, y: 200, w: 551.04, h: 403.2 }
        const frame = cardFrame(drawn, 0.96)
        expect(frame).toMatchObject({ x: 100, y: 200, t: 0, k: 0.96 })
        expect(frame.w).toBeCloseTo(574, 9)
        expect(frame.h).toBeCloseTo(420, 9)
        const back = drawnRect(frame)
        expect(back.w).toBeCloseTo(drawn.w, 9)
        expect(back.h).toBeCloseTo(drawn.h, 9)
    })

    it('the open article at rest draws exactly its layout: no transform offset, no clip', () => {
        const frame = articleFrame(ARTICLE, false)
        expect(frame.r).toBe(STORE.radius)
        expect(frameClip(frame, ARTICLE)).toBeNull()
        expect(frameTransform(frame, ARTICLE)).toBe(
            'translate3d(0.00px,0.00px,0) scale(1.0000)'
        )
        expect(articleFrame(ARTICLE, true).r).toBe(0)
    })

    it('a frame shows the article rows (t, t + h) of width w, rounded: the clip says exactly that', () => {
        const frame = { x: 0, y: 0, t: 30, w: 500, h: 400, r: 20, k: 1 }
        expect(frameClip(frame, ARTICLE)).toBe(
            'inset(30px 200px 670px 0 round 20px)'
        )
        // Its top row is drawn at y: the transform lifts the article by k·t.
        const lifted = { ...frame, x: 300, y: 100, k: 0.5 }
        expect(frameTransform(lifted, ARTICLE)).toBe(
            'translate3d(60.00px,45.00px,0) scale(0.5000)'
        )
    })
})

describe('drawable', () => {
    it('leaves a frame inside the article alone', () => {
        const frame = { x: 1, y: 2, t: 0, w: 600, h: 500, r: 20, k: 1 }
        expect(drawable(frame, ARTICLE)).toBe(frame)
    })

    it('draws an overshoot past the article as a uniform scale with the same outline', () => {
        const frame = { x: 230, y: 30, t: 0, w: 714, h: 1122, r: 20, k: 1 }
        const d = drawable(frame, ARTICLE)
        expect(d.w).toBeCloseTo(ARTICLE.w, 9)
        expect(d.k).toBeCloseTo(714 / 700, 9)
        const a = drawnRect(frame)
        const b = drawnRect(d)
        for (const key of ['x', 'y', 'w', 'h'] as const)
            expect(b[key]).toBeCloseTo(a[key], 9)
        expect(d.r * d.k).toBeCloseTo(frame.r, 9)
    })
})

describe('photoTransform', () => {
    const base = { w: ARTICLE.w, h: STORE.hero }
    const apply = (frame: { t: number; w: number; h: number }) => {
        const laid = cover(PHOTO, base.w, base.h)
        const m = photoTransform(PHOTO, base, frame)
        return {
            x: m.x + laid.x * m.scale,
            y: m.y + laid.y * m.scale,
            w: laid.w * m.scale,
            h: laid.h * m.scale,
        }
    }

    it('is the identity for the open article', () => {
        expect(photoTransform(PHOTO, base, { t: 0, w: 700, h: 1100 })).toEqual({
            x: 0,
            y: 0,
            scale: 1,
        })
    })

    it('draws the photo as a grid card of any size crops it (object-fit: cover at the focus)', () => {
        for (const [w, h] of [
            [574, 420],
            [396, 420],
            [190, 280],
        ] as const) {
            const drawn = apply({ t: 0, w, h })
            const want = cover(PHOTO, w, h)
            expect(drawn.x).toBeCloseTo(want.x, 9)
            expect(drawn.y).toBeCloseTo(want.y, 9)
            expect(drawn.w).toBeCloseTo(want.w, 9)
            expect(drawn.h).toBeCloseTo(want.h, 9)
        }
    })

    it('past the hero the photo stays the hero’s: only the frame’s width re-fits it', () => {
        const drawn = apply({ t: 0, w: 650, h: 900 })
        const want = cover(PHOTO, 650, STORE.hero)
        expect(drawn.w).toBeCloseTo(want.w, 9)
        expect(drawn.y).toBeCloseTo(want.y, 9)
    })
})

describe('pulledFrame', () => {
    it('scales toward `pulled` about the middle of what shows, never past the band’s small extra', () => {
        const rest = pulledFrame(ARTICLE, VIEW, 0, false)
        expect(rest).toMatchObject({ x: ARTICLE.x, y: ARTICLE.y, k: 1 })
        const at = pulledFrame(ARTICLE, VIEW, STORE.dismiss, false)
        expect(at.k).toBeCloseTo(STORE.pulled, 9)
        // The centre of what shows stays put horizontally.
        const shown = drawnRect(at)
        expect(shown.x + shown.w / 2).toBeCloseTo(ARTICLE.x + ARTICLE.w / 2, 9)
        // It follows the finger by part of the pull, and its corners round.
        expect(at.y).toBeGreaterThan(ARTICLE.y)
        expect(at.r).toBeGreaterThan(STORE.radius)
        // Only the rows inside the view are kept for the close that follows.
        expect(at.h).toBeCloseTo(VIEW.h - ARTICLE.y, 9)
        const far = pulledFrame(ARTICLE, VIEW, STORE.dismiss * 2, false)
        expect(far.k).toBeLessThan(at.k)
        expect(far.k).toBeGreaterThan(STORE.pulled - 0.05)
    })

    it('is continuous in the pull (no step at the detent)', () => {
        const a = pulledFrame(ARTICLE, VIEW, STORE.dismiss - 0.001, false)
        const b = pulledFrame(ARTICLE, VIEW, STORE.dismiss + 0.001, false)
        expect(Math.abs(a.k - b.k)).toBeLessThan(1e-4)
        expect(Math.abs(a.y - b.y)).toBeLessThan(1e-2)
    })
})
