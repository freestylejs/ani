/**
 * The element-level lease on `touch-action` and on a LongPress's native UI
 * (G-5.4, G-5.8): ref-counted, read-once, never over an author's value, and
 * restored at the last release.
 */
import { Diagnostics, describeElement } from '../diagnostics'
import { satisfies, type TouchActionNeed, touchActionFor } from './touch_action'

/** What the lease asks of each recognizer attached to its element. */
export interface LeaseMember {
    /** The `touch-action` this member needs, or `null` to stay out of the derivation. */
    touchActionNeed(): TouchActionNeed | null
    /** Whether this member asks for the native long-press UI to be suppressed. */
    suppressesNativeUi(): boolean
}

interface InlineProperty {
    /** The CSS property name. */
    readonly name: string
    /** The computed value that counts as "not set by the author". */
    readonly defaults: readonly string[]
}

const TOUCH_ACTION: InlineProperty = {
    name: 'touch-action',
    defaults: ['auto', ''],
}
const NATIVE_UI: readonly InlineProperty[] = [
    { name: '-webkit-touch-callout', defaults: ['default'] },
    // WebKit resolves the initial `auto` to `text` in computed style: both read
    // as the default in every engine, so the rule is the same everywhere (G-5.8).
    { name: '-webkit-user-select', defaults: ['auto', 'text'] },
    { name: 'user-select', defaults: ['auto', 'text'] },
]

/** One property the lease may write: the author's state read once, and what it wrote. */
class PropertySlot {
    /** The computed value at the first acquire. */
    readonly computed: string
    private readonly prior: string
    private readonly priorPriority: string
    private written: string | null = null

    constructor(
        private readonly style: CSSStyleDeclaration,
        readonly property: InlineProperty,
        computed: CSSStyleDeclaration
    ) {
        this.computed = computed.getPropertyValue(property.name).trim()
        this.prior = style.getPropertyValue(property.name)
        this.priorPriority = style.getPropertyPriority(property.name)
    }

    /** The engine reports this property (an empty value means it does not, except for `touch-action`). */
    get supported(): boolean {
        return this.computed !== '' || this.property === TOUCH_ACTION
    }

    /** The author set this property (a stylesheet or an inline style). */
    get authored(): boolean {
        return !this.property.defaults.includes(this.computed)
    }

    write(value: string | null): void {
        if (value === null) {
            this.restore()
            return
        }
        if (this.written === value) return
        this.style.setProperty(this.property.name, value)
        this.written = value
    }

    /** Restores the prior inline value, only while the inline value is still ours. */
    restore(): void {
        if (this.written === null) return
        if (this.style.getPropertyValue(this.property.name) === this.written) {
            if (this.prior === '') this.style.removeProperty(this.property.name)
            else
                this.style.setProperty(
                    this.property.name,
                    this.prior,
                    this.priorPriority
                )
        }
        this.written = null
    }
}

const leases = new WeakMap<Element, TouchActionLease>()
const liveDocuments = new WeakSet<Document>()
const deferred = new WeakMap<Document, Set<TouchActionLease>>()

export class TouchActionLease {
    private readonly members = new Set<LeaseMember>()
    private readonly touchAction: PropertySlot
    private readonly nativeUi: readonly PropertySlot[]
    private readonly reported = new Set<string>()

    private constructor(
        private readonly element: Element,
        private readonly document: Document
    ) {
        const style = (element as HTMLElement).style
        const computed = document.defaultView!.getComputedStyle(element)
        this.touchAction = new PropertySlot(style, TOUCH_ACTION, computed)
        this.nativeUi = NATIVE_UI.map(
            (property) => new PropertySlot(style, property, computed)
        )
    }

    /**
     * Adds `member` to the lease of `element`, creating the lease (and reading
     * the computed style once) at the first member. Returns `null` for an
     * element without inline style or a window.
     */
    static acquire(
        element: Element,
        member: LeaseMember
    ): TouchActionLease | null {
        const document = element.ownerDocument
        if (!document.defaultView || !('style' in element)) return null
        let lease = leases.get(element)
        if (!lease) {
            lease = new TouchActionLease(element, document)
            leases.set(element, lease)
        }
        lease.members.add(member)
        lease.refresh()
        return lease
    }

    /**
     * Marks whether `document` has a pointer down. While it does, a change is
     * deferred, because browsers read `touch-action` at touch start; when the
     * last pointer ends, deferred changes apply.
     */
    static setPressLive(document: Document, live: boolean): void {
        if (live) {
            liveDocuments.add(document)
            return
        }
        liveDocuments.delete(document)
        const pending = deferred.get(document)
        if (!pending) return
        deferred.delete(document)
        for (const lease of pending) lease.apply()
    }

    /** The `touch-action` in force on the element: the author's, or the one written. */
    inForce(): string {
        if (this.touchAction.authored) return this.touchAction.computed
        return this.derived() ?? 'auto'
    }

    /** Removes `member`; at the last member every written value is restored. */
    release(member: LeaseMember): void {
        if (!this.members.delete(member)) return
        if (this.members.size > 0) {
            this.refresh()
            return
        }
        leases.delete(this.element)
        deferred.get(this.document)?.delete(this)
        this.touchAction.restore()
        for (const slot of this.nativeUi) slot.restore()
    }

    /** Recomputes after a member's options changed (deferred during a press). */
    refresh(): void {
        if (liveDocuments.has(this.document)) {
            let pending = deferred.get(this.document)
            if (!pending) {
                pending = new Set()
                deferred.set(this.document, pending)
            }
            pending.add(this)
            return
        }
        this.apply()
    }

    private derived(): TouchActionNeed | null {
        const needs: TouchActionNeed[] = []
        for (const member of this.members) {
            const need = member.touchActionNeed()
            if (need) needs.push(need)
        }
        return touchActionFor(needs)
    }

    private apply(): void {
        if (this.members.size === 0) return
        const needed = this.derived()
        if (this.touchAction.authored) {
            if (needed && !satisfies(this.touchAction.computed, needed))
                this.reportOnce('ANI_DEV_GESTURE_TOUCH_ACTION', needed, {
                    participant: describeElement(this.element),
                    scroller: null,
                    declared: this.touchAction.computed,
                    needed,
                })
        } else this.touchAction.write(needed)

        const suppress = Array.from(this.members).some((member) =>
            member.suppressesNativeUi()
        )
        for (const slot of this.nativeUi) {
            if (!slot.supported) continue
            if (!slot.authored) slot.write(suppress ? 'none' : null)
            else if (suppress && slot.computed !== 'none')
                this.reportOnce(
                    'ANI_DEV_GESTURE_NATIVE_UI',
                    slot.property.name,
                    {
                        participant: describeElement(this.element),
                        property: slot.property.name,
                        value: slot.computed,
                    }
                )
        }
    }

    private reportOnce(
        code: 'ANI_DEV_GESTURE_TOUCH_ACTION' | 'ANI_DEV_GESTURE_NATIVE_UI',
        key: string,
        detail: Record<string, unknown>
    ): void {
        const id = `${code}:${key}`
        if (this.reported.has(id)) return
        this.reported.add(id)
        Diagnostics.report(this.document, code, detail)
    }
}
