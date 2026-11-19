import { printDiagnostic } from './diagnostics_console'
import { DEV } from './env'
import type { DiagnosticSink } from './types'

/** The development diagnostic codes (§8). */
export type DiagnosticCode =
    | 'ANI_DEV_GESTURE_DUPLICATE_COPY'
    | 'ANI_DEV_GESTURE_CAPTURE_REFUSED'
    | 'ANI_DEV_GESTURE_TOUCH_ACTION'
    | 'ANI_DEV_GESTURE_BROWSER_CANCEL'
    | 'ANI_DEV_GESTURE_SLOP_ORDER'
    | 'ANI_DEV_GESTURE_NATIVE_UI'

const sinks = new WeakMap<Document, DiagnosticSink>()
/**
 * Whether a document without a sink prints (G-8.1): the development build
 * does, the production build never. The one seam is `defaultRoute`, which
 * the package's own tests use to run their cases as a production page
 * (no sink, no checks, nothing printed); it is not exported by the entry.
 */
let printByDefault = DEV

/**
 * The per-document diagnostic channel. A diagnostic never changes behaviour:
 * a throwing sink is ignored. With a sink the diagnostic goes to it; without
 * one, a development build prints it (G-8.1) and a production build drops it.
 */
export const Diagnostics = {
    set(document: Document, sink: DiagnosticSink | null): void {
        if (sink) sinks.set(document, sink)
        else sinks.delete(document)
    },
    /** Whether a diagnostic has a destination; checks that cost a style read run only then. */
    active(document: Document): boolean {
        return sinks.has(document) || printByDefault
    },
    /** The test seam: `false` runs a case as a production page (see `printByDefault`). */
    defaultRoute(on: boolean): void {
        printByDefault = DEV && on
    },
    report(
        document: Document,
        code: DiagnosticCode,
        detail: Readonly<Record<string, unknown>>
    ): void {
        const sink = sinks.get(document)
        if (!sink) {
            if (printByDefault) printDiagnostic(document, code, detail)
            return
        }
        try {
            sink(code, Object.freeze({ ...detail }))
        } catch {
            // A diagnostic never changes behaviour, including a broken sink.
        }
    },
}

/** A short, stable description of an element for a diagnostic's detail. */
export function describeElement(element: Element | null): string | null {
    if (!element) return null
    const id = element.id ? `#${element.id}` : ''
    const classes = Array.from(element.classList)
        .slice(0, 2)
        .map((name) => `.${name}`)
        .join('')
    return `${element.localName}${id}${classes}`
}
