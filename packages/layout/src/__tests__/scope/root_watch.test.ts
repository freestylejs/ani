// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import type { Participant } from '../../scope/model'
import { RootWatch } from '../../scope/read/root_watch'

const shared = { layoutId: 'card' }

function fixture(scrollEnd = true) {
    const doc = document.implementation.createHTMLDocument('')
    Object.defineProperty(doc, 'defaultView', {
        value: scrollEnd ? { onscrollend: null } : {},
    })
    const tasks: (() => void)[] = []
    const watch = new RootWatch(
        { document: doc },
        { microtask: (task) => tasks.push(task) }
    )
    return {
        watch,
        doc,
        tasks,
        endTask() {
            for (const task of tasks.splice(0)) task()
        },
    }
}

function participant(element: HTMLElement): Participant {
    return { element, roots: [] } as unknown as Participant
}

function append(parent: HTMLElement | ShadowRoot, tag = 'div'): HTMLElement {
    const element = parent.ownerDocument.createElement(tag)
    parent.append(element)
    return element
}

function scroll(target: EventTarget, type = 'scroll'): void {
    target.dispatchEvent(new Event(type))
}

describe('scope/root_watch', () => {
    it('arms once only while shared, preserves same-task handoff, and disarms at task end', () => {
        const f = fixture()
        const { watch, doc } = f
        const add = vi.spyOn(doc, 'addEventListener')
        const remove = vi.spyOn(doc, 'removeEventListener')
        const container = append(doc.body)
        const p = participant(append(container))
        const tree = watch.tree(new Set())
        const options = { capture: true, passive: true }

        watch.share({ layout: true }, 1)
        watch.sync()
        expect(add.mock.calls).toEqual([])
        expect(f.tasks).toEqual([])
        watch.share(shared, 1)
        watch.sync()
        watch.sync()
        expect(add.mock.calls).toEqual([
            ['scroll', expect.any(Function), options],
            ['scrollend', expect.any(Function), options],
        ])
        expect(f.tasks).toHaveLength(1)
        scroll(container)
        watch.share(shared, -1)
        watch.sync()
        expect(remove.mock.calls).toEqual([])
        watch.share(shared, 1)
        watch.sync()
        f.endTask()
        expect(remove.mock.calls).toEqual([])
        expect(watch.scrollingAround([p], [container], tree).get(p)).toEqual([
            container,
        ])

        watch.share(shared, -1)
        watch.sync()
        expect(remove.mock.calls).toEqual([])
        f.endTask()
        expect(remove.mock.calls).toEqual(add.mock.calls)
        expect(watch.scrollingAround([p], [container], tree).size).toBe(0)
    })

    it('tracks nested open and closed roots, keeps a root for its last holder and its walked chain, and unlistens after the task', () => {
        const f = fixture()
        const { watch, doc } = f
        const outerHost = append(doc.body)
        const outer = outerHost.attachShadow({ mode: 'open' })
        const innerHost = append(outer)
        const inner = innerHost.attachShadow({ mode: 'closed' })
        const p = participant(append(inner))
        const q = participant(append(inner))
        const addOuter = vi.spyOn(outer, 'addEventListener')
        const addInner = vi.spyOn(inner, 'addEventListener')
        const removeOuter = vi.spyOn(outer, 'removeEventListener')
        const removeInner = vi.spyOn(inner, 'removeEventListener')
        const candidate = watch.rootsWith(p.element)
        expect([...candidate.values()]).toEqual([inner, outer])
        expect(watch.rootOf(innerHost)).toBeUndefined()
        watch.trackRoot(p)
        watch.trackRoot(q)
        expect(p.roots).toEqual([inner, outer])
        expect(q.roots).toEqual([inner, outer])
        expect(watch.rootOf(outerHost)).toBe(outer)
        expect(watch.rootOf(innerHost)).toBe(inner)
        expect(watch.hasShadowRoots).toBe(true)
        expect(watch.rootsWith(p.element)).toBe(watch.tree(new Set()).roots)

        watch.share(shared, 1)
        watch.sync()
        f.endTask()
        expect(addOuter.mock.calls.map(([type]) => type)).toEqual([
            'scroll',
            'scrollend',
        ])
        expect(addInner.mock.calls.map(([type]) => type)).toEqual([
            'scroll',
            'scrollend',
        ])
        watch.dropRoot(p)
        f.endTask()
        expect(watch.rootOf(innerHost)).toBe(inner)
        expect(removeInner.mock.calls).toEqual([])

        watch.setChain(new Set([outer]))
        watch.dropRoot(q)
        expect(watch.rootOf(innerHost)).toBeUndefined()
        expect(watch.rootOf(outerHost)).toBeUndefined()
        expect(watch.hasShadowRoots).toBe(true)
        expect(removeInner.mock.calls).toEqual([])
        f.endTask()
        expect(removeInner.mock.calls).toEqual(addInner.mock.calls)
        expect(removeOuter.mock.calls).toEqual([])

        watch.setChain(new Set())
        watch.sync()
        f.endTask()
        expect(removeOuter.mock.calls).toEqual(addOuter.mock.calls)
        expect(watch.hasShadowRoots).toBe(false)
        watch.reset()
        watch.disarm()
        expect(watch.sharedCount).toBe(0)
    })

    it('drops a participant root chain once even when dropRoot is repeated', () => {
        const f = fixture()
        const host = append(f.doc.body)
        const root = host.attachShadow({ mode: 'closed' })
        const p = participant(append(root))
        const q = participant(append(root))
        f.watch.trackRoot(p)
        f.watch.trackRoot(q)
        f.watch.dropRoot(p)
        f.watch.dropRoot(p)
        expect(f.watch.rootOf(host)).toBe(root)
        expect(p.roots).toEqual([])
        f.watch.dropRoot(q)
        expect(f.watch.rootOf(host)).toBeUndefined()
    })

    it('tracks a participant moved out of shadow roots and does not re-count an unchanged chain', () => {
        const f = fixture()
        const host = append(f.doc.body)
        const root = host.attachShadow({ mode: 'closed' })
        const p = participant(append(root))
        f.watch.trackRoot(p)
        f.watch.trackRoot(p)
        expect(f.watch.rootOf(host)).toBe(root)
        f.doc.body.append(p.element)
        f.watch.trackRoot(p)
        expect(p.roots).toEqual([])
        expect(f.watch.rootOf(host)).toBeUndefined()
        expect(f.watch.hasShadowRoots).toBe(false)
    })

    it('returns document and container in outermost order and memoizes the shared flat ancestor walk', () => {
        const f = fixture()
        const { watch, doc } = f
        const container = append(doc.body)
        const p = participant(append(container))
        const q = participant(append(container))
        const tree = watch.tree(new Set())
        const parentRead = vi.spyOn(container, 'parentElement', 'get')
        watch.share(shared, 1)
        watch.sync()
        scroll(doc)
        scroll(container)
        scroll(p.element)
        parentRead.mockClear()

        const into = new Map<Participant, readonly EventTarget[]>()
        const around = watch.scrollingAround(
            [p, q],
            [container, container],
            tree,
            into
        )
        expect(around).toBe(into)
        expect(around.get(p)).toEqual([doc, container])
        expect(around.get(q)).toBe(around.get(p))
        expect(parentRead).toHaveBeenCalledTimes(1)

        scroll(container, 'scrollend')
        expect(
            watch.scrollingAround([p], [container], tree, into).get(p)
        ).toEqual([doc])
        scroll(container)
        container.remove()
        watch.scrollingAround([], [], tree, into)
        doc.body.append(container)
        expect(
            watch.scrollingAround([p], [container], tree, into).get(p)
        ).toEqual([doc])
        watch.disarm()
    })

    it('does not arm scrollend where unavailable: a quiet 150 ms or a disarm clears the active targets', () => {
        const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
        const f = fixture(false)
        const { watch, doc } = f
        const add = vi.spyOn(doc, 'addEventListener')
        const remove = vi.spyOn(doc, 'removeEventListener')
        const p = participant(append(doc.body))
        const tree = watch.tree(new Set())
        watch.share(shared, 1)
        watch.sync()
        expect(add.mock.calls.map(([type]) => type)).toEqual(['scroll'])
        scroll(doc)
        scroll(doc, 'scrollend')
        now.mockReturnValue(1150)
        expect(watch.scrollingAround([p], [doc.body], tree).get(p)).toEqual([
            doc,
        ])
        now.mockReturnValue(1151)
        expect(watch.scrollingAround([p], [doc.body], tree).size).toBe(0)
        scroll(doc)
        now.mockRestore()
        watch.disarm()
        expect(remove.mock.calls).toEqual(add.mock.calls)
        expect(watch.scrollingAround([p], [doc.body], tree).size).toBe(0)
        f.endTask()
        expect(remove.mock.calls).toHaveLength(1)
    })

    it('walks focus inside known closed roots without adding roots to the pass', () => {
        const host = append(document.body)
        try {
            const outer = host.attachShadow({ mode: 'open' })
            const innerHost = append(outer)
            const inner = innerHost.attachShadow({ mode: 'closed' })
            const button = append(inner, 'button')
            const watch = new RootWatch(
                { document },
                { microtask: () => undefined }
            )
            watch.trackRoot(participant(button))
            button.focus()
            const passed = new Set<ShadowRoot>()
            const tree = watch.tree(passed)
            expect([...watch.focusedChain(document, tree)]).toEqual([
                button,
                innerHost,
                host,
                document.body,
                document.documentElement,
            ])
            expect(passed.size).toBe(0)
        } finally {
            host.remove()
        }
    })

    it('bounds a root walk at 1000 distinct roots and stops immediately on a cycle', () => {
        const { watch } = fixture()
        const roots: ShadowRoot[] = []
        let next: Node = { nodeType: 9 } as Node
        for (let i = 0; i < 1002; i++) {
            const parent = next
            const host = { getRootNode: () => parent } as unknown as Element
            const root = { nodeType: 11, host } as ShadowRoot
            roots.unshift(root)
            next = root
        }
        const el = { getRootNode: () => next } as HTMLElement
        const known = watch.rootsWith(el)
        expect(known.size).toBe(1000)
        expect(known.get(roots[999]!.host)).toBe(roots[999])
        expect(known.has(roots[1000]!.host)).toBe(false)

        const root = { nodeType: 11 } as ShadowRoot
        const getRootNode = vi.fn(() => root)
        Object.assign(root, { host: { getRootNode } })
        const cycle = { getRootNode: () => root } as unknown as HTMLElement
        expect(watch.rootsWith(cycle).size).toBe(1)
        expect(getRootNode).toHaveBeenCalledTimes(1)
    })
})
