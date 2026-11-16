// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LabHud } from '../lab_hud'

let host: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(
        globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true
    Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        value: () => ({ matches: false }),
    })
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
})
afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
})

const click = (text: string) =>
    act(() =>
        [...host.querySelectorAll('button')]
            .find((button) => button.textContent === text)!
            .click()
    )
const labels = () =>
    [...host.querySelectorAll('button')].map((button) => button.textContent)

it('listens and requests frames only while mounted, and releases them on unmount', () => {
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const request = vi.spyOn(window, 'requestAnimationFrame')
    expect(add).not.toHaveBeenCalled()
    act(() => root.render(<LabHud bed="maps" canSend={true} revision={null} />))
    expect(
        add.mock.calls.filter(([type]) => type === 'pointermove')
    ).toHaveLength(1)
    expect(request).toHaveBeenCalled()
    act(() => root.unmount())
    expect(
        remove.mock.calls.filter(([type]) => type === 'pointermove')
    ).toHaveLength(1)
    root = createRoot(host)
})

it('offers Send when the server accepts uploads, after Record and Stop', () => {
    act(() => root.render(<LabHud bed="maps" canSend={true} revision="r1" />))
    expect(labels()).toEqual(['Record', 'Stop'])
    click('Record')
    expect(host.textContent).toContain('recording')
    click('Stop')
    expect(labels()).toContain('Send')
    expect(labels()).not.toContain('Download JSON')
    expect(host.querySelector('select')).not.toBeNull() // the owner form
})

it('hides Send and offers Download JSON when uploads are off', () => {
    act(() =>
        root.render(<LabHud bed="maps" canSend={false} revision={null} />)
    )
    click('Record')
    click('Stop')
    expect(labels()).toContain('Download JSON')
    expect(labels()).not.toContain('Send')
})

it('falls back to Download JSON when the upload is refused', async () => {
    const fetchMock = vi.fn(async () =>
        Response.json({ error: 'not found' }, { status: 404 })
    )
    vi.stubGlobal('fetch', fetchMock)
    act(() => root.render(<LabHud bed="maps" canSend={true} revision={null} />))
    click('Record')
    click('Stop')
    await act(async () => {
        click('Send')
    })
    expect(fetchMock).toHaveBeenCalledWith(
        '/api/lab-trace',
        expect.objectContaining({ method: 'POST' })
    )
    expect(host.textContent).toContain('not sent (404)')
    expect(labels()).toContain('Download JSON')
    vi.unstubAllGlobals()
})
