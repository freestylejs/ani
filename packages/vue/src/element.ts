import {
    type ComponentPublicInstance,
    getCurrentScope,
    onScopeDispose,
} from 'vue'

/** What a Vue function ref receives. */
export type ElementRef = Element | ComponentPublicInstance | null

export type StyleTarget = { style: CSSStyleDeclaration }

/** Runs `dispose` with the current scope; outside one the caller disposes. */
export function onDispose(dispose: () => void): void {
    if (getCurrentScope()) onScopeDispose(dispose)
}

/** The styleable element behind a ref value: a component resolves to its `$el`. */
export function resolveTarget(value: ElementRef): StyleTarget | null {
    // `any`: a component's root may be a text or a comment
    const el = value !== null && '$el' in value ? value.$el : value
    return el?.style ? el : null
}
