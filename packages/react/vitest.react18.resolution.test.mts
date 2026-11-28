import { createRequire } from 'node:module'
import React from 'react'
import { expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const reactDom18Entry = require.resolve('react-dom-18')
const reactDom18 = require(reactDom18Entry) as { version?: string }
const requireFromReactDom18 = createRequire(reactDom18Entry)
const reactFromReactDom18 = requireFromReactDom18('react') as typeof React

it('ReactDOM 18 CJS resolves the same React 18 singleton as the test runner', () => {
    expect(reactDom18.version).toBe('18.3.1')
    expect(reactFromReactDom18.version).toBe('18.3.1')
    expect(reactFromReactDom18).toBe(React)
})
