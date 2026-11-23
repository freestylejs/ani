// @vitest-environment jsdom

import { expect, it } from 'vitest'
import { createLayoutGroup } from '../../scope'

it('disposed add and unregistered set do not claim an element', () => {
    const disposedElement = document.createElement('div')
    const setElement = document.createElement('div')
    document.body.append(disposedElement, setElement)

    const disposed = createLayoutGroup()
    disposed.dispose()
    const removeDisposed = disposed.add(disposedElement)
    expect(removeDisposed()).toBeUndefined()

    const disposedOwner = createLayoutGroup()
    const removeDisposedOwner = disposedOwner.add(disposedElement)

    const setter = createLayoutGroup()
    expect(setter.set(setElement, {})).toBeUndefined()

    const setOwner = createLayoutGroup()
    const removeSetOwner = setOwner.add(setElement)

    removeDisposedOwner()
    removeSetOwner()
    disposedOwner.dispose()
    setter.dispose()
    setOwner.dispose()
    disposedElement.remove()
    setElement.remove()
})
