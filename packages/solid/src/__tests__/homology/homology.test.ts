// @vitest-environment jsdom

import * as reactGesture from '@freestylejs/ani-react/gesture'
import * as next from '@freestylejs/ani-react/next'
// The same page in React and in Solid, played by the same programs: after
// every step both show the same elements with the same styles, and as many
// things move.
import * as nextLayout from '@freestylejs/ani-react/next/layout'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createManualClock } from '../../../../core/src/testing/index'
import * as gesture from '../../gesture'
import * as solid from '../../index'
import * as layout from '../../layout'
import { hearsNothing } from '../helpers'
import { reactPage } from './react_page'
import {
    type Handles,
    layOut,
    type PageProps,
    programOf,
    type State,
    seen,
} from './scene'
import { solidPage } from './solid_page'

hearsNothing()

let undo: () => void
beforeAll(() => {
    undo = layOut()
})
afterAll(() => undo())

const names = (of: object) => Object.keys(of).sort()

describe('what Solid exports', () => {
    it.each([
        ['values', solid, next],
        ['layout and presence', layout, nextLayout],
        ['gestures', gesture, reactGesture],
    ] as const)('%s: the names of React', (_, ours, theirs) => {
        expect(names(ours)).toEqual(names(theirs))
    })
})

async function open(page: typeof reactPage | typeof solidPage, state: State) {
    const mc = createManualClock()
    const handles = { log: [] } as unknown as Handles
    const container = document.createElement('div')
    document.body.append(container)
    const view = await page(container, {
        state,
        clock: mc.clock as PageProps['clock'],
        handles,
    })
    let left = ''
    return {
        ...view,
        mc,
        handles,
        shows: () => {
            // exits that end in one frame are told of in the order they began,
            // which is the order of the effects of each framework
            left += `${handles.log.splice(0).sort().join()};`
            return `${seen(container)}\nmoving ${mc.clock.size}, rows ${handles.list.count}, left ${left}`
        },
    }
}

const RUNS = Number(process.env.ANI_PROPERTY_RUNS ?? 100)
const SEED = Number(process.env.ANI_HOMOLOGY_SEED ?? 1)
const GROUPS = 5

describe('Solid shows what React shows', () => {
    it.each(
        Array.from({ length: GROUPS }, (_, i) => i)
    )('programs, part %i', async (part) => {
        for (let i = part; i < RUNS; i += GROUPS) {
            const seed = SEED + i
            const { first, steps } = programOf(seed, 14)
            const react = await open(reactPage, first)
            const ours = await open(solidPage, first)
            const compare = (at: string) =>
                expect(ours.shows(), `seed ${seed}, ${at}`).toBe(react.shows())
            compare('first')
            for (const [n, step] of steps.entries()) {
                for (const page of [react, ours]) {
                    const { handles, mc } = page
                    if (step.kind === 'state') await page.show(step.state)
                    else if (step.kind === 'update')
                        await page.update(step.state)
                    else
                        await page.act(() => {
                            if (step.kind === 'frames')
                                mc.frames(step.count, step.dt)
                            else if (step.kind === 'card')
                                handles.card.to(step.goal)
                            else if (step.kind === 'set')
                                handles.card.set(step.value)
                            else if (step.kind === 'stop') handles.card.stop()
                            else handles.finish()
                        })
                }
                compare(`step ${n} ${JSON.stringify(step)}`)
            }
            for (const page of [react, ours]) {
                await page.unmount()
                expect(page.mc.clock.size).toBe(0)
            }
        }
    })
})
