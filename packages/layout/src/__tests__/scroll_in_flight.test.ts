// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRectModel, type RectModelOptions } from './rect_model'
import {
    CASES,
    homeOf,
    NAMES,
    type Name,
    PARENT,
    type Page,
    play,
    type Step,
    steps,
    TRANSITIONS,
} from './scroll_run'

/** §5.7, §5.10: nothing jumps as the page scrolls (`scroll_run.ts`). */

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

/** Plays the steps on a layout model; returns what went wrong. */
function run(
    steps: readonly Step[],
    transition: Parameters<typeof play>[2],
    rects: RectModelOptions['rects'] = 'exact'
): readonly string[] {
    const model = createRectModel({ rects })
    const element = {} as Record<Name, HTMLElement>
    let layout: Parameters<Page['lay']>[0]
    for (const name of NAMES) {
        const e = document.createElement('div')
        e.style.transformOrigin = '50% 50%'
        Object.defineProperties(e, {
            offsetLeft: { get: () => Math.round(layout[name].x) },
            offsetTop: { get: () => Math.round(layout[name].y) },
        })
        const parent = PARENT[name]
        ;(parent ? element[parent] : document.body).append(e)
        element[name] = e
    }
    const wrong = play(
        {
            element,
            lay(to, scrolled) {
                layout = to
                for (const name of NAMES)
                    model.place(element[name], homeOf(to, name, scrolled))
            },
            rect: model.rect,
            held: 0.05,
        },
        steps,
        transition
    )
    for (const name of NAMES) element[name].remove()
    // the next run has a model of its own
    vi.restoreAllMocks()
    return wrong
}

describe('a page that scrolls while elements move', () => {
    describe.each(CASES)('%s', (_, steps) => {
        it.each(
            Object.entries(TRANSITIONS)
        )('draws nothing anywhere else, %s', (_speed, transition) => {
            expect(run(steps, transition)).toEqual([])
            expect(run(steps, transition, 'firefox')).toEqual([])
        })
    })

    it.each([
        ['exact', 0],
        ['firefox', 1000],
    ] as const)('draws nothing anywhere else in random runs, %s', (rects, from) => {
        const speeds = Object.values(TRANSITIONS)
        const wrong: string[] = []
        for (let seed = from; seed < from + 500; seed++) {
            const found = run(steps(seed), speeds[seed % 3]!, rects)
            if (found.length > 0) wrong.push(`seed ${seed}: ${found[0]}`)
        }
        expect(wrong).toEqual([])
    })
})
