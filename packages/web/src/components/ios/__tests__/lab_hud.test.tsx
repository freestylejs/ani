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
/** Fills the owner's device model and OS version (a recording's identity). */
const identify = () => {
    const inputs = [...host.querySelectorAll('input')]
    const set = (input: HTMLInputElement, value: string) =>
        act(() => {
            const setter = Object.getOwnPropertyDescriptor(
                HTMLInputElement.prototype,
                'value'
            )!.set!
            setter.call(input, value)
            input.dispatchEvent(new Event('input', { bubbles: true }))
        })
    set(inputs[0]!, 'iPad Pro 12.9 (6th gen)')
    set(inputs[1]!, 'iPadOS 27.3')
}
const labels = () =>
    [...host.querySelectorAll('button')].map((button) => button.textContent)

it('listens and requests frames only while mounted, and releases them on unmount', () => {
    const add = vi.spyOn(document, 'addEventListener')
    const remove = vi.spyOn(document, 'removeEventListener')
    const request = vi.spyOn(window, 'requestAnimationFrame')
    expect(add).not.toHaveBeenCalled()
    act(() =>
        root.render(<LabHud bed="maps" canRecord={true} revision={null} />)
    )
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
    act(() => root.render(<LabHud bed="maps" canRecord={true} revision="r1" />))
    expect(labels()).toEqual(['Record', 'Stop'])
    click('Record')
    expect(host.textContent).toContain('recording')
    click('Stop')
    expect(labels()).toContain('Send')
    expect(labels()).not.toContain('Download JSON')
    expect(host.querySelector('select')).not.toBeNull() // the owner form
})

// CP-G0 J-003, D-G7: without ANI_LAB_RECORD=1 nothing is recorded at all
it('only measures when recording is off: no recorder, no Record, nothing to save', () => {
    const add = vi.spyOn(document, 'addEventListener')
    act(() =>
        root.render(<LabHud bed="maps" canRecord={false} revision={null} />)
    )
    expect(host.querySelector('.ani-hud-ctl')?.hasAttribute('hidden')).toBe(
        true
    )
    expect(host.textContent).toContain('measuring only')
    // the meter's own listener only; the recorder's capture listeners never exist
    expect(
        add.mock.calls.filter(([type]) => type === 'pointerdown')
    ).toHaveLength(0)
    expect(host.querySelector('.ani-hud-form')).toBeNull()
})

// CP-G0 J-005: a recording becomes a fixture only with its device identity
it('enables Send only once the device model and OS version are filled in', () => {
    act(() =>
        root.render(<LabHud bed="maps" canRecord={true} revision={null} />)
    )
    click('Record')
    click('Stop')
    const send = () =>
        [...host.querySelectorAll('button')].find(
            (button) => button.textContent === 'Send'
        )!
    expect(send().disabled).toBe(true)
    expect(host.textContent).toContain(
        'device model and OS version are required'
    )
    identify()
    expect(send().disabled).toBe(false)
})

it('falls back to Download JSON when the upload is refused', async () => {
    const fetchMock = vi.fn(async () =>
        Response.json({ error: 'not found' }, { status: 404 })
    )
    vi.stubGlobal('fetch', fetchMock)
    act(() =>
        root.render(<LabHud bed="maps" canRecord={true} revision={null} />)
    )
    click('Record')
    click('Stop')
    identify()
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
