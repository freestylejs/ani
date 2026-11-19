// The scenario the three framework recipes share (P8 phase E): a card in a row of slots is dragged
// and dropped in slot 2, handed back when a press fails to recognize or the touch is cancelled. The
// suites of Vue, Svelte and Solid mount their published fence and hand the element and a frame
// stepper to this function.
import { expect, it } from 'vitest'

/** The pointer driver of `@freestylejs/ani-gesture/testing` (`Finger`), as the scenario uses it. */
export interface PointerDriver {
    down(at: EventTarget, x: number, y: number): unknown
    move(at: EventTarget, x: number, y: number): unknown
    up(at: EventTarget, x: number, y: number): unknown
    cancel(at: EventTarget): unknown
}

export interface CardHarness {
    /** Mounts the published fence and returns the card element. */
    mount(): Promise<HTMLElement>
    /** Runs `count` frames of the default clock, flushing the framework after each. */
    frames(count: number): Promise<void>
    /** Unmounts and returns what a clean unmount must leave. */
    unmount(): Promise<void>
    /** The time of the fake frame loop, in ms. */
    now(): number
    /** The framework's subscribers on the default clock. */
    clockSize(): number
    /** A finger of the pointer driver, timestamped by the fake frame loop. */
    finger(): PointerDriver
}

export function cardRecipeTests(harness: CardHarness): void {
    it('is dragged with the finger and dropped in slot 2, landing there with the layout restored', async () => {
        const card = await harness.mount()
        expect(card.getBoundingClientRect().x).toBe(20)
        const f = harness.finger()
        f.down(card, 60, 60)
        await harness.frames(1)
        for (let step = 1; step <= 6; step++) {
            f.move(card, 60 + step * 10, 60)
            await harness.frames(1)
        }
        expect(card.getBoundingClientRect().x).toBeCloseTo(20 + 60, 0)
        f.up(card, 120, 60)
        await harness.frames(80)
        expect(Number(card.style.order)).toBe(2)
        expect(card.getBoundingClientRect().x).toBeCloseTo(220, 3)
        expect(card.style.translate).toBe('')
        await harness.unmount()
        expect(harness.clockSize(), 'nothing outlives the component').toBe(0)
    })

    it('a tap and a cancelled touch hand the card back, and the next press still works', async () => {
        const card = await harness.mount()
        const f = harness.finger()
        f.down(card, 60, 60)
        await harness.frames(1)
        f.up(card, 60, 60) // a tap: Pan fails
        await harness.frames(60)
        expect(Number(card.style.order || 0)).toBe(0)
        expect(card.getBoundingClientRect().x).toBeCloseTo(20, 3)
        expect(card.style.translate).toBe('')

        f.down(card, 60, 60)
        await harness.frames(1)
        for (let step = 1; step <= 4; step++) {
            f.move(card, 60 + step * 10, 60)
            await harness.frames(1)
        }
        expect(card.getBoundingClientRect().x).toBeGreaterThan(40)
        f.cancel(card)
        await harness.frames(80)
        expect(Number(card.style.order || 0)).toBe(0)
        expect(card.getBoundingClientRect().x).toBeCloseTo(20, 3)
        expect(card.style.translate).toBe('')
        await harness.unmount()
    })
}
