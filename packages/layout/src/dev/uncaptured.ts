/**
 * The uncaptured-change check (ARCHITECTURE §7.5, decision D1): the engine's
 * measured replacement of every adapter's trigger heuristic. A mutation batch
 * no capture covered, minus Ani's own writes, is judged by measuring the
 * participants' transform-free boxes against the last flush, so a paint-only
 * change can never warn and a real move always does.
 */
import { ownedWritesOf } from '@freestylejs/ani-core/adapter'
import { containsFlat } from '../dom'
import type { DevScopeView } from './index'
import { type DevIO, describe, type LayoutBox } from './io'

const OPTIONS: MutationObserverInit = {
    childList: true,
    characterData: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'style'],
    attributeOldValue: true,
}

/**
 * Longhands an Ani write may change without a layout effect: an Ani-only
 * batch of these needs no measurement. Any other Ani-written longhand (a
 * follower's `width`, a custom property) re-baselines silently.
 */
const PAINT = new Set([
    'transform',
    'translate',
    'scale',
    'rotate',
    'opacity',
    'filter',
    'backdrop-filter',
    '-webkit-backdrop-filter',
    'box-shadow',
    'text-shadow',
    'color',
    'clip-path',
    'will-change',
    'overflow-anchor',
    'visibility',
    'z-index',
    'view-transition-name',
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
])
const PAINT_PREFIX = ['background-', 'outline-', 'mask-']
const paint = (longhand: string) =>
    PAINT.has(longhand) ||
    PAINT_PREFIX.some((prefix) => longhand.startsWith(prefix))

const kebab = (key: string) =>
    key.startsWith('--') || key.includes('-')
        ? key
        : key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

/** What a set of records needs: a measurement, a silent re-baseline, or nothing. */
interface Verdict {
    readonly authored: Set<Node>
    readonly owned: Set<Node>
}

export class UncapturedChangeCheck {
    private observer: MutationObserver | null = null
    /** The observed parents: each participant's `parentNode`. */
    private observed = new Set<Node>()
    /** Each participant's transform-free box at its last flush or measurement. */
    private readonly baselines = new WeakMap<HTMLElement, LayoutBox>()
    /** Participants skipped as held: their next measurement is a baseline. */
    private readonly wasHeld = new WeakSet<HTMLElement>()
    private scratch: CSSStyleDeclaration | null = null
    private readonly longhands = new Map<string, readonly string[]>()

    constructor(
        private readonly view: DevScopeView,
        private readonly io: DevIO
    ) {}

    /** A capture's read phase: what changed before it was uncovered. */
    captureRead(list: readonly { element: HTMLElement }[]): void {
        const records = this.observer?.takeRecords() ?? []
        if (records.length > 0) this.evaluate(records)
        this.syncParents(list)
    }

    /** A flush begins: changes since the capture are covered by it. */
    flushStart(): void {
        this.observer?.takeRecords()
    }

    /**
     * A flush's read phase: every participant's A is the new baseline, read
     * through the same accessors as a later measurement.
     */
    flushRead(list: readonly { element: HTMLElement }[]): void {
        this.observer?.takeRecords()
        const memo = new Map<Element, readonly [number, number]>()
        for (const { element } of list)
            this.baselines.set(element, this.measure(element, memo))
        this.syncParents(list)
    }

    private measure(
        element: HTMLElement,
        memo: Map<Element, readonly [number, number]>
    ): LayoutBox {
        const [x, y] = this.io.position(element, memo)
        const [w, h] = this.io.size(element)
        return { x, y, w, h }
    }

    removed(element: HTMLElement): void {
        this.baselines.delete(element)
    }

    dispose(): void {
        this.observer?.disconnect()
        this.observer = null
        this.observed.clear()
    }

    private syncParents(list: readonly { element: HTMLElement }[]): void {
        const Observer = this.io.Observer
        if (Observer === null) return
        const parents = new Set<Node>()
        for (const { element } of list) {
            const parent = element.parentNode
            if (parent !== null) parents.add(parent)
        }
        const stale = [...this.observed].some((node) => !parents.has(node))
        if (stale && this.observer !== null) {
            this.observer.disconnect()
            this.observed.clear()
        }
        this.observer ??= new Observer((records) => {
            // a capture is open: it covers these changes
            if (this.view.captureOpen()) return
            this.evaluate(records)
        })
        for (const parent of parents) {
            if (this.observed.has(parent)) continue
            this.observed.add(parent)
            this.observer.observe(parent, OPTIONS)
        }
    }

    private evaluate(records: readonly MutationRecord[]): void {
        const held = this.view.heldElements()
        // A hold owns its subtree's re-layout and its records are never
        // measured, but they change the boxes the baselines hold. Whatever
        // else this batch contains (a held-only batch has nothing to
        // evaluate), every participant a hold covers is re-baselined
        // silently at its first measurement after the hold ends.
        const covered = this.heldParticipants(held)
        for (const element of covered) this.wasHeld.add(element)
        const verdict = this.classify(records, held)
        if (verdict.authored.size === 0 && verdict.owned.size === 0) return
        const memo = new Map<Element, readonly [number, number]>()
        for (const { element } of this.view.participants()) {
            const authored = this.under(verdict.authored, element)
            if (!authored && !this.under(verdict.owned, element)) continue
            if (covered.has(element)) continue
            const now = this.measure(element, memo)
            const before = this.baselines.get(element)
            this.baselines.set(element, now)
            if (this.wasHeld.has(element)) {
                this.wasHeld.delete(element)
                continue
            }
            if (before === undefined || !authored) continue
            const dx = now.x - before.x
            const dy = now.y - before.y
            const dw = now.w - before.w
            const dh = now.h - before.h
            if (
                Math.max(
                    Math.abs(dx),
                    Math.abs(dy),
                    Math.abs(dw),
                    Math.abs(dh)
                ) < 1
            )
                continue
            this.view.warn(
                'ANI_DEV_LAYOUT_UNCAPTURED',
                element,
                `A layout participant (${describe(element)}) moved ${dx}, ${dy} px and resized ${dw} × ${dh} px after a DOM change that no capture covered, so it jumped instead of animating. React: call useLayoutTrigger() in the component that owns the state, render a LayoutGroup inside it, or wrap the change in useLayoutGroup().update(fn). Vanilla: call group.capture() before the change, or use group.update(fn).`
            )
        }
    }

    /** The participants a live hold covers: held elements and their subtrees. */
    private heldParticipants(held: readonly HTMLElement[]): Set<HTMLElement> {
        const covered = new Set<HTMLElement>()
        if (held.length === 0) return covered
        for (const { element } of this.view.participants()) {
            if (held.some((h) => containsFlat(h, element))) covered.add(element)
        }
        return covered
    }

    /** The observed parents whose subtrees changed, by author or by Ani only. */
    private classify(
        records: readonly MutationRecord[],
        held: readonly HTMLElement[]
    ): Verdict {
        const authored = new Set<Node>()
        const owned = new Set<Node>()
        const styles = new Map<Element, string | null>()
        for (const record of records) {
            const target = record.target
            const element =
                target.nodeType === 1
                    ? (target as Element)
                    : target.parentElement
            if (element && held.some((h) => containsFlat(h, element))) continue
            if (
                record.type === 'attributes' &&
                record.attributeName === 'style'
            ) {
                if (!styles.has(target as Element))
                    styles.set(target as Element, record.oldValue)
                continue
            }
            const root = this.rootOf(target)
            if (root) authored.add(root)
        }
        for (const [target, old] of styles) {
            const root = this.rootOf(target)
            if (!root) continue
            const changed = this.changedLonghands(old, target)
            if (changed.size === 0) continue
            const ani = this.ownedLonghands(target)
            let layout = false
            let author = false
            for (const longhand of changed) {
                if (!ani.has(longhand)) author = true
                else if (!paint(longhand)) layout = true
            }
            if (author) authored.add(root)
            else if (layout) owned.add(root)
        }
        return { authored, owned }
    }

    /** The observed parent whose subtree holds `node`. */
    private rootOf(node: Node): Node | null {
        for (
            let current: Node | null = node;
            current;
            current = current.parentNode
        )
            if (this.observed.has(current)) return current
        return null
    }

    private under(roots: ReadonlySet<Node>, element: HTMLElement): boolean {
        for (const root of roots) if (root.contains(element)) return true
        return false
    }

    private declaration(owner: Element): CSSStyleDeclaration {
        this.scratch ??= owner.ownerDocument.createElement('div').style
        return this.scratch
    }

    /** The longhands whose value or priority differs between two style texts. */
    private changedLonghands(
        old: string | null,
        element: Element
    ): Set<string> {
        const parse = (text: string | null) => {
            const scratch = this.declaration(element)
            scratch.cssText = text ?? ''
            const values = new Map<string, string>()
            for (let i = 0; i < scratch.length; i++) {
                const name = scratch.item(i)
                values.set(
                    name,
                    `${scratch.getPropertyValue(name)}!${scratch.getPropertyPriority(name)}`
                )
            }
            scratch.cssText = ''
            return values
        }
        const before = parse(old)
        const after = parse(element.getAttribute('style'))
        const changed = new Set<string>()
        for (const [name, value] of after)
            if (before.get(name) !== value) changed.add(name)
        for (const name of before.keys())
            if (!after.has(name)) changed.add(name)
        return changed
    }

    /** The longhands Ani wrote on `element` whose records may be pending. */
    private ownedLonghands(element: Element): Set<string> {
        const written = ownedWritesOf(element)
        const longhands = new Set<string>()
        if (written === undefined) return longhands
        for (const key of written.keys())
            for (const longhand of this.expand(key, element))
                longhands.add(longhand)
        return longhands
    }

    private expand(key: string, element: Element): readonly string[] {
        const known = this.longhands.get(key)
        if (known !== undefined) return known
        const property = kebab(key)
        const scratch = this.declaration(element)
        // through `cssText` only: the scratch is detached, and no style API
        // an author could instrument is called on the page's behalf
        scratch.cssText = `${property}: initial`
        const list: string[] = []
        for (let i = 0; i < scratch.length; i++) list.push(scratch.item(i))
        scratch.cssText = ''
        const result = list.length > 0 ? list : [property]
        this.longhands.set(key, result)
        return result
    }
}
