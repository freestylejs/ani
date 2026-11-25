// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest'
import { flatTree } from '../../dom'
import type { Participant } from '../../scope/model'
import { TreeReader } from '../../scope/read/tree'

function append(parent: HTMLElement): HTMLElement {
    const element = parent.ownerDocument.createElement('div')
    parent.append(element)
    return element
}

function fixture({ bound = true, observe = true } = {}) {
    const doc = document.implementation.createHTMLDocument('')
    let boundDoc: Document | null = bound ? doc : null
    const entries = new Map<HTMLElement, Participant>()
    const get = vi.fn((element: HTMLElement) => entries.get(element))
    let sequence = 0
    const registry = {
        get document() {
            return boundDoc
        },
        get size() {
            return entries.size
        },
        values: () => entries.values(),
        get,
    }
    const known = new Map<Element, ShadowRoot>()
    const roots = {
        hasShadowRoots: false,
        rootOf: (host: Element) => known.get(host),
        trackRoot: vi.fn<(p: Participant) => void>(),
        tree: (passed: Set<ShadowRoot>) => flatTree(known, passed),
        setChain: vi.fn<(roots: ReadonlySet<ShadowRoot>) => void>(),
        sync: vi.fn(),
    }
    const observers: RecordingObserver[] = []
    class RecordingObserver implements MutationObserver {
        readonly records: MutationRecord[] = []
        readonly observe =
            vi.fn<(target: Node, options?: MutationObserverInit) => void>()
        readonly disconnect = vi.fn()
        readonly takeRecords = vi.fn(() => this.records.splice(0))

        constructor(private readonly callback: MutationCallback) {
            observers.push(this)
        }

        notify(): void {
            this.callback(this.records.splice(0), this)
        }
    }
    let Observer: typeof MutationObserver | undefined = observe
        ? RecordingObserver
        : undefined
    const tree = new TreeReader(registry, roots, {
        get Observer() {
            return Observer
        },
    })

    return {
        doc,
        tree,
        roots,
        get,
        observers,
        bindDocument() {
            boundDoc = doc
        },
        enableObserver() {
            Observer = RecordingObserver
        },
        register(element: HTMLElement): Participant {
            const p = {
                element,
                order: ++sequence,
                roots: [],
                removed: false,
                treePass: 0,
                treeDepth: 0,
                treeParent: null,
                treeFlat: null,
            } as unknown as Participant
            entries.set(element, p)
            return p
        },
    }
}

describe('scope/tree', () => {
    it('sorts parent first, tracks roots in registry order, and rebuilds when registry order differs', () => {
        const f = fixture()
        const parent = append(f.doc.body)
        const wrapper = append(parent)
        const child = f.register(append(wrapper))
        const p = f.register(parent)
        const sibling = f.register(append(wrapper))

        const first = f.tree.pass()
        expect(first.list).toEqual([p, child, sibling])
        expect(first.parents).toEqual([-1, 0, 0])
        expect(first.flat).toEqual([f.doc.body, wrapper, wrapper])
        expect([...first.index.entries()]).toEqual([
            [p, 0],
            [child, 1],
            [sibling, 2],
        ])
        expect(f.roots.trackRoot.mock.calls).toEqual([[child], [p], [sibling]])
        expect(f.roots.setChain).toHaveBeenCalledExactlyOnceWith(
            first.tree.passed
        )
        expect(f.tree.last).toBe(first)
        expect(f.observers).toHaveLength(1)
        expect(f.observers[0]!.observe).toHaveBeenCalledExactlyOnceWith(f.doc, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['slot', 'name'],
        })

        // Reuse compares the ordered registry against the parent-first list.
        const second = f.tree.pass(first)
        expect(second).not.toBe(first)
        expect(p.treePass).toBe(2)
        expect(f.observers).toHaveLength(1)
        f.tree.invalidate()
        expect(f.tree.last).toBeNull()
        expect(f.observers[0]!.disconnect).not.toHaveBeenCalled()
    })

    it('reuses an unchanged parent-first pass without repeating the ancestor lookup', () => {
        const f = fixture()
        const p = f.register(append(f.doc.body))
        const wrapper = append(p.element)
        f.register(append(wrapper))
        const first = f.tree.pass()
        f.roots.trackRoot.mockClear()
        f.roots.sync.mockClear()
        f.get.mockClear()
        expect(f.tree.pass(first)).toBe(first)
        expect(f.roots.trackRoot).not.toHaveBeenCalled()
        expect(f.roots.sync).toHaveBeenCalledTimes(1)
        expect(f.get).not.toHaveBeenCalled()
        expect(f.tree.pass()).not.toBe(first)
        expect(p.treePass).toBe(2)
    })

    it('revalidates a moved ancestor on callback or pending records and consumes the dirty flag', () => {
        const f = fixture()
        const a = f.register(append(f.doc.body))
        const b = f.register(append(f.doc.body))
        const wrapper = append(a.element)
        const child = f.register(append(wrapper))
        const first = f.tree.pass()
        expect(first.parents).toEqual([-1, -1, 0])
        const observer = f.observers[0]!

        b.element.append(wrapper)
        observer.notify()
        const second = f.tree.pass(first)
        expect(second).not.toBe(first)
        expect(second.parents).toEqual([-1, -1, 1])
        expect(child.treeParent).toBe(b)
        expect(second.flat[2]).toBe(wrapper)

        f.get.mockClear()
        observer.takeRecords.mockClear()
        expect(f.tree.pass(second)).toBe(second)
        expect(observer.takeRecords).toHaveBeenCalledTimes(1)
        expect(f.get).not.toHaveBeenCalled()

        a.element.append(wrapper)
        observer.records.push({} as MutationRecord)
        const third = f.tree.pass(second)
        expect(third).not.toBe(second)
        expect(third.parents).toEqual([-1, -1, 0])
        expect(child.treeParent).toBe(a)
    })

    it('rebuilds when the root chain changes or an ancestor gains a shadow root', () => {
        const f = fixture()
        const host = append(f.doc.body)
        const wrapper = append(host)
        f.register(append(wrapper))
        const first = f.tree.pass()

        f.roots.hasShadowRoots = true
        const second = f.tree.pass(first)
        expect(second).not.toBe(first)
        expect(second.flat).toEqual([wrapper])

        f.roots.hasShadowRoots = false
        host.attachShadow({ mode: 'open' })
        const third = f.tree.pass(second)
        expect(third).not.toBe(second)
        expect(third.flat).toEqual([wrapper])
    })

    it('filters disconnected participants and does not reuse an incomplete registry pass', () => {
        const f = fixture()
        const p = f.register(append(f.doc.body))
        const q = f.register(f.doc.createElement('div'))
        const first = f.tree.pass()
        expect(first.list).toEqual([p])
        expect(f.tree.pass(first)).not.toBe(first)
        f.doc.body.append(q.element)
        expect(f.tree.pass().list).toEqual([p, q])
    })

    it('starts no observer before document adoption and consults the live constructor', () => {
        const f = fixture({ bound: false })
        expect(f.tree.pass().list).toEqual([])
        expect(f.observers).toHaveLength(0)
        f.bindDocument()
        f.register(append(f.doc.body))
        f.tree.pass()
        expect(f.observers).toHaveLength(1)

        const g = fixture({ observe: false })
        const a = g.register(append(g.doc.body))
        const b = g.register(append(g.doc.body))
        const wrapper = append(a.element)
        g.register(append(wrapper))
        const first = g.tree.pass()
        expect(g.observers).toHaveLength(0)
        b.element.append(wrapper)
        const second = g.tree.pass(first)
        expect(second.parents).toEqual([-1, -1, 1])
        expect(second).not.toBe(first)
        g.enableObserver()
        g.tree.pass()
        expect(g.observers).toHaveLength(1)
    })

    it('clears the observer even on a failed disconnect', () => {
        const f = fixture()
        const first = f.tree.pass()
        const calls: string[] = []
        const observer = f.observers[0]!
        observer.disconnect.mockImplementation(() => calls.push('observer'))
        f.tree.disconnect()
        expect(calls).toEqual(['observer'])
        expect(f.tree.last).toBe(first)
        f.tree.invalidate()
        f.tree.pass()
        expect(f.observers).toHaveLength(2)
        f.observers[1]!.disconnect.mockImplementation(() => {
            throw new Error('disconnect')
        })
        expect(() => f.tree.disconnect()).toThrow('disconnect')
        expect(calls).toEqual(['observer'])
        f.tree.pass()
        expect(f.observers).toHaveLength(3)
    })
})
