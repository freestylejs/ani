// The scenario the three framework recipes share (P8 phase E): a card in a row of slots is dragged
// and dropped in slot 2, handed back when a press fails to recognize or the touch is cancelled. The
// suites of Vue, Svelte and Solid mount their published fence and hand the element and a frame
// stepper to this function. The fence imports `@freestylejs/ani-layout` from the module map its suite
// builds with `recordLayoutGroups`, so the scenario sees every group the published code creates and
// checks that the component's unmount disposes it (layout §7.1-09: create from the lifecycle hook,
// dispose on unmount).
import { expect, it } from 'vitest'

/**
 * What the scenario reads of a layout group, structurally: core does not depend on `ani-layout`, whose
 * `LayoutGroup` the suites pass in.
 */
export interface RecordedGroup {
    readonly disposed: boolean
    flush(): Promise<{ readonly status: string }>
    readonly stats: { readonly tracks: number }
}

/** The layout entry a fence imports, with every group it creates recorded. */
export interface LayoutRecorder {
    /** Stands in for the layout entry in a module map; the groups are the real ones. */
    readonly module: Record<string, unknown>
    /** The groups created since the last `clear()`, in creation order. */
    readonly groups: readonly RecordedGroup[]
    clear(): void
}

export function recordLayoutGroups(
    layout: object,
    /** What makes a group: `createEngineGroup`, for a framework's adapter. */
    maker: 'createLayoutGroup' | 'createEngineGroup' = 'createLayoutGroup'
): LayoutRecorder {
    const groups: RecordedGroup[] = []
    const create = (layout as Record<string, unknown>)[maker] as (
        ...args: unknown[]
    ) => RecordedGroup
    const module: Record<string, unknown> = {
        ...layout,
        [maker]: (...args: unknown[]) => {
            const group = create(...args)
            groups.push(group)
            return group
        },
    }
    return {
        module,
        groups,
        clear() {
            groups.length = 0
        },
    }
}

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
    /** The recorder the suite's module map hands the fence; the scenario clears it before each mount. */
    readonly layout: LayoutRecorder
}

/** The one layout group the component made. */
function theGroup(harness: CardHarness): RecordedGroup {
    const groups = harness.layout.groups
    expect(groups.length, 'the recipe creates one layout group').toBe(1)
    return groups[0]!
}

/** While the component is mounted, its group is live. */
function expectGroupLive(harness: CardHarness, when: string): void {
    expect(theGroup(harness).disposed, `the layout group is live ${when}`).toBe(
        false
    )
}

/** The component's unmount disposed its group: a later flush does nothing. */
async function expectGroupDisposed(harness: CardHarness): Promise<void> {
    const group = theGroup(harness)
    expect(group.disposed, 'the unmount disposes the layout group').toBe(true)
    expect((await group.flush()).status).toBe('disposed')
    expect(group.stats.tracks).toBe(0)
}

export function cardRecipeTests(harness: CardHarness): void {
    // every scenario sees the group live from mount until its unmount, and disposed after it
    const mount = async (): Promise<HTMLElement> => {
        harness.layout.clear()
        const card = await harness.mount()
        expectGroupLive(harness, 'once the component is mounted')
        return card
    }
    const unmount = async (): Promise<void> => {
        expectGroupLive(harness, 'until the component unmounts')
        await harness.unmount()
    }
    const dropInSlot2 = async (card: HTMLElement, finger: PointerDriver) => {
        finger.down(card, 60, 60)
        await harness.frames(1)
        for (let step = 1; step <= 6; step++) {
            finger.move(card, 60 + step * 10, 60)
            await harness.frames(1)
        }
        expect(card.getBoundingClientRect().x).toBeCloseTo(20 + 60, 0)
        finger.up(card, 120, 60)
    }

    it('unmounted before any input, it disposes the group it created', async () => {
        await mount()
        await unmount()
        expect(harness.clockSize(), 'nothing outlives the component').toBe(0)
        await expectGroupDisposed(harness)
    })

    it('is dragged with the finger and dropped in slot 2, landing there with the layout restored', async () => {
        const card = await mount()
        expect(card.getBoundingClientRect().x).toBe(20)
        const f = harness.finger()
        await dropInSlot2(card, f)
        await harness.frames(80)
        expect(Number(card.style.order)).toBe(2)
        expect(card.getBoundingClientRect().x).toBeCloseTo(220, 3)
        expect(card.style.translate).toBe('')
        expectGroupLive(harness, 'after the card lands')

        // the landed card is still the group's: a second drag moves it, a cancel hands it back
        f.down(card, 260, 60)
        await harness.frames(1)
        for (let step = 1; step <= 4; step++) {
            f.move(card, 260 + step * 10, 60)
            await harness.frames(1)
        }
        expect(
            card.getBoundingClientRect().x,
            'a second drag moves the landed card'
        ).toBeGreaterThan(240)
        f.cancel(card)
        await harness.frames(80)
        expect(Number(card.style.order)).toBe(2)
        expect(card.getBoundingClientRect().x).toBeCloseTo(220, 3)
        expect(card.style.translate).toBe('')
        await unmount()
        expect(harness.clockSize(), 'nothing outlives the component').toBe(0)
        await expectGroupDisposed(harness)
    })

    it('unmounted while the drop is landing, it disposes the group and clears the landing', async () => {
        const card = await mount()
        await dropInSlot2(card, harness.finger())
        // Let the framework flush the drop, then paint the landing's first frame.
        await harness.frames(2)
        expect(Number(card.style.order)).toBe(2)
        expect(
            theGroup(harness).stats.tracks,
            'the group owns an active landing'
        ).toBeGreaterThan(0)

        await unmount()
        await expectGroupDisposed(harness)
        expect(card.style.translate, 'the landing offset is cleared').toBe('')
        expect(harness.clockSize(), 'nothing outlives the component').toBe(0)
    })

    it('a tap and a cancelled touch hand the card back, and the next press still works', async () => {
        const card = await mount()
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
        await unmount()
        await expectGroupDisposed(harness)
    })

    it('unmounted in the middle of a drag, it releases the card and disposes its group', async () => {
        const card = await mount()
        const f = harness.finger()
        f.down(card, 60, 60)
        await harness.frames(1)
        for (let step = 1; step <= 4; step++) {
            f.move(card, 60 + step * 10, 60)
            await harness.frames(1)
        }
        expect(card.getBoundingClientRect().x).toBeGreaterThan(40)
        await unmount()
        expect(card.style.translate, 'the held offset is released').toBe('')
        expect(harness.clockSize(), 'nothing outlives the component').toBe(0)
        await expectGroupDisposed(harness)
    })
}
