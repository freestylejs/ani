// @vitest-environment jsdom
/**
 * G-11.2: every README recipe shows the non-drag alternative (keyboard or
 * buttons) and the `prefers-reduced-motion` behaviour, and the README states
 * what the library itself does about the preference (nothing: it reads no media
 * query and runs no animation).
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import { LongPress } from '../index'
import { Finger, stubPointerCapture } from '../testing'
import { ManualClock } from './harness'

const README = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../README.md'),
    'utf8'
)

/** The text under `## heading` up to the next `## `. */
function section(heading: string): string {
    const start = README.indexOf(`\n## ${heading}\n`)
    expect(start, `a "${heading}" section`).toBeGreaterThan(-1)
    const rest = README.slice(start + 1)
    const next = rest.indexOf('\n## ', 4)
    return next === -1 ? rest : rest.slice(0, next)
}

/** The recipes: the top-level list items of the section. */
function recipes(): { title: string; text: string }[] {
    const body = section('Recipes')
    return body
        .split(/\n(?=- \*\*)/)
        .filter((item) => item.startsWith('- **'))
        .map((item) => ({
            title: /^- \*\*([^*]+)\*\*/.exec(item)![1]!,
            text: item,
        }))
}

describe('README recipes (G-11.2)', () => {
    it('lists the recipes the architecture names', () => {
        const titles = recipes().map((r) => r.title.toLowerCase())
        expect(titles.some((t) => t.includes('draggable card'))).toBe(true)
        expect(titles.some((t) => t.includes('long-press menu'))).toBe(true)
        expect(titles.some((t) => t.includes('pinch'))).toBe(true)
        expect(titles.some((t) => t.includes('single tap'))).toBe(true)
        expect(titles.some((t) => t.includes('click after a drag'))).toBe(true)
    })

    for (const recipe of recipes())
        it(`"${recipe.title}" shows its non-drag alternative and its reduced-motion behaviour`, () => {
            expect(recipe.text, 'non-drag alternative').toMatch(
                /Non-drag alternative:/
            )
            expect(recipe.text, 'reduced motion').toMatch(/Reduced motion:/)
            // the alternative names a keyboard path or buttons/controls
            const alternative =
                /Non-drag alternative:([\s\S]*?)(?:\n\s+Reduced motion:|$)/.exec(
                    recipe.text
                )![1]!
            expect(alternative).toMatch(/keyboard|button|control|key/i)
        })

    it('states what the library does about prefers-reduced-motion, and shows the pattern', () => {
        const text = section('Reduced motion')
        expect(text).toMatch(/does not read `prefers-reduced-motion`/)
        expect(text).toMatch(/runs no animation/)
        expect(text).toMatch(
            /matchMedia\('\(prefers-reduced-motion: reduce\)'\)/
        )
        expect(text).toMatch(/snapTarget/)
        // Ani's own release paths follow the clock's policy
        expect(text).toMatch(/`'jump'` by default/)
    })

    it('the Testing example runs as written, against the /testing entry', () => {
        const fence = /```ts\n([\s\S]*?)```/.exec(section('Testing'))
        expect(fence, 'a ts example in "Testing"').not.toBeNull()
        const code = fence![1]!
            .split('\n')
            .filter((line) => !line.startsWith('import '))
            .join('\n')
        // gesture imports no other Ani package: the harness clock stands in for
        // core's `createManualClock` with the same three members the example uses
        const createManualClock = () => {
            const clock = new ManualClock()
            return {
                get now() {
                    return clock.now()
                },
                timers: clock,
                advance: (ms: number) => clock.advance(ms),
            }
        }
        const openMenu = vi.fn()
        const card = document.createElement('div')
        document.body.append(card)
        // `onBegin: openMenu` in the example: the hold fires on the manual clock
        const run = new Function(
            'createManualClock',
            'Finger',
            'stubPointerCapture',
            'LongPress',
            'openMenu',
            'card',
            `const holder = { LongPress: function (o) { return new LongPress({ ...o, onBegin: openMenu }) } }\n${code.replace('new LongPress(', 'new holder.LongPress(')}`
        )
        run(
            createManualClock,
            Finger,
            stubPointerCapture,
            LongPress,
            openMenu,
            card
        )
        expect(openMenu).toHaveBeenCalledTimes(1)
        card.remove()
    })
})
