function noop(): void {
    // a removal after dispose has nothing to undo
}

function microtask(fn: () => void): void {
    if (typeof queueMicrotask === 'function') queueMicrotask(fn)
    else void Promise.resolve().then(fn)
}

export { microtask, noop }
