// @vitest-environment node

// The same page rendered where there is no document, and taken over where
// there is: what the server said is what the elements start as, and they are
// the same elements after.
import { fileURLToPath } from 'node:url'
// @ts-expect-error -- the repository has no types for it
import { JSDOM } from 'jsdom'
import { expect, it, vi } from 'vitest'

const SERVER = fileURLToPath(
    new URL('../../../../node_modules', import.meta.url)
)

it('renders how everything starts, and a browser goes on from there', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    expect(typeof document).toBe('undefined')

    vi.doMock(
        'solid-js',
        () => import(/* @vite-ignore */ `${SERVER}/solid-js/dist/server.dev.js`)
    )
    vi.doMock(
        '@solidjs/web',
        () =>
            import(
                /* @vite-ignore */ `${SERVER}/@solidjs/web/dist/server.dev.js`
            )
    )
    const server = await import('@solidjs/web')
    const { Page: Rendered } = await import(
        // @ts-expect-error -- compiled for a server
        './server_page.tsx?ssr'
    )
    const { defaultClock } = await import('@freestylejs/ani-core')
    const html = await server.renderToString(() => Rendered({}))
    const head = server.generateHydrationScript()
    expect(html).toContain('opacity:0.25;transform:translateX(8px)')
    expect(html).toContain('opacity:0.125')
    expect(html).toContain('border-radius:1px')
    expect(html).toContain('opacity:0"')
    expect(html).toContain('>0.25<')
    expect(defaultClock.size, 'nothing moves on a server').toBe(0)

    vi.doUnmock('solid-js')
    vi.doUnmock('@solidjs/web')
    vi.resetModules()
    const { window } = new JSDOM(
        `<!doctype html><html><head>${head}</head><body><div id="app">${html}</div></body></html>`,
        { runScripts: 'dangerously', pretendToBeVisual: true }
    )
    for (const name of [
        'window',
        'document',
        'HTMLElement',
        'Element',
        'Node',
        'DOMRect',
        'MutationObserver',
        'getComputedStyle',
        'requestAnimationFrame',
        'cancelAnimationFrame',
        '_$HY',
    ])
        vi.stubGlobal(name, name === 'window' ? window : window[name])
    const { flush } = await import('solid-js')
    const web = await import('@solidjs/web')
    const { Page } = await import(
        // @ts-expect-error -- compiled for a page a server rendered
        './server_page.tsx?hydrate'
    )
    const app = window.document.getElementById('app')!
    const before = [...app.querySelectorAll('*')]
    const dispose = web.hydrate(() => Page({}), app)
    flush()
    expect([...app.querySelectorAll('*')]).toEqual(before)

    const card = app.querySelector<HTMLElement>('#card')!
    const notes = () => [...app.querySelectorAll('li')]
    expect(card.style.opacity).toBe('0.25')
    app.querySelector('button')!.click()
    const [first] = notes()
    app.querySelector('ul')!.click()
    flush()
    expect(notes().map((note) => note.textContent)).toEqual(['a', 'b', 'c'])
    await vi.waitFor(() => expect(card.style.opacity).toBe('1'), 5000)
    await vi.waitFor(() => expect(notes()).toHaveLength(2), 5000)
    expect(first!.isConnected).toBe(false)
    expect(card.textContent).toBe('1')
    expect(app.querySelector<HTMLElement>('i')!.style.opacity).toBe('0.5')
    expect([...app.querySelectorAll('b')].map((b) => b.textContent)).toEqual([
        'b',
        'c',
    ])

    dispose()
    const client = await import('@freestylejs/ani-core')
    expect(client.defaultClock.size).toBe(0)
    expect(said.mock.calls).toEqual([])
    expect(warned.mock.calls).toEqual([])
    vi.unstubAllGlobals()
})
