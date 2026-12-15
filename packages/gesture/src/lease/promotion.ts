/**
 * The press promotion (G-5.9): `will-change` held on an element from the
 * `pointerdown` that starts a press to the press's terminal, so the
 * compositor layer exists before the first moving frame and is given back
 * as soon as the gesture no longer moves anything. Opt-in per recognizer,
 * ref-counted per element across the recognizers pressing it, never written
 * over an inline value, and restored only while the inline value is still
 * the one written.
 */

const PROPERTY = 'will-change'

const promotions = new WeakMap<Element, PressPromotion>()

export class PressPromotion {
    /** The recognizers whose press holds the promotion. */
    private readonly pressing = new Set<object>()
    /**
     * The declaration the first press wrote, as it reads back, or `null` when
     * the element had its own or the value was rejected.
     */
    private written: string | null = null

    private constructor(private readonly style: CSSStyleDeclaration) {}

    /**
     * `member` starts a press on `element`. The first pressing member writes
     * `value`, unless the element already has an inline `will-change` (the
     * author's, or another library's motion hint), which stays untouched; a
     * later member joins the promotion in force, whatever value it names.
     */
    static press(element: Element, member: object, value: string): void {
        if (!('style' in element)) return
        let promotion = promotions.get(element)
        if (!promotion) {
            promotion = new PressPromotion((element as HTMLElement).style)
            promotions.set(element, promotion)
        }
        if (promotion.pressing.has(member)) return
        promotion.pressing.add(member)
        if (promotion.pressing.size > 1) return
        if (promotion.style.getPropertyValue(PROPERTY) !== '') return
        promotion.style.setProperty(PROPERTY, value)
        // what the declaration reads back, not what was passed: a browser
        // keeps the value as it serializes it ('transform,opacity' reads
        // 'transform, opacity'), and one it rejects reads empty and is no
        // write to give back
        const written = promotion.style.getPropertyValue(PROPERTY)
        promotion.written = written === '' ? null : written
    }

    /**
     * `member`'s press ended. At the last member the written value is
     * removed (the element had no inline value before), but only while the
     * declaration is still exactly the one written: a value someone else put
     * there since is theirs.
     */
    static release(element: Element, member: object): void {
        const promotion = promotions.get(element)
        if (!promotion?.pressing.delete(member)) return
        if (promotion.pressing.size > 0) return
        promotions.delete(element)
        const { style, written } = promotion
        if (
            written !== null &&
            style.getPropertyValue(PROPERTY) === written &&
            style.getPropertyPriority(PROPERTY) === ''
        )
            style.removeProperty(PROPERTY)
    }
}
