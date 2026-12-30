// @vitest-environment jsdom

// What development says of a page of Solid, by the same registry as React's:
// the text, who it is about, and once (`packages/core/spec/dev_warnings.json`).
import { createSignal } from 'solid-js'
import { afterEach, describe } from 'vitest'
import {
    defineCatalogue,
    type Recipe,
} from '../../../core/src/__tests__/dev_catalogue_kit'
import { AnimatePresence, LayoutGroup } from '../layout'
import { act, mount } from './helpers'

afterEach(() => {
    document.body.innerHTML = ''
})

const recipes: Record<string, Recipe> = {
    // a group inside another says what only the outermost may
    async ANI_DEV_LAYOUT_NESTED_GROUP_OPTION() {
        const [threshold, set] = createSignal(4)
        await mount(() => (
            <LayoutGroup id="page">
                <LayoutGroup id="card" threshold={threshold()}>
                    <div />
                </LayoutGroup>
            </LayoutGroup>
        ))
        return { fire: () => act(() => set(5)) }
    },
    // a child leaves, and nothing in it says how
    async ANI_DEV_PRESENCE_NO_REGISTRANT() {
        const [ids, set] = createSignal(['a', 'b'])
        await mount(() => (
            <AnimatePresence each={ids()}>
                {(id) => <div data-id={id} />}
            </AnimatePresence>
        ))
        await act(() => set(['a']))
        return {
            fire: async () => {
                await act(() => set(['a', 'b']))
                await act(() => set(['a']))
            },
        }
    },
}

describe('development warning catalogue: ani-solid (layout)', () => {
    // the bindings print them, whoever the framework is
    defineCatalogue('react', recipes)
})
