import { type JSX, render } from '@solidjs/web'
import { type Component, createSignal, flush } from 'solid-js'
import { afterEach, beforeEach, expect, vi } from 'vitest'

/** What an event does, and all that follows from it in the same task. */
export async function act(fn: () => unknown = () => undefined): Promise<void> {
    await fn()
    for (let i = 0; i < 10; i++) {
        flush()
        await Promise.resolve()
    }
}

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
