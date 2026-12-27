import { type JSX, render } from '@solidjs/web'
import { type Component, createSignal } from 'solid-js'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { act } from './act'

export { act }

/** The component in a page, and `rerender`: its owner gives it other props. */
export async function mount<P extends object>(
    Shown: Component<P>,
    props: P = {} as P
) {
    const container = document.createElement('div')
    document.body.append(container)
    const [given, give] = createSignal<P>(props as never)
    const dispose = render(
        () => <Shown {...(given() as P)} />,
        container
    ) as () => void
    await act()
    return {
        container,
        rerender: (next: P) => act(() => give(() => next)),
        unmount: () =>
            act(() => {
                dispose()
                container.remove()
            }),
    }
}

/** Fails a test in which Solid, or Ani, has something to say of how it is used. */
export function hearsNothing(): void {
    let said: string[] = []
    beforeEach(() => {
        said = []
        for (const level of ['warn', 'error', 'info'] as const)
            vi.spyOn(console, level).mockImplementation((...args) => {
                said.push(args.map(String).join(' '))
            })
    })
    afterEach(() => {
        vi.restoreAllMocks()
        document.body.innerHTML = ''
        expect(said).toEqual([])
    })
}

export type Element = JSX.Element
