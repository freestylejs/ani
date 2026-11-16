// @vitest-environment jsdom

// The development-warning catalogue of ani-react/layout (findings F-05,
// F-12): the two `ANI_DEV_*` codes the adapter emits, triggered through the
// real components, with the registry's message text, subject and once-per-key
// rule (ARCHITECTURE §7.5).
import { afterEach, describe } from 'vitest'
import {
    defineCatalogue,
    type Recipe,
} from '../../../../core/src/__tests__/dev_catalogue_kit'
import { stubPointerCapture } from '../../../../gesture/src/__tests__/pointer'
import { mount } from '../../__tests__/helpers'
import { capture, gestureRecipes } from '../../gesture/__tests__/dev_recipes'
import { AnimatePresence, LayoutGroup } from '..'

stubPointerCapture({
    throwOnSet: () => (capture.refuse ? 'InvalidStateError' : false),
})

afterEach(() => {
    document.body.innerHTML = ''
})

const recipes: Record<string, Recipe> = {
    // a nested group sets a scope option; subject: the nested group
    async ANI_DEV_LAYOUT_NESTED_GROUP_OPTION() {
        const App = ({ tick }: { tick: number }) => (
            <LayoutGroup id="page">
                <LayoutGroup id="card" threshold={4}>
                    <div data-tick={tick} />
                </LayoutGroup>
            </LayoutGroup>
        )
        const view = await mount(<App tick={0} />)
        return {
            fire: async () => {
                await view.rerender(<App tick={1} />)
            },
        }
    },
    // an AnimatePresence child leaves with no usePresence registrant;
    // subject: the AnimatePresence and the departing key
    async ANI_DEV_PRESENCE_NO_REGISTRANT() {
        const List = ({ ids }: { ids: string[] }) => (
            <AnimatePresence initial={false}>
                {ids.map((id) => (
                    <div key={id} data-id={id} />
                ))}
            </AnimatePresence>
        )
        const view = await mount(<List ids={['a', 'b']} />)
        await view.rerender(<List ids={['a']} />)
        return {
            fire: async () => {
                await view.rerender(<List ids={['a', 'b']} />)
                await view.rerender(<List ids={['a']} />)
            },
        }
    },
}

describe('development warning catalogue: ani-react (layout and gesture)', () => {
    defineCatalogue('react', { ...recipes, ...gestureRecipes })
})
